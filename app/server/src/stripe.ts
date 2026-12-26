// Stripe, env-keys-only. Nothing here runs until BOTH keys are set in
// Railway Variables (never in code, never in chat):
//   STRIPE_SECRET_KEY      — sk_live_… (or sk_test_… while testing)
//   STRIPE_WEBHOOK_SECRET  — whsec_… for the /stripe/webhook endpoint
// Optional: STRIPE_PUBLISHABLE_KEY (set it to switch every Checkout
// to EMBEDDED mode — the payment form mounts inside the site and the
// buyer never leaves themajikroom.com; without it, sessions fall back
// to hosted Checkout exactly as before), STRIPE_HOST_PRICE_ID (a
// recurring Price for the $2.99/mo Host plan;
// without it the price is built inline), STRIPE_SHELF_PRICE_ID (same
// for the $5/mo Reel Shelf), APP_BASE_URL (return URLs).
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

/** The public key the client loads Stripe.js with. Its presence is
 *  what switches Checkout sessions to embedded mode. */
export function stripePublishableKey(): string {
  return (process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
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
  kind: "tip" | "boost" | "shop" | "host" | "shelf" | "highlight" | "artist_premium" | "host_premium";
  /** One-time amount, or the subscription price for the interval. */
  amountCents: number;
  /** Billing interval for subscription kinds. Defaults to "month";
   *  "year" is the Host Premium yearly price. */
  interval?: "month" | "year";
  /**
   * One-time credit toward the FIRST invoice of a subscription —
   * the Host Premium upgrade credit: a Basic host's $2.99 is
   * credited toward the $6.99 premium, so the first period charges
   * $4.00 and renewals charge the full price. Implemented as a
   * duration:"once" coupon created for this checkout, so Stripe
   * itself applies it exactly once, to the first invoice only.
   */
  upgradeCreditCents?: number;
  productName: string;
  customerEmail?: string;
  /** Everything the webhook needs to write the ledger row. Values are
   *  strings; keep each under Stripe's 500-char metadata cap. */
  metadata: Record<string, string>;
}

export interface CheckoutSessionResult {
  id: string;
  /** Hosted-mode redirect URL. Null in embedded mode. */
  url: string | null;
  /** Embedded-mode client secret for Stripe.js initEmbeddedCheckout.
   *  Null in hosted (fallback) mode. */
  clientSecret: string | null;
}

/**
 * Creates a Checkout session. When STRIPE_PUBLISHABLE_KEY is set the
 * session is EMBEDDED: Stripe returns a client_secret and the client
 * mounts the payment form in place — the buyer never leaves the site,
 * and completion lands on the same `?payment=success&kind=…` return
 * URL the hosted flow used (return_url), so the existing return
 * banners pick it up. Without a publishable key the session is HOSTED
 * exactly as before and the caller gets the redirect URL — the site
 * never breaks for a missing key.
 */
export async function createCheckoutSession(args: CheckoutArgs): Promise<CheckoutSessionResult> {
  const origin = appOrigin();
  const embedded = stripePublishableKey().length > 0;
  const recurring = args.kind === "host" || args.kind === "shelf" || args.kind === "artist_premium" || args.kind === "host_premium";
  const configuredPriceId = (
    args.kind === "host"
      ? (process.env.STRIPE_HOST_PRICE_ID ?? "")
      : args.kind === "shelf"
        ? (process.env.STRIPE_SHELF_PRICE_ID ?? "")
        : ""
  ).trim();
  const params: Record<string, FormValue> = {
    mode: recurring ? "subscription" : "payment",
    customer_email: args.customerEmail,
    "line_items[0][quantity]": 1,
  };
  if (embedded) {
    params.ui_mode = "embedded";
    // Embedded sessions take return_url instead of success/cancel
    // URLs; it points at the hosted flow's success URL so completion
    // lands on the exact same return banner.
    params.return_url = `${origin}/?payment=success&kind=${args.kind}`;
  } else {
    params.success_url = `${origin}/?payment=success&kind=${args.kind}`;
    params.cancel_url = `${origin}/?payment=cancelled&kind=${args.kind}`;
  }
  if (recurring && args.upgradeCreditCents && args.upgradeCreditCents > 0) {
    // The upgrade credit rides as a one-time coupon on this session:
    // Stripe nets it off the first invoice only — renewals bill the
    // full subscription price, and no webhook replay can re-apply it
    // (discounts live on the session, not in our handlers).
    const coupon = await stripeRequest("POST", "/v1/coupons", {
      amount_off: args.upgradeCreditCents,
      currency: "usd",
      duration: "once",
      name: "Host Premium upgrade credit — your Basic month, credited",
    });
    const couponId = typeof coupon.id === "string" ? coupon.id : "";
    if (!couponId) throw new Error("Stripe didn't set up the upgrade credit — try again.");
    params["discounts[0][coupon]"] = couponId;
  }
  if (recurring && configuredPriceId) {
    params["line_items[0][price]"] = configuredPriceId;
  } else {
    params["line_items[0][price_data][currency]"] = "usd";
    params["line_items[0][price_data][unit_amount]"] = args.amountCents;
    params["line_items[0][price_data][product_data][name]"] = args.productName.slice(0, 200);
    if (recurring) params["line_items[0][price_data][recurring][interval]"] = args.interval ?? "month";
  }
  for (const [key, value] of Object.entries(args.metadata)) {
    params[`metadata[${key}]`] = value.slice(0, 490);
    if (recurring) params[`subscription_data[metadata][${key}]`] = value.slice(0, 490);
  }
  const session = await stripeRequest("POST", "/v1/checkout/sessions", params);
  const id = typeof session.id === "string" ? session.id : "";
  if (embedded) {
    const clientSecret = typeof session.client_secret === "string" ? session.client_secret : "";
    if (!clientSecret || !id) throw new Error("Stripe didn't return a checkout form — try again.");
    return { id, url: null, clientSecret };
  }
  const url = typeof session.url === "string" ? session.url : "";
  if (!url || !id) throw new Error("Stripe didn't return a checkout link — try again.");
  return { id, url, clientSecret: null };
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
