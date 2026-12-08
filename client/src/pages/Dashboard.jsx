import React, { useEffect, useState } from "react";
import {
  Users,
  MessageSquare,
  Send,
  ShieldCheck,
  Activity,
  Play,
  UserCheck,
} from "lucide-react";
import { api } from "../api.js";

export function Dashboard({ projectId, project, onNavigate, onToast }) {
  const [analytics, setAnalytics] = useState(null);
  const [agentStats, setAgentStats] = useState([]);
  const [simPhone, setSimPhone] = useState("919899001122");
  const [simName, setSimName] = useState("Riya Malhotra");
  const [simText, setSimText] = useState("hi");
  const [sending, setSending] = useState(false);

  const load = async () => {
    const [aRes, agRes] = await Promise.all([
      api(`/api/projects/${projectId}/analytics`),
      api(`/api/projects/${projectId}/agents/analytics`),
    ]);
    setAnalytics(aRes.analytics);
    setAgentStats(agRes.agentAnalytics);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  const handleSimulate = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await api(`/api/projects/${projectId}/simulate-inbound`, {
        method: "POST",
        body: { from: simPhone, name: simName, text: simText },
      });
      const triggered = res.flowOutcome?.executed?.map((f) => f.flowName).join(", ");
      onToast(
        res.optStatusChanged
          ? `Contact ${res.optStatusChanged.replace("_", " ")}!`
          : triggered
            ? `Inbound delivered! Triggered flow: ${triggered}`
            : "Inbound message delivered to Live Chat."
      );
      await load();
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSending(false);
    }
  };

  if (!analytics) {
    return <div style={{ color: "var(--text-muted)" }}>Loading analytics...</div>;
  }

  const quotaPct = Math.min(
    100,
    Math.round(((analytics.usedQuota24h || 0) / Math.max(1, analytics.messagingTier || 1000)) * 100)
  );
  const remainingQuota = Math.max(0, (analytics.messagingTier || 1000) - (analytics.usedQuota24h || 0));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Workspace Overview</h2>
          <div style={{ color: "var(--text-muted)", fontSize: 13.5, marginTop: 3 }}>
            {project?.business_name} · {project?.display_phone} ·{" "}
            <strong style={{ color: project?.mode === "live" ? "var(--primary)" : "var(--text)" }}>
              {project?.mode === "live" ? "Meta Cloud API Live" : "Local Sandbox Mode"}
            </strong>
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn btn-secondary" onClick={() => onNavigate("campaigns")}>
            New Broadcast
          </button>
          <button className="btn btn-primary" onClick={() => onNavigate("inbox")}>
            Open Live Chat
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid">
        <div className="card card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)", fontSize: 12.5 }}>
            <span>WhatsApp API Health & Quota</span>
            <ShieldCheck size={16} color="var(--primary)" />
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: 24, fontWeight: 700 }}>{remainingQuota.toLocaleString()}</span>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>/ {analytics.messagingTier.toLocaleString()} 24h left</span>
          </div>
          <div style={{ height: 6, background: "#e2e8f0", borderRadius: 99, marginTop: 8, overflow: "hidden" }}>
            <div style={{ width: `${Math.max(4, quotaPct)}%`, height: "100%", background: "var(--primary)" }} />
          </div>
          <div style={{ fontSize: 11.5, marginTop: 6, display: "flex", justifyContent: "space-between" }}>
            <span>Quality Rating:</span>
            <span className={`badge ${analytics.qualityRating === "HIGH" ? "badge-green" : analytics.qualityRating === "MEDIUM" ? "badge-amber" : "badge-red"}`}>
              {analytics.qualityRating}
            </span>
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)", fontSize: 12.5 }}>
            <span>Total Contacts</span>
            <Users size={16} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>{analytics.contactsTotal}</div>
          <div style={{ fontSize: 12, color: "var(--primary)", marginTop: 4 }}>
            {analytics.optedInTotal} opted-in for broadcasts
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)", fontSize: 12.5 }}>
            <span>Live Chat Queues</span>
            <MessageSquare size={16} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>
            {analytics.chats.active + analytics.chats.requesting + analytics.chats.intervened}
          </div>
          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
            {analytics.chats.active} Bot · <strong style={{ color: "#d97706" }}>{analytics.chats.requesting} Requesting</strong> · {analytics.chats.intervened} Human
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)", fontSize: 12.5 }}>
            <span>Messages Dispatched</span>
            <Send size={16} />
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>{analytics.messages.outbound}</div>
          <div style={{ fontSize: 12, color: "var(--primary)", marginTop: 4 }}>
            {analytics.messages.delivered} delivered · {analytics.messages.inbound} inbound
          </div>
        </div>
      </div>

      <div className="two-col">
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Agent Performance Analytics */}
          <div className="card card-pad">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <UserCheck size={17} color="var(--primary)" />
              <h3 style={{ margin: 0, fontSize: 15 }}>Agent Analytics</h3>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Assigned</th>
                    <th>Intervened</th>
                    <th>Msgs Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {agentStats.map((ag) => (
                    <tr key={ag.id}>
                      <td><strong>{ag.name}</strong></td>
                      <td><span className="badge badge-slate">{ag.role}</span></td>
                      <td>
                        <span className={`badge ${ag.online ? "badge-green" : "badge-slate"}`}>
                          {ag.online ? "Online" : "Offline"}
                        </span>
                      </td>
                      <td>{ag.assignedChats}</td>
                      <td>{ag.intervenedChats}</td>
                      <td>{ag.messagesSent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Webhook Activity */}
          <div className="card card-pad">
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <Activity size={17} color="var(--primary)" />
              <h3 style={{ margin: 0, fontSize: 15 }}>Recent Webhook & Sandbox Activity</h3>
            </div>
            {analytics.recentLogs.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No webhook events recorded yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Payload Summary</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.recentLogs.map((log) => (
                      <tr key={log.id}>
                        <td><span className="badge badge-blue">{log.event_type}</span></td>
                        <td style={{ fontSize: 12.5, color: "#334155", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {log.payload_json}
                        </td>
                        <td style={{ fontSize: 12, color: "var(--text-muted)" }}>
                          {new Date(log.created_at).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Inbound Message Simulator */}
        <div className="card card-pad" style={{ alignSelf: "start" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Play size={16} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Quick Inbound Message Simulator</h3>
          </div>
          <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 0 }}>
            Simulate a customer sending a WhatsApp message to test interactive Flows, Opt-Out (<code>STOP</code>), and Live Chat queues.
          </p>
          <form onSubmit={handleSimulate} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label className="field-label">Customer Phone</label>
              <input className="input" value={simPhone} onChange={(e) => setSimPhone(e.target.value)} required />
            </div>
            <div>
              <label className="field-label">Customer Name</label>
              <input className="input" value={simName} onChange={(e) => setSimName(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Message Text (try "hi", "pricing", or "STOP")</label>
              <input className="input" value={simText} onChange={(e) => setSimText(e.target.value)} required />
            </div>
            <button className="btn btn-primary" type="submit" disabled={sending}>
              {sending ? "Simulating..." : "Simulate Customer Message"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
