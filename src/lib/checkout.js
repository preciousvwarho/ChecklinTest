import { getActiveSubscription, startCheckout, verifyPaystackPayment } from "./api";
import { getAuthToken } from "./session";

// Kept until the payment is confirmed, so it survives the trip to Paystack and back.
const KEY = "checkin_pending_payment";
export const PAYMENT_FAILED = "Payment could not be confirmed. Please try again or contact support.";

export function getPendingPayment() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export async function payWithPaystack({ organizationId, planId, interval }) {
  console.log("[checkout] starting", { organizationId, planId, interval });
  const res = await startCheckout({
    organizationId,
    planId,
    interval,
    // Set VITE_PAYSTACK_CALLBACK_URL (e.g. https://your-domain.com/subscription) if the
    // backend rejects the default, which is this site's own /subscription page.
    callbackUrl: import.meta.env.VITE_PAYSTACK_CALLBACK_URL || `${window.location.origin}/subscription`,
    token: getAuthToken(),
  });
  const paystack = res.data?.paystack || res.paystack;
  if (!paystack?.reference || !paystack?.authorizationUrl) throw new Error("Checkout could not be started.");
  localStorage.setItem(KEY, JSON.stringify({ reference: paystack.reference, organizationId, planId, interval }));
  window.location.assign(paystack.authorizationUrl);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Verifies the saved reference and resolves only once the active subscription shows the paid plan. */
export async function confirmPayment(pending, attempts = 4) {
  const { reference, organizationId, planId, interval } = pending;
  let processed = false;
  for (let i = 0; i < attempts; i += 1) {
    const token = getAuthToken();
    try {
      if (!processed) {
        const res = await verifyPaystackPayment({ organizationId, reference, token });
        const result = res.data || res;
        processed = result.processed === true || result.reason === "payment already processed";
      }
      if (processed) {
        const active = (await getActiveSubscription({ organizationId, token })).data;
        const price = active?.planPricing;
        const samePlan = (price?.plan?.id || price?.planId) === planId && price?.interval === interval;
        if (samePlan && (!active.status || String(active.status).toUpperCase() === "ACTIVE")) {
          localStorage.removeItem(KEY);
          window.dispatchEvent(new Event("checkin:subscription-updated"));
          return true;
        }
      }
    } catch (err) {
      console.error("[checkout] confirmation failed:", err);
    }
    if (i < attempts - 1) await wait(2000);
  }
  return false;
}
