// Stripe, env-keys-only. Nothing here runs until BOTH keys are set in
// Railway Variables (never in code, never in chat):
//   STRIPE_SECRET_KEY      — sk_live_… (or sk_test_… while testing)
//   STRIPE_WEBHOOK_SECRET  — whsec_… for the /stripe/webhook endpoint
// Optional: STRIPE_PUBLISHABLE_KEY (not needed for hosted Checkout),
// STRIPE_HOST_PRICE_ID (a recurring Price for the $2.99/mo Host plan;
// without it the price is built inline), STRIPE_SHELF_PRICE_ID (same
// for the $10/mo Reel Shelf), APP_BASE_URL (return URLs).
//
// Until both keys exist, paymentsEnabled() is false and every money
// action keeps today's ledger behavior exactly: recorded, never
// charged. With keys set, tips/boosts/shop/host go through Stripe
// hosted Checkout and the ledger row is only written by the webhook
// after payment actually completes — so a abandoned checkout never
// creates a fake sale, and a paid one always reconciles by session id.
//
// No Stripe SDK dependency: Checkout + subscription cancel are two
// form-encoded REST calls, and webhook verification is HMAC-SHA256
// over "<timestamp>.<raw body>" (Stripe's documented scheme).

import { createHmac, timingSafeEqual } from "node:crypto";

export function stripeSecretKey(): string {
  return (process.env.STRIPE_SECRET_KEY ?? "").trim();
}

export function stripeWebhookSecret(): string {
  return (process.env.STRIPE_WEBHOOK_SECRET ?? "").trim();
}

/** Real charging only when we can both charge AND verify the webhook. */
export function paymentsEnabled(): boolean {
  return stripeSecretKey().length > 0 && stripeWebhookSecret().length > 0;
}

function apiBase(): string {
  // Overridable for scratch tests against a local stub; production
  // leaves this unset and talks to Stripe.
  return (process.env.STRIPE_API_BASE ?? "https://api.stripe.com").replace(/\/+$/, "");
}

export function appOrigin(): string {
  const configured = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/.test(configured)) return configured;
  return "https://themajikroom.com";
}

type FormValue = string | number | boolean | undefined | null;

function encodeForm(params: Record<string, FormValue>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    out.set(key, String(value));
  }
  return out.toString();
}

async function stripeRequest(
  method: "POST" | "DELETE" | "GET",
  path: string,
  params: Record<string, FormValue>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${stripeSecretKey()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: method === "POST" ? encodeForm(params) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = data.error as { message?: string } | undefined;
    throw new Error(err?.message ?? `Stripe request failed (${res.status})`);
  }
  return data;
}

export interface CheckoutArgs {
  kind: "tip" | "boost" | "shop" | "host" | "shelf" | "highlight" | "tokens";
  /** One-time amount, or the monthly subscription price. */
  amountCents: number;
  productName: string;
  customerEmail?: string;
  /** Everything the webhook needs to write the ledger row. Values are
   *  strings; keep each under Stripe's 500-char metadata cap. */
  metadata: Record<string, string>;
}

/** Creates a hosted Checkout session and returns its URL. */
export async function createCheckoutSession(args: CheckoutArgs): Promise<{ id: string; url: string }> {
  const origin = appOrigin();
  const recurring = args.kind === "host" || args.kind === "shelf";
  const configuredPriceId = (
    args.kind === "host"
      ? (process.env.STRIPE_HOST_PRICE_ID ?? "")
      : args.kind === "shelf"
        ? (process.env.STRIPE_SHELF_PRICE_ID ?? "")
        : ""
  ).trim();
  const params: Record<string, FormValue> = {
    mode: recurring ? "subscription" : "payment",
    success_url: `${origin}/?payment=success&kind=${args.kind}`,
    cancel_url: `${origin}/?payment=cancelled&kind=${args.kind}`,
    customer_email: args.customerEmail,
    "line_items[0][quantity]": 1,
  };
  if (recurring && configuredPriceId) {
    params["line_items[0][price]"] = configuredPriceId;
  } else {
    params["line_items[0][price_data][currency]"] = "usd";
    params["line_items[0][price_data][unit_amount]"] = args.amountCents;
    params["line_items[0][price_data][product_data][name]"] = args.productName.slice(0, 200);
    if (recurring) params["line_items[0][price_data][recurring][interval]"] = "month";
  }
  for (const [key, value] of Object.entries(args.metadata)) {
    params[`metadata[${key}]`] = value.slice(0, 490);
    if (recurring) params[`subscription_data[metadata][${key}]`] = value.slice(0, 490);
  }
  const session = await stripeRequest("POST", "/v1/checkout/sessions", params);
  const url = typeof session.url === "string" ? session.url : "";
  const id = typeof session.id === "string" ? session.id : "";
  if (!url || !id) throw new Error("Stripe didn't return a checkout link — try again.");
  return { id, url };
}

