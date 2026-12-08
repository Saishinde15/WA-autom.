import React, { useEffect, useState } from "react";
import { Plus, RefreshCw, Trash2, BookOpen } from "lucide-react";
import { api } from "../api.js";
import { Modal } from "../components/Modal.jsx";

export function Templates({ projectId, onToast }) {
  const [templates, setTemplates] = useState([]);
  const [library, setLibrary] = useState([]);
  const [open, setOpen] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState({
    name: "",
    category: "MARKETING",
    language: "en_US",
    header_type: "TEXT",
    header_text: "",
    header_media_url: "",
    body: "Hi {{1}}, your order {{2}} is confirmed!",
    footer: "Reply STOP to opt out",
    buttons: [{ type: "QUICK_REPLY", text: "View Order", url: "", phone_number: "", trackClicks: true }],
    sample_values: { "1": "Neha", "2": "ORD-8421" },
  });

  const load = async () => {
    const [tRes, lRes] = await Promise.all([
      api(`/api/projects/${projectId}/templates`),
      api(`/api/projects/${projectId}/templates/library`),
    ]);
    setTemplates(tRes.templates);
    setLibrary(lRes.library);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  const handleCreate = async () => {
    try {
      const cleanBtns = (form.buttons || []).filter((b) => b.text?.trim());
      const res = await api(`/api/projects/${projectId}/templates`, {
        method: "POST",
        body: {
          name: form.name,
          category: form.category,
          language: form.language,
          header_type: form.header_type,
          header_text: form.header_text,
          header_media_url: form.header_media_url,
          body: form.body,
          footer: form.footer,
          buttons: cleanBtns,
          sample_values: form.sample_values,
        },
      });
      setOpen(false);
      setForm({ ...form, name: "" });
      await load();
      onToast(
        res.metaError
          ? `Saved locally as PENDING (Meta error: ${res.metaError})`
          : `Template "${res.template.name}" created (${res.template.status})!`
      );
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const useLibraryItem = (item) => {
    setForm({
      name: item.name,
      category: item.category,
      language: item.language,
      header_type: item.header_type,
      header_text: item.header_text || "",
      header_media_url: item.header_media_url || "",
      body: item.body,
      footer: item.footer || "",
      buttons: item.buttons || [],
      sample_values: item.sample_values || {},
    });
    setLibOpen(false);
    setOpen(true);
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api(`/api/projects/${projectId}/templates/sync`, { method: "POST" });
      await load();
      onToast(res.message || `Synced ${res.synced} templates from Meta.`);
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await api(`/api/projects/${projectId}/templates/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const renderPreviewText = (body, samples) => {
    let txt = body || "";
    for (const [k, v] of Object.entries(samples || {})) {
      if (v) txt = txt.replaceAll(`{{${k}}}`, v);
    }
    return txt;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>WhatsApp Message Templates</h2>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
            Create rich media/CTA templates, preview sample parameters, or import from the starter library.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-secondary" onClick={() => setLibOpen(true)}>
            <BookOpen size={14} /> Template Library
          </button>
          <button className="btn btn-secondary" onClick={handleSync} disabled={syncing}>
            <RefreshCw size={14} /> {syncing ? "Syncing..." : "Sync with Meta"}
          </button>
          <button className="btn btn-primary" onClick={() => setOpen(true)}>
            <Plus size={14} /> New Template
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 14 }}>
        {templates.map((t) => (
          <div key={t.id} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14.5 }}>{t.name}</div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  {t.category} · {t.language} · Header: {t.header_type}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span className={`badge ${t.status === "APPROVED" ? "badge-green" : "badge-amber"}`}>
                  {t.status}
                </span>
                <button className="btn btn-danger btn-sm" onClick={() => handleDelete(t.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            <div className="wa-phone-preview">
              <div className="wa-preview-card">
                {t.header_type === "TEXT" && t.header_text && (
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>{t.header_text}</div>
                )}
                {["IMAGE", "VIDEO", "DOCUMENT", "LOCATION"].includes(t.header_type) && (
                  <div style={{ background: "#f1f5f9", padding: "6px 10px", borderRadius: 6, fontSize: 11.5, marginBottom: 6, color: "#475569" }}>
                    [{t.header_type} HEADER] {t.header_media_url || ""}
                  </div>
                )}
                <div>{t.body}</div>
                {t.footer && (
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 6 }}>{t.footer}</div>
                )}
                {t.buttons?.length > 0 && (
                  <div style={{ borderTop: "1px solid #f1f5f9", marginTop: 8, paddingTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {t.buttons.map((b, i) => (
                      <span key={i} className="badge badge-blue">
                        {b.type === "URL" ? "🔗 " : b.type === "PHONE_NUMBER" ? "📞 " : ""}
                        {b.text}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Starter Template Library Modal */}
      <Modal open={libOpen} title="Starter Template Library" maxWidth={740} onClose={() => setLibOpen(false)}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {library.map((item) => (
            <div key={item.name} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong>{item.name}</strong>
                <span className="badge badge-slate">{item.category}</span>
              </div>
              <div style={{ fontSize: 12.5, color: "#334155" }}>{item.body}</div>
              <button className="btn btn-primary btn-sm" onClick={() => useLibraryItem(item)}>
                Use Template
              </button>
            </div>
          ))}
        </div>
      </Modal>

      {/* Create Template Modal */}
      <Modal
        open={open}
        title="Create WhatsApp Template"
        maxWidth={740}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreate}>Create Template</button>
          </>
        }
      >
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label className="field-label">Template Name (lowercase_underscore) *</label>
              <input className="input" placeholder="order_confirmation" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label className="field-label">Category</label>
                <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="MARKETING">MARKETING</option>
                  <option value="UTILITY">UTILITY</option>
                  <option value="AUTHENTICATION">AUTHENTICATION</option>
                </select>
              </div>
              <div>
                <label className="field-label">Header Type</label>
                <select className="select" value={form.header_type} onChange={(e) => setForm({ ...form, header_type: e.target.value })}>
                  <option value="NONE">NONE</option>
                  <option value="TEXT">TEXT</option>
                  <option value="IMAGE">IMAGE</option>
                  <option value="VIDEO">VIDEO</option>
                  <option value="DOCUMENT">DOCUMENT</option>
                  <option value="LOCATION">LOCATION</option>
                </select>
              </div>
            </div>
            {form.header_type === "TEXT" && (
              <div>
                <label className="field-label">Header Text</label>
                <input className="input" value={form.header_text} onChange={(e) => setForm({ ...form, header_text: e.target.value })} />
              </div>
            )}
            {["IMAGE", "VIDEO", "DOCUMENT"].includes(form.header_type) && (
              <div>
                <label className="field-label">Sample Media URL</label>
                <input className="input" placeholder="https://..." value={form.header_media_url} onChange={(e) => setForm({ ...form, header_media_url: e.target.value })} />
              </div>
            )}
            <div>
              <label className="field-label">Body (supports *bold*, _italic_, {"{{1}}"}, {"{{2}}"}) *</label>
              <textarea className="textarea" rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Footer</label>
              <input className="input" value={form.footer} onChange={(e) => setForm({ ...form, footer: e.target.value })} />
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                <label className="field-label" style={{ margin: 0 }}>Interactive Buttons</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setForm({ ...form, buttons: [...form.buttons, { type: "URL", text: "Visit Site", url: "https://example.com", trackClicks: true }] })}
                >
                  + Add Button
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {form.buttons.map((b, idx) => (
                  <div key={idx} style={{ display: "grid", gridTemplateColumns: "110px 1fr 1fr", gap: 6 }}>
                    <select
                      className="select"
                      value={b.type}
                      onChange={(e) => {
                        const next = [...form.buttons];
                        next[idx] = { ...b, type: e.target.value };
                        setForm({ ...form, buttons: next });
                      }}
                    >
                      <option value="QUICK_REPLY">Quick Reply</option>
                      <option value="URL">Visit URL</option>
                      <option value="PHONE_NUMBER">Call Now</option>
                    </select>
                    <input
                      className="input"
                      placeholder="Label"
                      value={b.text}
                      onChange={(e) => {
                        const next = [...form.buttons];
                        next[idx] = { ...b, text: e.target.value };
                        setForm({ ...form, buttons: next });
                      }}
                    />
                    {b.type === "URL" ? (
                      <input
                        className="input"
                        placeholder="https://..."
                        value={b.url || ""}
                        onChange={(e) => {
                          const next = [...form.buttons];
                          next[idx] = { ...b, url: e.target.value };
                          setForm({ ...form, buttons: next });
                        }}
                      />
                    ) : b.type === "PHONE_NUMBER" ? (
                      <input
                        className="input"
                        placeholder="+919876543210"
                        value={b.phone_number || ""}
                        onChange={(e) => {
                          const next = [...form.buttons];
                          next[idx] = { ...b, phone_number: e.target.value };
                          setForm({ ...form, buttons: next });
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setForm({ ...form, buttons: form.buttons.filter((_, i) => i !== idx) })}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="field-label">Live WhatsApp Sample Preview</label>
            <div className="wa-phone-preview" style={{ marginBottom: 12 }}>
              <div className="wa-preview-card">
                {form.header_type === "TEXT" && form.header_text && <div style={{ fontWeight: 700, marginBottom: 4 }}>{form.header_text}</div>}
                {["IMAGE", "VIDEO", "DOCUMENT", "LOCATION"].includes(form.header_type) && (
                  <div style={{ background: "#f1f5f9", padding: 8, borderRadius: 6, fontSize: 12, marginBottom: 6 }}>
                    [{form.header_type} HEADER]
                  </div>
                )}
                <div>{renderPreviewText(form.body, form.sample_values)}</div>
                {form.footer && <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 8 }}>{form.footer}</div>}
                {form.buttons.filter((b) => b.text).map((b, i) => (
                  <div key={i} style={{ borderTop: "1px solid #f1f5f9", marginTop: 8, paddingTop: 7, textAlign: "center", color: "#0284c7", fontWeight: 600, fontSize: 13 }}>
                    {b.text}
                  </div>
                ))}
              </div>
            </div>

            <label className="field-label">Sample Parameter Values</label>
            {Array.from(new Set([...(form.body || "").matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]))).map((idx) => (
              <div key={idx} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
                <span className="badge badge-blue">{`{{${idx}}}`}</span>
                <input
                  className="input"
                  placeholder={`Sample for {{${idx}}}`}
                  value={form.sample_values[idx] || ""}
                  onChange={(e) => setForm({ ...form, sample_values: { ...form.sample_values, [idx]: e.target.value } })}
                />
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
