import React, { useState } from "react";
import { updateCurrentUser } from "../lib/api";
import { getAuthToken, getSession, saveSession } from "../lib/session";

// Shown right after sign-in when the login response has requiresProfileCompletion: true.
export default function CompleteProfile({ onDone }) {
  const user = getSession()?.user || {};
  const [firstName, setFirstName] = useState(user.firstName || "");
  const [lastName, setLastName] = useState(user.lastName || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!firstName.trim()) return setError("First name is required.");
    setSaving(true);
    setError("");
    try {
      const res = await updateCurrentUser({ firstName: firstName.trim(), lastName: lastName.trim(), token: getAuthToken() });
      const session = getSession();
      if (session) {
        const { requiresProfileCompletion, ...rest } = session;
        saveSession({ ...rest, requiresProfileCompletion: false, user: { ...session.user, ...(res.data || {}) } });
      }
      window.dispatchEvent(new Event("checkin:user-updated"));
      onDone?.();
    } catch (err) {
      setError(err.message || "Couldn't save your profile. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className="ci-cp-page">
      <style>{`
        .ci-cp-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #fff; }
        .ci-cp-card { width: 420px; max-width: 100%; }
        .ci-cp-title { font-size: 24px; font-weight: 600; color: #141b1f; margin: 0 0 6px; }
        .ci-cp-sub { font-size: 13.5px; color: #6b7680; margin: 0 0 24px; }
        .ci-cp-label { display: block; font-size: 12.5px; font-weight: 600; color: #141b1f; margin-bottom: 6px; }
        .ci-cp-input { width: 100%; height: 46px; border: 1px solid #dbe4ee; border-radius: 12px; padding: 0 14px; font-size: 14px; margin-bottom: 16px; outline: none; }
        .ci-cp-input:focus { border-color: #0C93CF; }
        .ci-cp-btn { width: 100%; height: 48px; border: none; border-radius: 12px; background: #0C93CF; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; }
        .ci-cp-btn:disabled { opacity: 0.6; cursor: default; }
        .ci-cp-error { color: #d64545; font-size: 12.5px; margin-bottom: 12px; }
      `}</style>
      <form className="ci-cp-card" onSubmit={submit}>
        <h1 className="ci-cp-title">Complete your profile</h1>
        <p className="ci-cp-sub">Tell us your name to finish setting up your account.</p>
        <label className="ci-cp-label" htmlFor="cp-first">First name</label>
        <input id="cp-first" className="ci-cp-input" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoFocus />
        <label className="ci-cp-label" htmlFor="cp-last">Last name</label>
        <input id="cp-last" className="ci-cp-input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        {error && <div className="ci-cp-error">{error}</div>}
        <button className="ci-cp-btn" type="submit" disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
      </form>
    </div>
  );
}
