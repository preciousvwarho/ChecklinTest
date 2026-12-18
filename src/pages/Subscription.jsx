import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Mail, Phone, Users } from "lucide-react";
import AppShell from "../components/AppShell";
import { createCustomPlanRequest, getCustomPlanRequest, getOrganizations, getSubscriptionPlans } from "../lib/api";
import { getAuthToken } from "../lib/session";
import { usePlan, PLAN } from "../lib/plan";
import { CUSTOM_PLAN_EVENT } from "../lib/push";
import { confirmPayment, getPendingPayment, payWithPaystack, PAYMENT_FAILED } from "../lib/checkout";

const PHONE_RE = /^\+?[0-9]{7,15}$/;
const STATUS_TEXT = {
  PENDING: "We've received your request. Our team will reach out soon.",
  CONTACTED: "Our team has contacted you. Check your phone for a call or message.",
  APPROVED: "Your Custom plan has been approved.",
};

const toPlanList = (data) => (Array.isArray(data) ? data : Array.isArray(data?.plans) ? data.plans : []);
const titleCase = (v) => String(v).charAt(0) + String(v).slice(1).toLowerCase();

// The backend sends amounts in kobo.
const toNaira = (amount) => (amount === undefined || amount === null ? null : Number(amount) / 100);
const money = (n, currency, decimals = 0) =>
  `${currency} ${n.toLocaleString("en-NG", { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;
const isYearly = (interval) => /year|annual/i.test(interval);

function featuresOf(info) {
  const given = (Array.isArray(info.features) ? info.features : [])
    .map((f) => (typeof f === "string" ? f : f?.name || f?.title || f?.description || ""))
    .filter(Boolean);
  if (given.length) return given;
  return [
    info.maxUsers ? `Up to ${info.maxUsers} users` : null,
    info.analyticsAccess ? `${titleCase(info.analyticsAccess)} analytics` : null,
    info.isFree ? "Tasks, check-ins & chat" : "Project reports",
    info.apiAccess ? "API access" : null,
  ].filter(Boolean);
}

// Groups the API rows into one card per plan, each holding its monthly / yearly prices.
function toCards(plans) {
  const cards = new Map();
  plans.forEach((p, i) => {
    const info = p.plan || p;
    const name = info.name || info.title || `Plan ${i + 1}`;
    const pricing = p.planPricing || p.planPricings || p.pricing || p.prices;
    const rows = Array.isArray(pricing) ? pricing : [pricing || p];
    const card = cards.get(name) || { name, info, planId: p.planId || info.id, prices: [] };
    rows.forEach((r) => {
      const amount = toNaira(r.amount ?? r.price);
      if (!amount) return;
      const interval = String(r.interval || "MONTHLY");
      if (card.prices.some((x) => isYearly(x.interval) === isYearly(interval))) return;
      card.prices.push({ id: r.id || `${name}-${interval}`, amount, interval, currency: r.currency || "NGN" });
    });
    card.prices.sort((a, b) => isYearly(a.interval) - isYearly(b.interval));
    cards.set(name, card);
  });
  return [...cards.values()];
}

export default function Subscription() {
  const navigate = useNavigate();
  const { plan, apiAccess, pricing: activePricing, organizationId } = usePlan();
  const [paying, setPaying] = useState(false);
  const [payment, setPayment] = useState(""); // "" | checking | done | failed
  const checked = useRef(false);
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState("");
  const [step, setStep] = useState("plans"); // plans | duration | custom
  const [selected, setSelected] = useState("");
  const [priceId, setPriceId] = useState("");
  const [notice, setNotice] = useState("");
  const [request, setRequest] = useState(null);
  const [noAccess, setNoAccess] = useState(false);
  const [orgInfo, setOrgInfo] = useState(null); // { name, role } of the org this page is paying for
  const [form, setForm] = useState({ name: "", phone: "", users: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const refresh = useCallback(
    () =>
      getCustomPlanRequest({ token: getAuthToken() })
        .then((res) => setRequest(res?.data || null))
        .catch((err) => {
          if (err.status === 403) setNoAccess(true);
          else console.error("[Subscription] custom request:", err);
        }),
    []
  );

  useEffect(() => {
    getSubscriptionPlans({ token: getAuthToken() })
      .then((res) => setPlans(toPlanList(res?.data)))
      .catch((err) => setPlansError(err.message || "Couldn't load plans."))
      .finally(() => setPlansLoading(false));
    refresh();
    window.addEventListener(CUSTOM_PLAN_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(CUSTOM_PLAN_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!organizationId) return;
    getOrganizations({ token: getAuthToken() })
      .then((res) => {
        const row = (res.data || []).find((r) => (r.organizationId || r.organization?.id || r.id) === organizationId);
        if (row) setOrgInfo({ name: row.organization?.name || row.name, role: row.orgRole?.name || row.role?.name || "" });
      })
      .catch(() => {});
  }, [organizationId]);

  const checkPayment = useCallback(() => {
    const pending = getPendingPayment();
    if (!pending) return;
    setPayment("checking");
    confirmPayment(pending).then((ok) => setPayment(ok ? "done" : "failed"));
  }, []);

  // Back from Paystack: the redirect alone proves nothing, so always verify with the backend.
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    checkPayment();
  }, [checkPayment]);

  const pay = async () => {
    const price = card.prices.find((p) => p.id === priceId);
    setPaying(true);
    setNotice("");
    try {
      await payWithPaystack({
        organizationId,
        planId: card.planId,
        interval: isYearly(price.interval) ? "YEARLY" : "MONTHLY",
      });
    } catch (err) {
      console.error("[Subscription] checkout failed:", err);
      setNotice(
        err.status === 403
          ? "You don't have permission to manage this organization's subscription."
          : err.status >= 500
          ? "The payment service had a problem starting checkout. Please try again in a moment."
          : err.message
      );
      setPaying(false);
    }
  };

  const cards = toCards(plans);
  const card = cards.find((c) => c.name === selected);
  const currentName = activePricing?.plan?.name || (plan === PLAN.BASIC ? "Free" : "");
  const isCurrent = (c) => c.name.toLowerCase() === currentName.toLowerCase();

  const go = (next) => {
    setNotice("");
    setStep(next);
  };

  const continueFromPlans = () => {
    if (card.info.isCustom && !card.prices.length) return go("custom");
    if (!card.prices.length) return setNotice("This plan is free. No payment is needed.");
    setPriceId("");
    go("duration");
  };

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const filled = form.name.trim() && form.phone.trim() && form.users;

  const submit = async () => {
    const phone = form.phone.replace(/[\s-]/g, "");
    const users = Number(form.users);
    if (!PHONE_RE.test(phone)) return setFormError("Enter a valid phone number, e.g. +2348012345678.");
    if (!Number.isInteger(users) || users < 1) return setFormError("Expected users must be a whole number of at least 1.");
    setSubmitting(true);
    setFormError("");
    try {
      await createCustomPlanRequest({
        contactName: form.name.trim(),
        phoneNumber: phone,
        expectedUsers: users,
        message: form.message.trim(),
        token: getAuthToken(),
      });
      await refresh();
    } catch (err) {
      setFormError(err.message || "Couldn't send your request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const openRequest = request && request.status !== "REJECTED";
  const title = { plans: "Subscription Plan", duration: "Plan Duration", custom: "Custom subscription" }[step];

  const radio = (on) => <span className={`sp-radio${on ? " on" : ""}`} />;

  const input = (key, label, Icon, placeholder, type = "text") => (
    <label className="sp-field">
      <span>{label}</span>
      <div className="sp-input">
        <Icon size={18} />
        <input type={type} min={type === "number" ? 1 : undefined} value={form[key]} onChange={set(key)} placeholder={placeholder} />
      </div>
    </label>
  );

  return (
    <AppShell>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap');
        .sp { max-width: 560px; margin: 0; min-height: 100vh; display: flex; flex-direction: column; padding: 10px 40px 0; box-sizing: border-box; font-family: Poppins, sans-serif; color: #141b1f; }
        @media (max-width: 640px) { .sp { padding: 0 20px; } }
        .sp-head { position: sticky; top: 0; z-index: 2; background: #fff; display: flex; align-items: center; padding: 22px 0; }
        .sp-back { width: 44px; height: 44px; border-radius: 50%; border: 1px solid #eef0f1; background: #fff; box-shadow: 0 4px 12px rgba(0,0,0,.05); display: flex; align-items: center; justify-content: center; cursor: pointer; }
        .sp-head h1 { flex: 1; text-align: center; font-size: 19px; font-weight: 600; margin: 0; padding-right: 44px; }
        .sp-body { flex: 1; }
        .sp-card { display: flex; gap: 18px; width: 100%; box-sizing: border-box; text-align: left; font: inherit; color: inherit; background: #fff; border: 1.5px solid #e4e7ea; border-radius: 14px; padding: 22px 18px; margin-bottom: 26px; cursor: pointer; }
        .sp-card.on { border-color: #0C93CF; background: #EEF9FF; }
        .sp-radio { flex-shrink: 0; width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid #cfd5da; margin-top: 5px; }
        .sp-radio.on { border-color: #0C93CF; background: #0C93CF; box-shadow: inset 0 0 0 3px #fff; }
        .sp-name { font-size: 20px; font-weight: 500; display: flex; align-items: center; gap: 12px; }
        .sp-badge { font-size: 11px; color: #0C93CF; background: #EEF9FF; border-radius: 8px; padding: 3px 10px; }
        .sp-desc { font-size: 12.5px; color: #6b7680; margin-top: 10px; }
        .sp-card ul { margin: 12px 0 0; padding-left: 18px; font-size: 12.5px; color: #6b7680; line-height: 2.2; }
        .sp-card li::marker { color: #0C93CF; }
        .sp-prices { display: flex; flex-wrap: wrap; gap: 6px 20px; margin-top: 12px; font-size: 14px; }
        .sp-sub { font-size: 22px; font-weight: 500; margin: 8px 0 6px; }
        .sp-hint { font-size: 12px; color: #9aa4aa; margin: 0 0 30px; }
        .sp-duration { align-items: center; padding: 26px 24px; margin-bottom: 22px; }
        .sp-duration .sp-radio { margin-top: 0; }
        .sp-field { display: block; margin-bottom: 26px; font-size: 14px; }
        .sp-input { display: flex; align-items: center; gap: 14px; margin-top: 8px; border: 1px solid #e4e7ea; border-radius: 14px; padding: 0 18px; min-height: 58px; color: #6b7680; }
        .sp-input input, .sp-input textarea { flex: 1; min-width: 0; border: none; outline: none; font: inherit; color: #141b1f; background: none; }
        .sp-input textarea { min-height: 140px; padding: 16px 0; resize: vertical; }
        .sp-input:focus-within { border-color: #0C93CF; }
        .sp-foot { position: sticky; bottom: 0; background: #fff; padding: 16px 0 28px; }
        .sp-btn { width: 100%; height: 56px; border: none; border-radius: 10px; background: #0C93CF; color: #fff; font: 500 15px Poppins, sans-serif; cursor: pointer; }
        .sp-btn:disabled { opacity: .7; cursor: default; }
        .sp-note { font-size: 13px; color: #3a4247; text-align: center; margin: 0 0 12px; }
        .sp-error { font-size: 12.5px; color: #d64545; margin-bottom: 12px; }
        .sp-link { display: block; margin: 0 auto 16px; border: none; background: none; color: #0C93CF; font: inherit; font-size: 13px; cursor: pointer; }
      `}</style>

      <div className="sp">
        <div className="sp-head">
          <button type="button" className="sp-back" aria-label="Back" onClick={() => (step === "plans" ? navigate(-1) : go("plans"))}>
            <ArrowLeft size={18} />
          </button>
          <h1>{title}</h1>
        </div>

        <div className="sp-body">
          {step === "plans" && (
            <>
              {payment === "checking" && <p className="sp-note">Confirming your payment…</p>}
              {payment === "done" && <p className="sp-note">Payment confirmed. Your plan is now active.</p>}
              {payment === "failed" && (
                <>
                  <div className="sp-error">{PAYMENT_FAILED}</div>
                  <button type="button" className="sp-link" onClick={checkPayment}>Check again</button>
                </>
              )}
              {plansLoading && <div className="sp-note">Loading plans…</div>}
              {plansError && <div className="sp-error">{plansError}</div>}
              {cards.map((c) => (
                <button type="button" key={c.name} className={`sp-card${selected === c.name ? " on" : ""}`} aria-pressed={selected === c.name}
                  onClick={() => { setSelected(c.name); setNotice(""); }}>
                  {radio(selected === c.name)}
                  <div>
                    <div className="sp-name">{c.name}{isCurrent(c) && <span className="sp-badge">Current</span>}</div>
                    {c.info.description && <div className="sp-desc">{c.info.description}</div>}
                    <ul>{featuresOf(c.info).map((f) => <li key={f}>{f}</li>)}</ul>
                    <div className="sp-prices">
                      {c.prices.map((p) => (
                        <span key={p.id}>{money(p.amount, p.currency)}/{isYearly(p.interval) ? "year" : "month"}</span>
                      ))}
                      {!c.prices.length && c.info.isCustom && <span>Custom pricing</span>}
                    </div>
                  </div>
                </button>
              ))}
              {apiAccess && <button type="button" className="sp-link" onClick={() => navigate("/api-keys")}>Manage API keys</button>}
            </>
          )}

          {step === "duration" && card && (
            <>
              <h2 className="sp-sub">{card.name}</h2>
              <p className="sp-hint">For teams of up to {card.info.maxUsers} users. Select a billing interval.</p>
              {card.prices.map((p) => (
                <button type="button" key={p.id} className={`sp-card sp-duration${priceId === p.id ? " on" : ""}`} aria-pressed={priceId === p.id}
                  onClick={() => { setPriceId(p.id); setNotice(""); }}>
                  {radio(priceId === p.id)}
                  <div>
                    <div className="sp-name">{isYearly(p.interval) ? "Yearly" : "Monthly"} Subscription</div>
                    <div className="sp-desc">Cost {money(p.amount, p.currency, 2)}</div>
                  </div>
                </button>
              ))}
            </>
          )}

          {step === "custom" &&
            (noAccess ? (
              <p className="sp-note">Only an organization admin can request a Custom plan.</p>
            ) : openRequest ? (
              <p className="sp-note">{STATUS_TEXT[request.status] || request.status}</p>
            ) : (
              <>
                {input("name", "Contact Name", Mail, "Enter contact name")}
                {input("phone", "Phone Number", Phone, "Enter phone number", "tel")}
                {input("users", "Expected Users", Users, "Eg. 70", "number")}
                <label className="sp-field">
                  <span>Message</span>
                  <div className="sp-input">
                    <textarea value={form.message} onChange={set("message")} placeholder="Eg. We need advanced analytics and Ai performance report" />
                  </div>
                </label>
                {formError && <div className="sp-error">{formError}</div>}
              </>
            ))}
        </div>

        <div className="sp-foot">
          {orgInfo && (
            <p className="sp-note">
              Plan for: {orgInfo.name}
              {orgInfo.role ? ` (your role: ${orgInfo.role})` : ""}
              {orgInfo.role && !/owner/i.test(orgInfo.role) ? ". Switch to an organisation you own to change its plan." : ""}
            </p>
          )}
          {notice && <p className="sp-note">{notice}</p>}
          {step === "plans" && (
            <button type="button" className="sp-btn" disabled={!card} onClick={continueFromPlans}>Continue</button>
          )}
          {step === "duration" && noAccess && (
            <p className="sp-note">Only the organization owner can change the subscription plan.</p>
          )}
          {step === "duration" && (
            <button type="button" className="sp-btn" disabled={!priceId || paying || !organizationId || noAccess} onClick={pay}>
              {paying ? "Opening Paystack…" : "Continue"}
            </button>
          )}
          {step === "custom" && !noAccess && !openRequest && (
            <button type="button" className="sp-btn" disabled={!filled || submitting} onClick={submit}>
              {submitting ? "Sending…" : "Submit"}
            </button>
          )}
        </div>
      </div>
    </AppShell>
  );
}
