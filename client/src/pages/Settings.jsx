import React, { useEffect, useState } from "react";
import { Save, Plus, Trash2, Copy, Key, Users, Shield } from "lucide-react";
import { api } from "../api.js";

export function Settings({ projectId, project, onProjectUpdated, onToast, onUsersUpdated }) {
  const [form, setForm] = useState({
    name: "",
    business_name: "",
    display_phone: "",
    phone_number_id: "",
    waba_id: "",
    access_token: "",
    verify_token: "",
    api_version: "v21.0",
    mode: "sandbox",
    opt_out_keywords: "STOP,UNSUBSCRIBE,CANCEL",
    opt_out_reply: "",
    opt_in_keywords: "ALLOW,START,SUBSCRIBE",
    opt_in_reply: "",
    welcome_message: "",
    off_hours_enabled: false,
    start: "09:00",
    end: "18:00",
    off_hours_message: "",
    description: "",
    vertical: "RETAIL",
    website: "",
    email: "",
    address: "",
  });

  const [canned, setCanned] = useState([]);
  const [newCan, setNewCan] = useState({ shortcut: "", title: "", body: "" });
  const [apiKeys, setApiKeys] = useState([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [teamUsers, setTeamUsers] = useState([]);
  const [newAgent, setNewAgent] = useState({ name: "", email: "", role: "agent" });
  const [saving, setSaving] = useState(false);

  const loadExtras = async () => {
    const [canRes, keyRes, usrRes] = await Promise.all([
      api(`/api/projects/${projectId}/chats/canned/list`),
      api(`/api/projects/${projectId}/api-keys`),
      api(`/api/auth/users`),
    ]);
    setCanned(canRes.cannedMessages);
    setApiKeys(keyRes.apiKeys);
    setTeamUsers(usrRes.users);
  };

  useEffect(() => {
    if (project) {
      setForm({
        name: project.name || "",
        business_name: project.business_name || "",
        display_phone: project.display_phone || "",
        phone_number_id: project.phone_number_id || "",
        waba_id: project.waba_id || "",
        access_token: "",
        verify_token: project.verify_token || "",
        api_version: project.api_version || "v21.0",
        mode: project.mode || "sandbox",
        opt_out_keywords: project.opt_out_keywords || "STOP,UNSUBSCRIBE,CANCEL",
        opt_out_reply: project.opt_out_reply || "",
        opt_in_keywords: project.opt_in_keywords || "ALLOW,START,SUBSCRIBE",
        opt_in_reply: project.opt_in_reply || "",
        welcome_message: project.welcome_message || "",
        off_hours_enabled: Boolean(project.off_hours_enabled),
        start: project.business_hours?.start || "09:00",
        end: project.business_hours?.end || "18:00",
        off_hours_message: project.off_hours_message || "",
        description: project.profile?.description || "",
        vertical: project.profile?.vertical || "RETAIL",
        website: project.profile?.website || "",
        email: project.profile?.email || "",
        address: project.profile?.address || "",
      });
    }
    loadExtras().catch(() => {});
  }, [projectId, project]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        business_name: form.business_name,
        display_phone: form.display_phone,
        phone_number_id: form.phone_number_id,
        waba_id: form.waba_id,
        verify_token: form.verify_token,
        api_version: form.api_version,
        mode: form.mode,
        opt_out_keywords: form.opt_out_keywords,
        opt_out_reply: form.opt_out_reply,
        opt_in_keywords: form.opt_in_keywords,
        opt_in_reply: form.opt_in_reply,
        welcome_message: form.welcome_message,
        off_hours_enabled: form.off_hours_enabled,
        business_hours: { start: form.start, end: form.end, days: [0, 1, 2, 3, 4, 5, 6] },
        off_hours_message: form.off_hours_message,
        profile: {
          description: form.description,
          vertical: form.vertical,
          website: form.website,
          email: form.email,
          address: form.address,
        },
      };
      if (form.access_token) payload.access_token = form.access_token;
      const res = await api(`/api/projects/${projectId}`, { method: "PUT", body: payload });
      onProjectUpdated(res.project);
      onToast("All project & automation settings saved!");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    await api(`/api/projects/${projectId}/api-keys`, { method: "POST", body: { name: newKeyName } });
    setNewKeyName("");
    await loadExtras();
    onToast("API Key generated!");
  };

  const handleDeleteKey = async (id) => {
    await api(`/api/projects/${projectId}/api-keys/${id}`, { method: "DELETE" });
    await loadExtras();
  };

  const handleAddAgent = async (e) => {
    e.preventDefault();
    try {
      await api("/api/auth/users", { method: "POST", body: newAgent });
      setNewAgent({ name: "", email: "", role: "agent" });
      await loadExtras();
      onUsersUpdated?.();
      onToast("Team member added!");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleAddCanned = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/projects/${projectId}/chats/canned`, { method: "POST", body: newCan });
      setNewCan({ shortcut: "", title: "", body: "" });
      await loadExtras();
      onToast("Canned message saved.");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleDeleteCanned = async (id) => {
    await api(`/api/projects/${projectId}/chats/canned/${id}`, { method: "DELETE" });
    setCanned((prev) => prev.filter((c) => c.id !== id));
  };

  const webhookUrl = `${window.location.origin}/webhook/whatsapp`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 960 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20 }}>Settings, Auto-Replies, API Keys &amp; Team</h2>
        <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
          Configure Meta Cloud API credentials, Opt-In/Opt-Out rules, Working Hours, API Keys, and Agent Permissions.
        </div>
      </div>

      <form onSubmit={handleSave} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>1. WhatsApp Cloud API &amp; Profile</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label className="field-label">Project Name</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Delivery Mode</label>
            <select className="select" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <option value="sandbox">Sandbox Simulator (no Meta token required)</option>
              <option value="live">Live Meta WhatsApp Cloud API</option>
            </select>
          </div>
          <div>
            <label className="field-label">Business Name</label>
            <input className="input" value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Display Phone</label>
            <input className="input" value={form.display_phone} onChange={(e) => setForm({ ...form, display_phone: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Meta Phone Number ID</label>
            <input className="input" value={form.phone_number_id} onChange={(e) => setForm({ ...form, phone_number_id: e.target.value })} />
          </div>
          <div>
            <label className="field-label">WABA ID</label>
            <input className="input" value={form.waba_id} onChange={(e) => setForm({ ...form, waba_id: e.target.value })} />
          </div>
          <div>
            <label className="field-label">
              Meta Permanent Access Token {project?.has_access_token ? "(Saved — blank to keep)" : ""}
            </label>
            <input type="password" className="input" placeholder="EAAG..." value={form.access_token} onChange={(e) => setForm({ ...form, access_token: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Webhook Verify Token</label>
            <input className="input" value={form.verify_token} onChange={(e) => setForm({ ...form, verify_token: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Business Website</label>
            <input className="input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Business Vertical &amp; Address</label>
            <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid var(--border)", borderRadius: 8, padding: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 12.5 }}>
            <strong>Webhook Callback URL:</strong> <code>{webhookUrl}</code>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(webhookUrl); onToast("Copied!"); }}>
            <Copy size={13} /> Copy
          </button>
        </div>

        <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: 0 }} />
        <h3 style={{ margin: 0, fontSize: 15, display: "flex", alignItems: "center", gap: 6 }}>
          <Shield size={16} color="var(--primary)" /> 2. Opt-In / Opt-Out Keyword Automation &amp; Working Hours
        </h3>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label className="field-label">Opt-Out Keywords (comma separated)</label>
            <input className="input" value={form.opt_out_keywords} onChange={(e) => setForm({ ...form, opt_out_keywords: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Opt-In Keywords (comma separated)</label>
            <input className="input" value={form.opt_in_keywords} onChange={(e) => setForm({ ...form, opt_in_keywords: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Opt-Out Confirmation Reply</label>
            <input className="input" value={form.opt_out_reply} onChange={(e) => setForm({ ...form, opt_out_reply: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Opt-In Confirmation Reply</label>
            <input className="input" value={form.opt_in_reply} onChange={(e) => setForm({ ...form, opt_in_reply: e.target.value })} />
          </div>
          <div>
            <label className="field-label">First-Contact Welcome Message (optional)</label>
            <input className="input" placeholder="Leave blank or e.g. Welcome to Acme, {{name}}!" value={form.welcome_message} onChange={(e) => setForm({ ...form, welcome_message: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Working Hours (Start / End)</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="time" className="input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
              <span>to</span>
              <input type="time" className="input" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </div>
          </div>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={form.off_hours_enabled} onChange={(e) => setForm({ ...form, off_hours_enabled: e.target.checked })} />
          Enable automatic Off-Hours reply when customers message outside working hours
        </label>
        {form.off_hours_enabled && (
          <div>
            <label className="field-label">Off-Hours Message</label>
            <input className="input" value={form.off_hours_message} onChange={(e) => setForm({ ...form, off_hours_message: e.target.value })} />
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button className="btn btn-primary" type="submit" disabled={saving}>
            <Save size={14} /> {saving ? "Saving..." : "Save All Settings"}
          </button>
        </div>
      </form>

      {/* API Keys for External API Campaigns */}
      <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, display: "flex", alignItems: "center", gap: 6 }}>
          <Key size={16} color="var(--primary)" /> API Keys (for POST /api/v1/campaign/send)
        </h3>
        <form onSubmit={handleCreateKey} style={{ display: "flex", gap: 8 }}>
          <input className="input" placeholder="Key label (e.g. Shopify / Pabbly)" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} required />
          <button className="btn btn-primary" type="submit"><Plus size={14} /> Generate Key</button>
        </form>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Label</th>
                <th>API Key</th>
                <th>Last Used</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {apiKeys.map((k) => (
                <tr key={k.id}>
                  <td><strong>{k.name}</strong></td>
                  <td><code>{k.key_value}</code></td>
                  <td style={{ fontSize: 12, color: "var(--text-muted)" }}>{k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}</td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(k.key_value); onToast("API Key copied!"); }}>
                        <Copy size={12} />
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDeleteKey(k.id)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Team Agents & Roles */}
      <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, display: "flex", alignItems: "center", gap: 6 }}>
          <Users size={16} color="var(--primary)" /> Team Members &amp; Roles
        </h3>
        <form onSubmit={handleAddAgent} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 140px auto", gap: 8 }}>
          <input className="input" placeholder="Agent Name" value={newAgent.name} onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })} required />
          <input className="input" type="email" placeholder="agent@company.com" value={newAgent.email} onChange={(e) => setNewAgent({ ...newAgent, email: e.target.value })} required />
          <select className="select" value={newAgent.role} onChange={(e) => setNewAgent({ ...newAgent, role: e.target.value })}>
            <option value="agent">Agent (Chat only)</option>
            <option value="manager">Manager (Full)</option>
          </select>
          <button className="btn btn-primary" type="submit"><Plus size={14} /> Add Agent</button>
        </form>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {teamUsers.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td>{u.email}</td>
                  <td><span className="badge badge-blue">{u.role}</span></td>
                  <td><span className={`badge ${u.online ? "badge-green" : "badge-slate"}`}>{u.online ? "Online" : "Offline"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Canned Snippets */}
      <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15.5 }}>Canned Quick-Reply Snippets</h3>
        <form onSubmit={handleAddCanned} style={{ display: "grid", gridTemplateColumns: "130px 170px 1fr auto", gap: 8 }}>
          <input className="input" placeholder="/shortcut" value={newCan.shortcut} onChange={(e) => setNewCan({ ...newCan, shortcut: e.target.value })} required />
          <input className="input" placeholder="Title" value={newCan.title} onChange={(e) => setNewCan({ ...newCan, title: e.target.value })} required />
          <input className="input" placeholder="Message body (supports {{name}})" value={newCan.body} onChange={(e) => setNewCan({ ...newCan, body: e.target.value })} required />
          <button className="btn btn-primary" type="submit"><Plus size={14} /> Add</button>
        </form>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Shortcut</th>
                <th>Title</th>
                <th>Body</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {canned.map((cm) => (
                <tr key={cm.id}>
                  <td><code>{cm.shortcut}</code></td>
                  <td><strong>{cm.title}</strong></td>
                  <td style={{ fontSize: 13 }}>{cm.body}</td>
                  <td>
                    <button className="btn btn-danger btn-sm" onClick={() => handleDeleteCanned(cm.id)}>
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
