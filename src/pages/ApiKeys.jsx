import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppShell from "../components/AppShell";
import { createApiKey, deleteApiKey, getApiKeyAuditLogs, getApiKeys } from "../lib/api";
import { getAuthToken } from "../lib/session";
import { usePlan } from "../lib/plan";

const toList = (d) => (Array.isArray(d) ? d : d?.data || d?.keys || d?.logs || []);
const when = (v) => (v ? new Date(v).toLocaleString() : "");
const row = { display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #eef0f1", fontSize: 13 };
const field = { width: "100%", padding: 12, marginBottom: 10, border: "1px solid #dbe4ee", borderRadius: 12, boxSizing: "border-box" };
const button = { padding: "10px 16px", border: "none", borderRadius: 10, background: "#0C93CF", color: "#fff", cursor: "pointer" };

export default function ApiKeys() {
  const navigate = useNavigate();
  const { loading, apiAccess, organizationId } = usePlan();
  const [keys, setKeys] = useState([]);
  const [logs, setLogs] = useState([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const args = { organizationId, token: getAuthToken() };
    try {
      const [k, l] = await Promise.all([getApiKeys(args), getApiKeyAuditLogs(args)]);
      setKeys(toList(k.data));
      setLogs(toList(l.data));
    } catch (err) {
      setError(err.message);
    }
  }, [organizationId]);

  useEffect(() => {
    if (apiAccess) refresh();
  }, [apiAccess, refresh]);

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      const list = scopes.split(",").map((s) => s.trim()).filter(Boolean);
      const res = await createApiKey({ organizationId, name: name.trim(), scopes: list, token: getAuthToken() });
      setSecret(res.data?.key || res.data?.apiKey || res.data?.secret || "");
      setName("");
      setScopes("");
    });

  const revoke = (id) => {
    if (window.confirm("Delete this API key? Apps using it will stop working."))
      run(() => deleteApiKey({ id, organizationId, token: getAuthToken() }));
  };

  return (
    <AppShell>
      <div style={{ maxWidth: 560, padding: "32px 20px 60px" }}>
        <button type="button" style={button} onClick={() => navigate("/subscription")}>Back</button>
        <h1 style={{ fontSize: 24, fontWeight: 500 }}>API keys</h1>
        {loading ? (
          <p>Loading…</p>
        ) : !apiAccess ? (
          <p>API access is available on the Custom plan.</p>
        ) : (
          <>
            <p style={{ fontSize: 13, color: "#6b7680" }}>Keys are read-only and belong to your organization. Send them as X-API-Key.</p>
            <input style={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Key name" />
            <input style={field} value={scopes} onChange={(e) => setScopes(e.target.value)} placeholder="Scopes, comma separated" />
            <button type="button" style={button} disabled={busy || !name.trim()} onClick={create}>Create key</button>
            {secret && (
              <p style={{ wordBreak: "break-all" }}>Copy this key now: <code>{secret}</code></p>
            )}
            {error && <p style={{ color: "#d64545" }}>{error}</p>}
            {keys.map((k) => (
              <div style={row} key={k.id}>
                <span>{k.name || k.prefix || k.id}</span>
                <button type="button" style={{ ...button, background: "#e05555" }} disabled={busy} onClick={() => revoke(k.id)}>Delete</button>
              </div>
            ))}
            <h2 style={{ fontSize: 15, marginTop: 28 }}>Audit log</h2>
            {logs.map((l, i) => (
              <div style={row} key={l.id || i}>
                <span>{l.action || l.path || l.event || "Request"}</span>
                <span style={{ color: "#6b7680" }}>{when(l.createdAt || l.timestamp)}</span>
              </div>
            ))}
            {!logs.length && <p style={{ fontSize: 13 }}>No activity yet.</p>}
          </>
        )}
      </div>
    </AppShell>
  );
}