/** Cancels a Stripe subscription immediately (host plan / Reel Shelf cancel). */
export async function cancelStripeSubscription(subscriptionId: string): Promise<void> {
  await stripeRequest("DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {});
}

// ---- Stripe Connect payouts ----
// Separate charges and transfers: charges land in the platform account
// exactly as today, and an artist's 90% shares move to their own
// connected Express account only when THEY tap Cash out (a Transfer).
// One account per artist, created on first connect; onboarding is
// Stripe-hosted through an account link.

/** Creates the artist's Express account and returns its id (acct_…). */
export async function createConnectAccount(): Promise<string> {
  const account = await stripeRequest("POST", "/v1/accounts", {
    type: "express",
    country: "US",
    business_type: "individual",
    "capabilities[transfers][requested]": true,
  });
  const id = typeof account.id === "string" ? account.id : "";
  if (!id) throw new Error("Stripe didn't create your payout account — try again.");
  return id;
}

/** Creates a fresh hosted onboarding link for a connected account. */
export async function createAccountLink(accountId: string): Promise<string> {
  const origin = appOrigin();
  const link = await stripeRequest("POST", "/v1/account_links", {
    account: accountId,
    refresh_url: `${origin}/?connect=refresh`,
    return_url: `${origin}/?connect=done`,
    type: "account_onboarding",
  });
  const url = typeof link.url === "string" ? link.url : "";
  if (!url) throw new Error("Stripe didn't return a setup link — try again.");
  return url;
}

/** Live truth for a connected account: can it receive payouts yet? */
export async function getConnectAccount(
  accountId: string,
): Promise<{ payoutsEnabled: boolean; detailsSubmitted: boolean }> {
  const account = await stripeRequest("GET", `/v1/accounts/${encodeURIComponent(accountId)}`, {});
  return {
    payoutsEnabled: account.payouts_enabled === true,
    detailsSubmitted: account.details_submitted === true,
  };
}

/**
 * Sends one payout to a connected account. The payout id rides along in
 * the transfer group and metadata so Stripe's side always names the
 * exact cash-out it belongs to.
 */
export async function createTransfer(args: {
  amountCents: number;
  destination: string;
  payoutId: number;
}): Promise<string> {
  const transfer = await stripeRequest("POST", "/v1/transfers", {
    amount: args.amountCents,
    currency: "usd",
    destination: args.destination,
    transfer_group: `payout_${args.payoutId}`,
    "metadata[payoutId]": String(args.payoutId),
  });
  const id = typeof transfer.id === "string" ? transfer.id : "";
  if (!id) throw new Error("Stripe didn't confirm that cash out — try again.");
  return id;
}

/**
 * Verifies a Stripe webhook signature header against the raw body.
 * Rejects stale timestamps (>5 min) the way Stripe's libraries do.
 */
export function verifyStripeWebhook(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  const secret = stripeWebhookSecret();
  if (!secret || !signatureHeader) return false;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of signatureHeader.split(",")) {
    const [key, value] = part.split("=", 2);
    if (key?.trim() === "t") timestamp = value?.trim() ?? "";
    if (key?.trim() === "v1" && value) signatures.push(value.trim());
  }
  if (!timestamp || signatures.length === 0) return false;
  const ageSec = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, "utf8");
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
  });
}
