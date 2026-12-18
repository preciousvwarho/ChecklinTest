import { getOrganizations } from "./api";
import { getAuthToken, pickActiveOrgRow } from "./session";

export const CUSTOM_PLAN_EVENT = "checkin:custom-plan-request";
export const SUBSCRIPTION_EVENT = "checkin:subscription-updated";

const idOfRow = (r) => r?.organizationId || r?.organization?.id || r?.id;

/**
 * Handles the `customPlanRequest` push payload:
 * { type, status, organizationId, customPlanRequestId, subscriptionId }
 * - ignores it unless organizationId matches the active organization
 * - tells the UI to refresh GET /v1/subscriptions/custom-request
 * - after APPROVED, also tells it to refresh the active subscription/plan
 */
export async function handleCustomPlanPush(data) {
  if (!data || data.type !== "customPlanRequest") return;
  const token = getAuthToken();
  if (!token) return;
  try {
    const res = await getOrganizations({ token });
    const active = idOfRow(pickActiveOrgRow(res.data || []));
    if (!active || active !== data.organizationId) return;
  } catch (err) {
    console.error("[push] couldn't resolve active organization:", err);
    return;
  }
  window.dispatchEvent(new CustomEvent(CUSTOM_PLAN_EVENT, { detail: data }));
  if (data.status === "APPROVED") window.dispatchEvent(new Event(SUBSCRIPTION_EVENT));
}

// Push payloads may arrive bare or wrapped ({ data }, { notification: { data } }).
function unwrap(msg) {
  const d = msg?.data ?? msg;
  return d?.data && typeof d.data === "object" ? d.data : d;
}

/**
 * Wires incoming pushes to handlers. Listens for:
 *  - service-worker postMessage (background/foreground web push)
 *  - a `checkin:push` window event (dispatch it from your FCM onMessage callback)
 * Returns an unsubscribe function.
 */
export function installPushListeners() {
  const onSw = (event) => handleCustomPlanPush(unwrap(event));
  const onWindow = (event) => handleCustomPlanPush(unwrap({ data: event.detail }));
  navigator.serviceWorker?.addEventListener?.("message", onSw);
  window.addEventListener("checkin:push", onWindow);
  return () => {
    navigator.serviceWorker?.removeEventListener?.("message", onSw);
    window.removeEventListener("checkin:push", onWindow);
  };
}
