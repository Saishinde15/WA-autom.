import React, { useState } from "react";
import {
  LayoutDashboard,
  MessageSquare,
  Users,
  Megaphone,
  FileText,
  Workflow,
  Wrench,
  Settings,
  Zap,
  Plus,
} from "lucide-react";
import { Modal } from "./Modal.jsx";
import { api } from "../api.js";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["owner", "manager", "agent"] },
  { id: "inbox", label: "Live Chat", icon: MessageSquare, roles: ["owner", "manager", "agent"] },
  { id: "contacts", label: "Contacts", icon: Users, roles: ["owner", "manager", "agent"] },
  { id: "campaigns", label: "Campaigns & API", icon: Megaphone, roles: ["owner", "manager"] },
  { id: "templates", label: "Templates", icon: FileText, roles: ["owner", "manager"] },
  { id: "flows", label: "Flow Builder", icon: Workflow, roles: ["owner", "manager"] },
  { id: "tools", label: "Growth & E-Com", icon: Wrench, roles: ["owner", "manager"] },
  { id: "settings", label: "Settings", icon: Settings, roles: ["owner", "manager"] },
];

export function Sidebar({
  activePage,
  onNavigate,
  projects,
  activeProjectId,
  onSelectProject,
  onProjectCreated,
  users,
  activeUser,
  onSelectUser,
  onToggleOnline,
  unreadTotal,
}) {
  const activeProject = projects.find((p) => p.id === activeProjectId);
  const [newProjOpen, setNewProjOpen] = useState(false);
  const [projForm, setProjForm] = useState({ name: "", business_name: "", display_phone: "" });

  const userRole = activeUser?.role || "owner";
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(userRole));

  const handleCreateProject = async () => {
    if (!projForm.name.trim() || !projForm.display_phone.trim()) return;
    const res = await api("/api/projects", {
      method: "POST",
      body: projForm,
    });
    setNewProjOpen(false);
    setProjForm({ name: "", business_name: "", display_phone: "" });
    onProjectCreated?.(res.project);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">
          <Zap size={18} />
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#fff" }}>
            WA Automation
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>
            WhatsApp Business Suite
          </div>
        </div>
      </div>

      <div className="sidebar-project">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
          <span style={{ fontSize: 10.5, textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.05em" }}>
            Active Project
          </span>
          {userRole !== "agent" && (
            <button
              onClick={() => setNewProjOpen(true)}
              style={{
                background: "rgba(255,255,255,0.1)",
                border: "none",
                color: "#e2e8f0",
                borderRadius: 5,
                padding: "2px 6px",
                fontSize: 10.5,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
              }}
              title="Add WhatsApp Number / Project"
            >
              <Plus size={11} /> New
            </button>
          )}
        </div>
        <select
          value={activeProjectId}
          onChange={(e) => onSelectProject(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {activeProject && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, fontSize: 11.5, color: "#cbd5e1" }}>
            <span>{activeProject.display_phone}</span>
            <span
              className="badge"
              style={{
                background: activeProject.mode === "live" ? "#059669" : "#334155",
                color: "#fff",
                fontSize: 10,
              }}
            >
              {activeProject.mode.toUpperCase()}
            </span>
          </div>
        )}
      </div>

      <nav className="sidebar-nav">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              className={`nav-item ${isActive ? "active" : ""}`}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={17} />
              <span style={{ flex: 1 }}>{item.label}</span>
              {item.id === "inbox" && unreadTotal > 0 && (
                <span
                  className="badge"
                  style={{
                    background: isActive ? "#fff" : "#10b981",
                    color: isActive ? "#059669" : "#fff",
                    fontSize: 10.5,
                  }}
                >
                  {unreadTotal}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <span style={{ color: "#94a3b8", fontSize: 10.5, textTransform: "uppercase" }}>
            Signed in Agent
          </span>
          {activeUser && (
            <button
              onClick={() => onToggleOnline?.(activeUser)}
              style={{
                background: activeUser.online ? "rgba(16,185,129,0.2)" : "rgba(148,163,184,0.2)",
                color: activeUser.online ? "#34d399" : "#cbd5e1",
                border: "none",
                borderRadius: 99,
                padding: "2px 8px",
                fontSize: 10,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ● {activeUser.online ? "Online" : "Offline"}
            </button>
          )}
        </div>
        <select
          value={activeUser?.id || ""}
          onChange={(e) => {
            const u = users.find((x) => x.id === e.target.value);
            if (u) onSelectUser(u);
          }}
          style={{
            width: "100%",
            background: "rgba(255,255,255,0.08)",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.14)",
            borderRadius: 7,
            padding: "6px 8px",
            fontSize: 12.5,
          }}
        >
          {users.map((u) => (
            <option key={u.id} value={u.id} style={{ color: "#0f172a" }}>
              {u.name} ({u.role})
            </option>
          ))}
        </select>
      </div>

      <Modal
        open={newProjOpen}
        title="Add New WhatsApp Project"
        onClose={() => setNewProjOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setNewProjOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreateProject}>Create Project</button>
          </>
        }
      >
        <div>
          <label className="field-label">Project Name *</label>
          <input className="input" placeholder="e.g. Support Desk WA" value={projForm.name} onChange={(e) => setProjForm({ ...projForm, name: e.target.value })} />
        </div>
        <div>
          <label className="field-label">Business Name</label>
          <input className="input" placeholder="Acme Support Pvt Ltd" value={projForm.business_name} onChange={(e) => setProjForm({ ...projForm, business_name: e.target.value })} />
        </div>
        <div>
          <label className="field-label">WhatsApp Phone Number *</label>
          <input className="input" placeholder="+91 98765 00001" value={projForm.display_phone} onChange={(e) => setProjForm({ ...projForm, display_phone: e.target.value })} />
        </div>
      </Modal>
    </aside>
  );
}
