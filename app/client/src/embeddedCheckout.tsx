// Stripe Embedded Checkout — the payment form mounts inside the
// site, so a buyer never leaves themajikroom.com to pay.
//
// Flow: a money action returns either a hosted `checkoutUrl` (fallback,
// when the server has no publishable key) or a `checkoutClientSecret`
// (embedded). startCheckout() prefers the secret: the shared
// EmbeddedCheckoutMount loads Stripe.js with the publishable key the
// App publishes from the platform payload, initializes Stripe's
// embedded checkout, and mounts it in place. Stripe handles the card
// form (PCI stays with Stripe; numbers never touch this page's own
// code) and, on completion, navigates to the session's return_url —
// the same `?payment=success&kind=…` URL the hosted flow used, so the
// existing return banners confirm the result. The ledger record still
// comes only from the signed webhook; closing the form abandons the
// session and records nothing.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { t as tr } from "./i18n";

interface StripeEmbeddedCheckout {
  mount: (target: string | HTMLElement) => void;
  destroy: () => void;
}
interface StripeJs {
  initEmbeddedCheckout: (options: { clientSecret: string }) => Promise<StripeEmbeddedCheckout>;
}

declare global {
  interface Window {
    Stripe?: (publishableKey: string) => StripeJs;
  }
}

// The publishable key arrives with the platform payload; the App
// publishes it here so any purchase surface can mount a checkout
// without threading the key through every panel's props.
let publishableKey: string | null = null;
const keyWaiters: ((key: string | null) => void)[] = [];

export function setStripePublishableKey(key: string | null): void {
  publishableKey = key;
  while (keyWaiters.length > 0) keyWaiters.shift()!(key);
}

function whenPublishableKey(): Promise<string | null> {
  if (publishableKey) return Promise.resolve(publishableKey);
  return new Promise((resolve) => {
    keyWaiters.push(resolve);
    // The App publishes the key as soon as the platform payload lands
    // (normally long before anyone checks out). The timeout only
    // guards a payload that never arrives.
    window.setTimeout(() => resolve(publishableKey), 8000);
  });
}

let stripeJsPromise: Promise<StripeJs | null> | null = null;

function loadStripeJs(key: string): Promise<StripeJs | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.Stripe) return Promise.resolve(window.Stripe(key));
  if (!stripeJsPromise) {
    stripeJsPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://js.stripe.com/v3/";
      script.async = true;
      script.onload = () => resolve(window.Stripe ? window.Stripe(key) : null);
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    });
  }
  return stripeJsPromise;
}

/** Hosted-mode fallback: navigate to Stripe's page, as before. */
export function goToCheckout(url: string | null | undefined): boolean {
  if (!url) return false;
  window.location.href = url;
  return true;
}

export interface CheckoutResultLike {
  checkoutUrl?: string | null;
  checkoutClientSecret?: string | null;
}

export function EmbeddedCheckoutMount({
  clientSecret,
  onClose,
}: {
  clientSecret: string;
  onClose: () => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let checkout: StripeEmbeddedCheckout | null = null;
    let cancelled = false;
    void (async () => {
      const key = await whenPublishableKey();
      const stripe = key ? await loadStripeJs(key) : null;
      if (!stripe || !mountRef.current) {
        if (!cancelled) setFailed(true);
        return;
      }
      try {
        checkout = await stripe.initEmbeddedCheckout({ clientSecret });
        if (cancelled) {
          checkout.destroy();
          return;
        }
        checkout.mount(mountRef.current);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      checkout?.destroy();
    };
  }, [clientSecret]);

  return (
    <div className="mt-3 bg-[#150b21] p-3 outline outline-1 outline-white/10">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-[#e8d9cf]">{tr("Secure checkout — right here, powered by Stripe")}</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 shrink-0 px-2 text-sm font-semibold text-[var(--accent)]"
        >
          {tr("Close")}
        </button>
      </div>
      {failed ? (
        <p className="text-sm text-[#cfcfd4]">
          {tr("The payment form couldn't load here. Nothing was charged — close this and try again.")}
        </p>
      ) : (
        <div ref={mountRef} />
      )}
    </div>
  );
}

/**
 * One hook for every purchase surface: startCheckout(result) mounts
 * the embedded form in place when the action returned a client
 * secret, and falls back to the hosted redirect when it returned a
 * URL. Render `checkoutNode` inside the surface (dialog or section)
 * where the buyer already is.
 */
export function useEmbeddedCheckout(options?: { onEmbeddedClose?: () => void }): {
  startCheckout: (result: CheckoutResultLike) => boolean;
  checkoutNode: ReactNode;
  checkoutOpen: boolean;
} {
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const closeRef = useRef(options?.onEmbeddedClose);
  closeRef.current = options?.onEmbeddedClose;

  const startCheckout = (result: CheckoutResultLike): boolean => {
    if (result.checkoutClientSecret) {
      setClientSecret(result.checkoutClientSecret);
      return true;
    }
    return goToCheckout(result.checkoutUrl);
  };

  const checkoutNode: ReactNode =
    clientSecret != null ? (
      <EmbeddedCheckoutMount
        clientSecret={clientSecret}
        onClose={() => {
          setClientSecret(null);
          closeRef.current?.();
        }}
      />
    ) : null;

  return { startCheckout, checkoutNode, checkoutOpen: clientSecret != null };
}
