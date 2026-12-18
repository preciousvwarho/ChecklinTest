import React, { useEffect, useState } from "react";
import { getOrganizationTeam } from "../lib/api";
import { getAuthToken, getSession } from "../lib/session";
import { personName } from "../lib/people";

/**
 * Checklist of the organisation's members (GET /v1/organization/team).
 * `selected` holds account user ids (row.userId). People in `excludeUserIds`
 * (already on the project) and the signed-in user are left out.
 */
export default function OrgMemberPicker({ organizationId, selected, onChange, excludeUserIds = [], refreshKey = 0 }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    getOrganizationTeam({ organizationId, limit: 100, token: getAuthToken() })
      .then((res) => !cancelled && setRows(Array.isArray(res.data) ? res.data : []))
      .catch((err) => !cancelled && setError(err.message || "Couldn't load organisation members."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [organizationId, refreshKey]);

  const me = getSession()?.user || {};
  const skip = new Set(excludeUserIds.filter(Boolean));
  const people = rows.filter(
    (r) => r.userId !== me.id && r.user?.email !== me.email && !skip.has(r.id) && !skip.has(r.userId)
  );

  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  if (loading) return <div style={S.note}>Loading organisation members…</div>;
  if (error) return <div style={{ ...S.note, color: "#d64545" }}>{error}</div>;
  if (!people.length) return <div style={S.note}>No other organisation members to add yet.</div>;

  return (
    <div style={S.list}>
      {people.map((r) => (
        <label key={r.id} style={S.row}>
          <input type="checkbox" checked={selected.includes(r.userId)} onChange={() => toggle(r.userId)} />
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={S.name}>{personName(r, "Unnamed")}</span>
            {r.user?.email && personName(r) !== r.user.email && <span style={S.email}>{r.user.email}</span>}
          </span>
          {r.orgRole?.name && <span style={S.role}>{r.orgRole.name}</span>}
        </label>
      ))}
    </div>
  );
}

const S = {
  list: { maxHeight: 170, overflowY: "auto", border: "1px solid #dfe3e6", borderRadius: 12, padding: 6 },
  row: { display: "flex", alignItems: "center", gap: 10, padding: "8px 8px", borderRadius: 8, cursor: "pointer", fontSize: 13 },
  name: { display: "block", fontWeight: 600, color: "#141b1f", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  email: { display: "block", fontSize: 11.5, color: "#8a97a0", overflow: "hidden", textOverflow: "ellipsis" },
  role: { fontSize: 11, color: "#0C93CF", background: "#E7F4FA", borderRadius: 999, padding: "2px 8px", flexShrink: 0 },
  note: { fontSize: 12.5, color: "#6b7680", padding: "8px 2px" },
};
