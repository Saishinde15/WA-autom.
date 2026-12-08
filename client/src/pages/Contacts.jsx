import React, { useEffect, useState } from "react";
import { Plus, Upload, Search, Trash2, Filter, Ban, Send } from "lucide-react";
import { api } from "../api.js";
import { Modal } from "../components/Modal.jsx";

export function Contacts({ projectId, onToast, onNavigateCampaigns }) {
  const [contacts, setContacts] = useState([]);
  const [tags, setTags] = useState([]);
  const [segments, setSegments] = useState([]);
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [segOpen, setSegOpen] = useState(false);

  const [form, setForm] = useState({ name: "", phone: "", email: "", tags: "", city: "" });
  const [csvText, setCsvText] = useState("name,phone,email,city\nAryan Joshi,919877001122,aryan@example.com,Pune\nSanya Gupta,919877003344,sanya@example.com,Jaipur");
  const [csvTag, setCsvTag] = useState("CSV Lead");
  const [segForm, setSegForm] = useState({ name: "", tag: "", opted_in: true });

  const load = async () => {
    const [cRes, tRes, sRes] = await Promise.all([
      api(`/api/projects/${projectId}/contacts`),
      api(`/api/projects/${projectId}/contacts/tags/list`),
      api(`/api/projects/${projectId}/contacts/segments/list`),
    ]);
    setContacts(cRes.contacts);
    setTags(tRes.tags);
    setSegments(sRes.segments);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  const filtered = contacts.filter((c) => {
    if (tagFilter && !c.tags.includes(tagFilter)) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/projects/${projectId}/contacts`, {
        method: "POST",
        body: {
          name: form.name,
          phone: form.phone,
          email: form.email,
          tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
          attributes: form.city ? { city: form.city } : {},
        },
      });
      setAddOpen(false);
      setForm({ name: "", phone: "", email: "", tags: "", city: "" });
      await load();
      onToast("Contact added!");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleImportCsv = async (andBroadcast = false) => {
    try {
      const res = await api(`/api/projects/${projectId}/contacts/import-csv`, {
        method: "POST",
        body: { csvText, defaultTag: csvTag },
      });
      setCsvOpen(false);
      await load();
      onToast(`Imported ${res.imported} contacts (${res.skipped} skipped).`);
      if (andBroadcast && onNavigateCampaigns) {
        onNavigateCampaigns(csvTag);
      }
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleCreateSegment = async () => {
    try {
      await api(`/api/projects/${projectId}/contacts/segments`, {
        method: "POST",
        body: {
          name: segForm.name,
          filter: { opted_in: segForm.opted_in, ...(segForm.tag ? { tag: segForm.tag } : {}) },
        },
      });
      setSegOpen(false);
      setSegForm({ name: "", tag: "", opted_in: true });
      await load();
      onToast("Segment created!");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const toggleOptIn = async (c) => {
    try {
      await api(`/api/projects/${projectId}/contacts/${c.id}`, {
        method: "PUT",
        body: { opted_in: !c.opted_in },
      });
      await load();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const toggleBlock = async (c) => {
    try {
      await api(`/api/projects/${projectId}/contacts/${c.id}`, {
        method: "PUT",
        body: { blocked: !c.blocked },
      });
      await load();
      onToast(c.blocked ? "Contact unblocked." : "Contact blocked.");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleDelete = async (id) => {
    try {
      await api(`/api/projects/${projectId}/contacts/${id}`, { method: "DELETE" });
      await load();
      onToast("Contact deleted.");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Contacts & Segments</h2>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
            {contacts.length} contacts · {segments.length} saved segments
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-secondary" onClick={() => setSegOpen(true)}>
            <Filter size={14} /> New Segment
          </button>
          <button className="btn btn-secondary" onClick={() => setCsvOpen(true)}>
            <Upload size={14} /> Import CSV
          </button>
          <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
            <Plus size={14} /> Add Contact
          </button>
        </div>
      </div>

      {segments.length > 0 && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {segments.map((s) => (
            <div key={s.id} className="card" style={{ padding: "8px 14px", fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
              <strong>{s.name}</strong>
              <span className="badge badge-green">{s.count} contacts</span>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", display: "flex", gap: 10, flexWrap: "wrap" }}>
          <div style={{ position: "relative", flex: 1, minWidth: 220 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 10, color: "var(--text-muted)" }} />
            <input
              className="input"
              style={{ paddingLeft: 30 }}
              placeholder="Search contacts by name, phone, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="select"
            style={{ width: 190 }}
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
          >
            <option value="">All Tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.name}>{t.name}</option>
            ))}
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Tags</th>
                <th>Attributes</th>
                <th>Opt-In / Block</th>
                <th>Source</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.name}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{c.email || "—"}</div>
                  </td>
                  <td>+{c.phone}</td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {c.tags.map((t) => (
                        <span key={t} className="badge badge-blue">{t}</span>
                      ))}
                    </div>
                  </td>
                  <td style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {Object.entries(c.attributes || {}).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <button
                        className={`badge ${c.opted_in ? "badge-green" : "badge-red"}`}
                        style={{ border: "none", cursor: "pointer" }}
                        onClick={() => toggleOptIn(c)}
                      >
                        {c.opted_in ? "Opted In" : "Opted Out"}
                      </button>
                      {c.blocked && <span className="badge badge-red">Blocked</span>}
                    </div>
                  </td>
                  <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{c.source}</td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => toggleBlock(c)}
                        title={c.blocked ? "Unblock contact" : "Block contact"}
                      >
                        <Ban size={13} />
                      </button>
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
      </div>

      {/* Add Contact */}
      <Modal
        open={addOpen}
        title="Add Contact"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreate}>Save Contact</button>
          </>
        }
      >
        <div>
          <label className="field-label">Full Name *</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className="field-label">WhatsApp Phone (with country code) *</label>
          <input className="input" placeholder="919876543210" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </div>
        <div>
          <label className="field-label">Email</label>
          <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label className="field-label">Tags (comma separated)</label>
          <input className="input" placeholder="VIP, Hot Lead" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
        </div>
        <div>
          <label className="field-label">City Attribute</label>
          <input className="input" placeholder="Mumbai" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </div>
      </Modal>

      {/* CSV Import + Import & Broadcast */}
      <Modal
        open={csvOpen}
        title="Bulk Import Contacts (CSV)"
        onClose={() => setCsvOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCsvOpen(false)}>Cancel</button>
            <button className="btn btn-secondary" onClick={() => handleImportCsv(false)}>Import Only</button>
            <button className="btn btn-primary" onClick={() => handleImportCsv(true)}>
              <Send size={13} /> Import &amp; Broadcast
            </button>
          </>
        }
      >
        <div>
          <label className="field-label">Tag for Imported Contacts *</label>
          <input className="input" value={csvTag} onChange={(e) => setCsvTag(e.target.value)} />
        </div>
        <div>
          <label className="field-label">CSV Content (header: name,phone,email,...)</label>
          <textarea className="textarea" rows={6} value={csvText} onChange={(e) => setCsvText(e.target.value)} />
        </div>
      </Modal>

      {/* Create Segment */}
      <Modal
        open={segOpen}
        title="Create Audience Segment"
        onClose={() => setSegOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setSegOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateSegment}>Save Segment</button>
          </>
        }
      >
        <div>
          <label className="field-label">Segment Name *</label>
          <input className="input" value={segForm.name} onChange={(e) => setSegForm({ ...segForm, name: e.target.value })} />
        </div>
        <div>
          <label className="field-label">Filter by Tag</label>
          <select className="select" value={segForm.tag} onChange={(e) => setSegForm({ ...segForm, tag: e.target.value })}>
            <option value="">Any Tag</option>
            {tags.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
          </select>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={segForm.opted_in} onChange={(e) => setSegForm({ ...segForm, opted_in: e.target.checked })} />
          Only include opted-in contacts
        </label>
      </Modal>
    </div>
  );
}
