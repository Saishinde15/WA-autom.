import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, ShoppingBag, MessageCircle, QrCode, Play } from "lucide-react";
import { api } from "../api.js";

export function Tools({ projectId, project, onToast }) {
  const cleanDigits = String(project?.display_phone || "919876543210").replace(/[^\d]/g, "");
  const [linkPhone, setLinkPhone] = useState(cleanDigits);
  const [linkMessage, setLinkMessage] = useState("Hi! I'd like to know more about your plans.");
  const [qrDataUrl, setQrDataUrl] = useState("");

  const [widgetColor, setWidgetColor] = useState("#059669");
  const [widgetLabel, setWidgetLabel] = useState("Chat on WhatsApp");
  const [widgetPosition, setWidgetPosition] = useState("right");

  const [ecomRules, setEcomRules] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [simEvent, setSimEvent] = useState("abandoned_cart");
  const [simPhone, setSimPhone] = useState("919822233344");
  const [simName, setSimName] = useState("Vikram Singh");
  const [simItem, setSimItem] = useState("Wireless Headphones");
  const [simOrderId, setSimOrderId] = useState("ORD-9955");

  const waLink = `https://wa.me/${linkPhone}?text=${encodeURIComponent(linkMessage)}`;

  useEffect(() => {
    setLinkPhone(String(project?.display_phone || "919876543210").replace(/[^\d]/g, ""));
  }, [project?.display_phone]);

  useEffect(() => {
    QRCode.toDataURL(waLink, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [waLink]);

  const load = async () => {
    const [rRes, tRes] = await Promise.all([
      api(`/api/projects/${projectId}/ecommerce/rules`),
      api(`/api/projects/${projectId}/templates`),
    ]);
    setEcomRules(rRes.rules);
    setTemplates(tRes.templates);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  const toggleRule = async (rule) => {
    await api(`/api/projects/${projectId}/ecommerce/rules/${rule.id}`, {
      method: "PUT",
      body: { enabled: !rule.enabled },
    });
    await load();
  };

  const updateRuleTemplate = async (rule, templateId) => {
    await api(`/api/projects/${projectId}/ecommerce/rules/${rule.id}`, {
      method: "PUT",
      body: { template_id: templateId },
    });
    await load();
    onToast("E-commerce automation template updated.");
  };

  const handleSimulateEcom = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/projects/${projectId}/ecommerce/webhook`, {
        method: "POST",
        body: {
          event_type: simEvent,
          phone: simPhone,
          name: simName,
          attributes: { item: simItem, order_id: simOrderId, eta: "Tomorrow 6 PM" },
        },
      });
      await load();
      onToast(`E-commerce "${simEvent}" automation sent to ${simPhone}!`);
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const widgetSnippet = `<!-- WA Automation Floating WhatsApp Button -->
<a href="${waLink}" target="_blank" rel="noopener"
   style="position:fixed;bottom:22px;${widgetPosition}:22px;z-index:9999;background:${widgetColor};color:#fff;padding:12px 18px;border-radius:999px;font-family:sans-serif;font-weight:600;font-size:14px;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,0.18);">
  💬 ${widgetLabel}
</a>`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Growth Tools &amp; E-Commerce Automations</h2>
        <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
          Generate WhatsApp links, scannable QR codes, website chat widgets, and automated Shopify/WooCommerce triggers.
        </div>
      </div>

      <div className="two-col">
        {/* WhatsApp Link & QR Generator */}
        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <QrCode size={17} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>WhatsApp Link &amp; QR Code Generator</h3>
          </div>
          <div>
            <label className="field-label">WhatsApp Number (digits only)</label>
            <input className="input" value={linkPhone} onChange={(e) => setLinkPhone(e.target.value.replace(/[^\d]/g, ""))} />
          </div>
          <div>
            <label className="field-label">Pre-filled Trigger Message (maps to Flow keywords)</label>
            <input className="input" value={linkMessage} onChange={(e) => setLinkMessage(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 14, alignItems: "center", background: "#f8fafc", padding: 12, borderRadius: 8, border: "1px solid var(--border)" }}>
            {qrDataUrl && <img src={qrDataUrl} alt="WhatsApp QR Code" style={{ width: 110, height: 110, borderRadius: 6, background: "#fff", padding: 4 }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Shareable Link</div>
              <div style={{ fontSize: 12, wordBreak: "break-all", color: "#0369a1", marginBottom: 8 }}>{waLink}</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(waLink);
                    onToast("WhatsApp link copied!");
                  }}
                >
                  <Copy size={12} /> Copy Link
                </button>
                {qrDataUrl && (
                  <a className="btn btn-secondary btn-sm" href={qrDataUrl} download="whatsapp-qr.png">
                    Download QR
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Website WhatsApp Button Generator */}
        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <MessageCircle size={17} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Website WhatsApp Widget Generator</h3>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 110px 110px", gap: 8 }}>
            <div>
              <label className="field-label">Button Label</label>
              <input className="input" value={widgetLabel} onChange={(e) => setWidgetLabel(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Color</label>
              <input type="color" className="input" style={{ padding: 3, height: 36 }} value={widgetColor} onChange={(e) => setWidgetColor(e.target.value)} />
            </div>
            <div>
              <label className="field-label">Position</label>
              <select className="select" value={widgetPosition} onChange={(e) => setWidgetPosition(e.target.value)}>
                <option value="right">Bottom Right</option>
                <option value="left">Bottom Left</option>
              </select>
            </div>
          </div>
          <div style={{ background: "#f8fafc", padding: 14, borderRadius: 8, border: "1px solid var(--border)", display: "flex", justifyContent: widgetPosition === "right" ? "flex-end" : "flex-start" }}>
            <span
              style={{
                background: widgetColor,
                color: "#fff",
                padding: "9px 15px",
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              💬 {widgetLabel}
            </span>
          </div>
          <pre style={{ background: "#0f172a", color: "#e2e8f0", padding: 10, borderRadius: 8, fontSize: 11, overflowX: "auto", margin: 0 }}>
            {widgetSnippet}
          </pre>
          <button
            className="btn btn-secondary btn-sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => {
              navigator.clipboard?.writeText(widgetSnippet);
              onToast("Widget embed HTML copied!");
            }}
          >
            <Copy size={12} /> Copy Website Code
          </button>
        </div>
      </div>

      {/* E-Commerce Store Automations */}
      <div className="two-col">
        <div className="card card-pad">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <ShoppingBag size={17} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Shopify / WooCommerce Event Automations</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Store Event</th>
                  <th>Template</th>
                  <th>Apply Tag</th>
                  <th>Runs</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {ecomRules.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.event_type}</strong></td>
                    <td>
                      <select
                        className="select"
                        style={{ padding: "4px 8px", fontSize: 12 }}
                        value={r.template_id}
                        onChange={(e) => updateRuleTemplate(r, e.target.value)}
                      >
                        {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </td>
                    <td><span className="badge badge-blue">{r.tag_to_apply || "—"}</span></td>
                    <td>{r.trigger_count}</td>
                    <td>
                      <button
                        className={`btn btn-sm ${r.enabled ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => toggleRule(r)}
                      >
                        {r.enabled ? "Enabled" : "Paused"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card card-pad">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Play size={16} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Simulate Store Webhook Event</h3>
          </div>
          <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "var(--text-muted)" }}>
            Webhook URL: <code>{window.location.origin}/api/projects/{projectId}/ecommerce/webhook</code>
          </p>
          <form onSubmit={handleSimulateEcom} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label className="field-label">Event Type</label>
                <select className="select" value={simEvent} onChange={(e) => setSimEvent(e.target.value)}>
                  {ecomRules.map((r) => <option key={r.id} value={r.event_type}>{r.event_type}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label">Customer Phone</label>
                <input className="input" value={simPhone} onChange={(e) => setSimPhone(e.target.value)} />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <div>
                <label className="field-label">Name</label>
                <input className="input" value={simName} onChange={(e) => setSimName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Item</label>
                <input className="input" value={simItem} onChange={(e) => setSimItem(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Order ID</label>
                <input className="input" value={simOrderId} onChange={(e) => setSimOrderId(e.target.value)} />
              </div>
            </div>
            <button className="btn btn-primary" type="submit">Trigger E-Commerce Message</button>
          </form>
        </div>
      </div>
    </div>
  );
}
