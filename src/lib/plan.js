import { useEffect, useState } from "react";
import { getActiveSubscription, getOrganizations } from "./api";
import { getAuthToken, pickActiveOrgRow } from "./session";

export const PLAN = { BASIC: "BASIC", STANDARD: "STANDARD", ADVANCED: "ADVANCED", UNKNOWN: "UNKNOWN" };
export const UPGRADE_EXPORT = "Report export is available on paid plans.";

/**
 * Normalises whatever the backend calls the plan into BASIC | STANDARD | ADVANCED.
 * FREE -> BASIC, CUSTOM -> ADVANCED. Unknown/missing fails closed to BASIC.
 */
export function normalizePlan(raw) {
  const value =
    raw && typeof raw === "object" ? raw.name || raw.type || raw.code || raw.tier || "" : raw || "";
  const v = String(value).trim().toUpperCase();
  if (v.includes("ADVANCED") || v.includes("CUSTOM")) return PLAN.ADVANCED;
  if (v.includes("STANDARD")) return PLAN.STANDARD;
  return PLAN.BASIC;
}

const idOf = (r) => r?.organizationId || r?.organization?.id || r?.id;

// UNKNOWN (e.g. no MANAGE_SUBSCRIPTION permission): let the request go through; the backend enforces the plan.
export const canViewAnalyticsDetail = (plan) => !!plan && plan !== PLAN.BASIC;
export const canViewAiInsight = (plan) => plan === PLAN.ADVANCED;

async function loadPlan(organizationId) {
  const token = getAuthToken();
  const rows = (await getOrganizations({ token })).data || [];
  const row = (organizationId && rows.find((r) => idOf(r) === organizationId)) || pickActiveOrgRow(rows);
  const orgId = organizationId || idOf(row);
  try {
    const res = await getActiveSubscription({ organizationId: orgId, token });
    const info = res.data?.planPricing?.plan || null; // no active subscription = free
    return {
      plan: normalizePlan(info?.analyticsAccess),
      apiAccess: info?.apiAccess === true,
      pricing: res.data?.planPricing || null,
      organizationId: orgId,
    };
  } catch (err) {
    console.error("[usePlan] active subscription unavailable:", err);
    const raw = row?.organization?.plan ?? row?.organization?.subscriptionPlan ?? row?.plan;
    return { plan: raw ? normalizePlan(raw) : PLAN.UNKNOWN, apiAccess: false, pricing: null, organizationId: orgId };
  }
}

/** Plan of the given (or active) organization. plan is null while loading. */
export function usePlan(organizationId) {
  const [state, setState] = useState({ plan: null, apiAccess: false, pricing: null, organizationId: null });
  const [refreshKey, setRefreshKey] = useState(0);

  // A push (e.g. Custom plan approved) fires this so the plan is re-read.
  useEffect(() => {
    const bump = () => setRefreshKey((k) => k + 1);
    window.addEventListener("checkin:subscription-updated", bump);
    return () => window.removeEventListener("checkin:subscription-updated", bump);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPlan(organizationId)
      .then((next) => !cancelled && setState(next))
      .catch((err) => {
        console.error("[usePlan] failed:", err);
        if (!cancelled) setState((s) => ({ ...s, plan: PLAN.UNKNOWN }));
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId, refreshKey]);

  return { ...state, loading: state.plan === null };
}
