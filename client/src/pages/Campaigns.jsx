import React, { useEffect, useState } from "react";
import { Plus, Send, Trash2, BarChart3, Code, Calendar, RefreshCw, Download } from "lucide-react";
import { api } from "../api.js";
import { Modal } from "../components/Modal.jsx";

export function Campaigns({ projectId, preselectedTag = "", onToast }) {
  const [campaigns, setCampaigns] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [tags, setTags] = useState([]);
  const [segments, setSegments] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [tab, setTab] = useState("BROADCAST");

  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("BROADCAST");
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [audienceType, setAudienceType] = useState("all");
  const [audienceValue, setAudienceValue] = useState("");
  const [varMap, setVarMap] = useState({});
  const [sendMode, setSendMode] = useState("now"); // now | schedule
  const [scheduledAt, setScheduledAt] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [launching, setLaunching] = useState(false);

  const [detailCampaign, setDetailCampaign] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [retargetFilter, setRetargetFilter] = useState("delivered_not_read");
  const [retargetTemplateId, setRetargetTemplateId] = useState("");
  const [apiSnippetCampaign, setApiSnippetCampaign] = useState(null);

  const load = async () => {
    const [cRes, tRes, tagRes, segRes, keyRes] = await Promise.all([
      api(`/api/projects/${projectId}/campaigns`),
      api(`/api/projects/${projectId}/templates`),
      api(`/api/projects/${projectId}/contacts/tags/list`),
      api(`/api/projects/${projectId}/contacts/segments/list`),
      api(`/api/projects/${projectId}/api-keys`),
    ]);
    setCampaigns(cRes.campaigns);
    const approved = tRes.templates.filter((t) => t.status === "APPROVED");
    setTemplates(approved);
    if (!templateId && approved[0]) setTemplateId(approved[0].id);
    if (!retargetTemplateId && approved[0]) setRetargetTemplateId(approved[0].id);
    setTags(tagRes.tags);
    setSegments(segRes.segments);
    setApiKeys(keyRes.apiKeys);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  useEffect(() => {
    if (preselectedTag) {
      setKind("BROADCAST");
      setAudienceType("tag");
      setAudienceValue(preselectedTag);
      setName(`Broadcast to ${preselectedTag}`);
      setOpen(true);
    }
  }, [preselectedTag]);

  const selectedTpl = templates.find((t) => t.id === templateId);
  const varIndices = selectedTpl
    ? Array.from(new Set([...(selectedTpl.body || "").matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1])))
    : [];

  const handleLaunch = async () => {
    if (!name.trim() || !templateId) return;
    if (kind === "BROADCAST" && sendMode === "schedule" && !scheduledAt) {
      return onToast("Please choose a scheduled date/time.", "error");
    }
    setLaunching(true);
    try {
      const res = await api(`/api/projects/${projectId}/campaigns`, {
        method: "POST",
        body: {
          name,
          kind,
          template_id: templateId,
          audience_type: audienceType,
          audience_value: audienceValue,
          variable_mapping: varMap,
          send_now: kind === "BROADCAST" && sendMode === "now",
          scheduled_at: kind === "BROADCAST" && sendMode === "schedule" ? new Date(scheduledAt).toISOString() : null,
        },
      });
      setOpen(false);
      setName("");
      setVarMap({});
      await load();
      if (kind === "API") {
        onToast(`API Campaign "${res.campaign.name}" is ACTIVE!`);
      } else if (sendMode === "schedule") {
        onToast(`Campaign "${res.campaign.name}" scheduled!`);
      } else {
        onToast(`Campaign "${res.campaign.name}" sent to ${res.campaign.sent_count} contacts!`);
      }
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setLaunching(false);
    }
  };

  const handleSendTest = async () => {
    if (!testPhone.trim() || !templateId) return onToast("Enter a test phone number.", "error");
    try {
      await api(`/api/projects/${projectId}/campaigns/test`, {
        method: "POST",
        body: { phone: testPhone, template_id: templateId, variable_mapping: varMap },
      });
      onToast(`Test message dispatched to ${testPhone}!`);
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const openDetails = async (camp) => {
    setDetailCampaign(camp);
    const res = await api(`/api/projects/${projectId}/campaigns/${camp.id}/recipients`);
    setRecipients(res.recipients);
  };

  const handleSimulateEngagement = async (status) => {
    if (!detailCampaign) return;
    await api(`/api/projects/${projectId}/campaigns/${detailCampaign.id}/simulate-engagement`, {
      method: "POST",
      body: { status },
    });
    await load();
    const res = await api(`/api/projects/${projectId}/campaigns/${detailCampaign.id}/recipients`);
    setRecipients(res.recipients);
    onToast(`Simulated "${status}" engagement!`);
  };

  const handleRetarget = async () => {
    if (!detailCampaign) return;
    try {
      const res = await api(`/api/projects/${projectId}/campaigns/${detailCampaign.id}/retarget`, {
        method: "POST",
        body: { filter: retargetFilter, template_id: retargetTemplateId },
      });
      setDetailCampaign(null);
      await load();
      onToast(`Retargeting campaign sent to ${res.campaign.sent_count} contacts!`);
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const exportFailedCsv = () => {
    const failed = recipients.filter((r) => r.status === "failed");
    const csv = ["name,phone,error_reason", ...failed.map((r) => `${r.contact_name},${r.phone},"${r.error_reason || "Unknown"}"`)].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${detailCampaign.name}_failed.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async (id) => {
    try {
      await api(`/api/projects/${projectId}/campaigns/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const visibleCampaigns = campaigns.filter((c) => (c.kind || "BROADCAST") === tab);
  const activeKey = apiKeys.find((k) => k.active)?.key_value || "YOUR_API_KEY";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Broadcast &amp; API Campaigns</h2>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
            Schedule WhatsApp blasts, retarget audiences, or trigger real-time templates via external API.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="btn btn-secondary"
            onClick={() => {
              setKind("API");
              setOpen(true);
            }}
          >
            <Code size={14} /> New API Campaign
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              setKind("BROADCAST");
              setOpen(true);
            }}
          >
            <Plus size={14} /> Create Broadcast
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button className={`btn btn-sm ${tab === "BROADCAST" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("BROADCAST")}>
          Broadcast Campaigns ({campaigns.filter((c) => (c.kind || "BROADCAST") === "BROADCAST").length})
        </button>
        <button className={`btn btn-sm ${tab === "API" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("API")}>
          API Trigger Campaigns ({campaigns.filter((c) => c.kind === "API").length})
        </button>
      </div>

      <div className="card table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Template</th>
              <th>{tab === "API" ? "Trigger Type" : "Audience"}</th>
              <th>Status</th>
              <th>Sent / Deliv / Read / Click</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleCampaigns.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.name}</strong>
                  {c.scheduled_at && c.status === "SCHEDULED" && (
                    <div style={{ fontSize: 11, color: "var(--warning)" }}>
                      Scheduled: {new Date(c.scheduled_at).toLocaleString()}
                    </div>
                  )}
                </td>
                <td><span className="badge badge-slate">{c.template_name}</span></td>
                <td style={{ fontSize: 13 }}>
                  {tab === "API"
                    ? "POST /api/v1/campaign/send"
                    : c.audience_type === "all"
                      ? "All Opted-In"
                      : `${c.audience_type}: ${c.audience_value}`}
                </td>
                <td>
                  <span className={`badge ${c.status === "SENT" || c.status === "ACTIVE" ? "badge-green" : "badge-amber"}`}>
                    {c.status}
                  </span>
                </td>
                <td style={{ fontSize: 12.5 }}>
                  {c.sent_count} / {c.delivered_count} / {c.read_count || 0} / {c.clicked_count || 0}
                </td>
                <td>
                  <div style={{ display: "flex", gap: 6 }}>
                    {tab === "API" ? (
                      <button className="btn btn-secondary btn-sm" onClick={() => setApiSnippetCampaign(c)}>
                        <Code size={13} /> API Payload
                      </button>
                    ) : (
                      <button className="btn btn-secondary btn-sm" onClick={() => openDetails(c)}>
                        <BarChart3 size={13} /> Analytics / Retarget
                      </button>
                    )}
                    <button className="btn btn-danger btn-sm" onClick={() => handleDelete(c.id)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create Broadcast / API Campaign Modal */}
      <Modal
        open={open}
        title={kind === "API" ? "Launch API Campaign" : "Create Broadcast Campaign"}
        maxWidth={620}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleLaunch} disabled={launching}>
              <Send size={14} />{" "}
              {launching ? "Processing..." : kind === "API" ? "Activate API Campaign" : sendMode === "schedule" ? "Schedule Campaign" : "Send Broadcast Now"}
            </button>
          </>
        }
      >
        <div>
          <label className="field-label">Campaign Name *</label>
          <input className="input" placeholder={kind === "API" ? "e.g. Order_Confirmation_API" : "e.g. Festive Flash Sale"} value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        {kind === "BROADCAST" && (
          <>
            <div>
              <label className="field-label">Audience Type</label>
              <select
                className="select"
                value={audienceType}
                onChange={(e) => {
                  setAudienceType(e.target.value);
                  setAudienceValue("");
                }}
              >
                <option value="all">All Opted-In Contacts</option>
                <option value="tag">Filter by Tag</option>
                <option value="segment">Filter by Segment</option>
              </select>
            </div>

            {audienceType === "tag" && (
              <div>
                <label className="field-label">Select Tag</label>
                <select className="select" value={audienceValue} onChange={(e) => setAudienceValue(e.target.value)}>
                  <option value="">Choose a tag...</option>
                  {tags.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                </select>
              </div>
            )}

            {audienceType === "segment" && (
              <div>
                <label className="field-label">Select Segment</label>
                <select className="select" value={audienceValue} onChange={(e) => setAudienceValue(e.target.value)}>
                  <option value="">Choose a segment...</option>
                  {segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.count})</option>)}
                </select>
              </div>
            )}
          </>
        )}

        <div>
          <label className="field-label">Approved Template *</label>
          <select className="select" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.category})</option>
            ))}
          </select>
        </div>

        {selectedTpl && (
          <div className="wa-phone-preview">
            <div className="wa-preview-card">{selectedTpl.body}</div>
          </div>
        )}

        {kind === "BROADCAST" && varIndices.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className="field-label">Variable Mapping &amp; Fallback Values</label>
            {varIndices.map((idx) => {
              const cur = typeof varMap[idx] === "object" ? varMap[idx] : { field: varMap[idx] || "", fallback: "" };
              return (
                <div key={idx} style={{ display: "grid", gridTemplateColumns: "60px 1fr 1fr", gap: 8, alignItems: "center" }}>
                  <span className="badge badge-blue">{`{{${idx}}}`}</span>
                  <input
                    className="input"
                    placeholder="Field (name, attr.city)"
                    value={cur.field}
                    onChange={(e) => setVarMap({ ...varMap, [idx]: { ...cur, field: e.target.value } })}
                  />
                  <input
                    className="input"
                    placeholder="Fallback (e.g. Customer)"
                    value={cur.fallback}
                    onChange={(e) => setVarMap({ ...varMap, [idx]: { ...cur, fallback: e.target.value } })}
                  />
                </div>
              );
            })}
          </div>
        )}

        {kind === "BROADCAST" && (
          <>
            <div style={{ background: "#f8fafc", border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
              <label className="field-label">Test Before Sending</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="input" placeholder="Your WhatsApp phone (e.g. 919876543210)" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSendTest}>Send Test</button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="field-label">Delivery Schedule</label>
              <div style={{ display: "flex", gap: 12 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                  <input type="radio" checked={sendMode === "now"} onChange={() => setSendMode("now")} /> Send Immediately
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                  <input type="radio" checked={sendMode === "schedule"} onChange={() => setSendMode("schedule")} />
                  <Calendar size={13} /> Schedule for Later
                </label>
              </div>
              {sendMode === "schedule" && (
                <input type="datetime-local" className="input" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
              )}
            </div>
          </>
        )}
      </Modal>

      {/* Campaign Analytics & Retargeting Modal */}
      <Modal
        open={Boolean(detailCampaign)}
        title={`Campaign Analytics: ${detailCampaign?.name || ""}`}
        maxWidth={720}
        onClose={() => setDetailCampaign(null)}
      >
        {detailCampaign && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, textAlign: "center" }}>
              {[
                { label: "Sent", val: detailCampaign.sent_count },
                { label: "Delivered", val: detailCampaign.delivered_count },
                { label: "Read", val: detailCampaign.read_count || 0 },
                { label: "Clicked", val: detailCampaign.clicked_count || 0 },
                { label: "Failed", val: detailCampaign.failed_count },
              ].map((s) => (
                <div key={s.label} style={{ background: "#f8fafc", padding: 10, borderRadius: 8, border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{s.label}</div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>{s.val}</div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Sandbox Test:</span>
              <button className="btn btn-secondary btn-sm" onClick={() => handleSimulateEngagement("read")}>Simulate Read Receipts</button>
              <button className="btn btn-secondary btn-sm" onClick={() => handleSimulateEngagement("clicked")}>Simulate Link Clicks</button>
              <button className="btn btn-secondary btn-sm" onClick={exportFailedCsv}>
                <Download size={12} /> Export Failed CSV
              </button>
            </div>

            <div style={{ background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 8, padding: 12 }}>
              <strong style={{ fontSize: 13 }}>One-Click Retargeting Campaign</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, marginTop: 8 }}>
                <select className="select" value={retargetFilter} onChange={(e) => setRetargetFilter(e.target.value)}>
                  <option value="delivered_not_read">Delivered but Not Read</option>
                  <option value="read_not_clicked">Read but Not Clicked</option>
                  <option value="clicked">Users Who Clicked</option>
                  <option value="failed">Failed Recipients</option>
                </select>
                <select className="select" value={retargetTemplateId} onChange={(e) => setRetargetTemplateId(e.target.value)}>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button className="btn btn-primary btn-sm" onClick={handleRetarget}>
                  <RefreshCw size={13} /> Retarget
                </button>
              </div>
            </div>

            <div className="table-wrap" style={{ maxHeight: 220, overflowY: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Contact</th>
                    <th>Phone</th>
                    <th>Status</th>
                    <th>Error / Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {recipients.map((r) => (
                    <tr key={r.id}>
                      <td>{r.contact_name}</td>
                      <td>+{r.phone}</td>
                      <td><span className="badge badge-blue">{r.status}</span></td>
                      <td style={{ fontSize: 12, color: "var(--danger)" }}>{r.error_reason || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>

      {/* API Campaign Endpoint Snippet Modal */}
      <Modal
        open={Boolean(apiSnippetCampaign)}
        title={`API Trigger Payload: ${apiSnippetCampaign?.name || ""}`}
        maxWidth={640}
        onClose={() => setApiSnippetCampaign(null)}
      >
        {apiSnippetCampaign && (
          <>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
              Send a <code>POST</code> request from your CRM, backend, or Pabbly/Zapier webhook to trigger this template:
            </p>
            <pre
              style={{
                background: "#0f172a",
                color: "#e2e8f0",
                padding: 14,
                borderRadius: 8,
                fontSize: 12,
                overflowX: "auto",
                margin: 0,
              }}
            >
{`POST ${window.location.origin}/api/v1/campaign/send
Content-Type: application/json

${JSON.stringify(
  {
    apiKey: activeKey,
    campaignName: apiSnippetCampaign.name,
    destination: "919876543210",
    userName: "Neha Kapoor",
    source: "shopify_webhook",
    templateParams: ["Neha", "ORD-8421", "Friday"],
    tags: ["API Triggered"],
    attributes: { order_id: "ORD-8421" },
  },
  null,
  2
)}`}
            </pre>
          </>
        )}
      </Modal>
    </div>
  );
}
