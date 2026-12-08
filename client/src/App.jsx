import React, { useEffect, useState } from "react";
import { api, connectProjectSocket } from "./api.js";
import { Sidebar } from "./components/Sidebar.jsx";
import { Dashboard } from "./pages/Dashboard.jsx";
import { Inbox } from "./pages/Inbox.jsx";
import { Contacts } from "./pages/Contacts.jsx";
import { Campaigns } from "./pages/Campaigns.jsx";
import { Templates } from "./pages/Templates.jsx";
import { Flows } from "./pages/Flows.jsx";
import { Tools } from "./pages/Tools.jsx";
import { Settings } from "./pages/Settings.jsx";

export default function App() {
  const [activePage, setActivePage] = useState("dashboard");
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState("prj_default");
  const [users, setUsers] = useState([]);
  const [activeUser, setActiveUser] = useState(null);
  const [socketEvent, setSocketEvent] = useState(null);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [preselectedCampaignTag, setPreselectedCampaignTag] = useState("");
  const [toast, setToast] = useState(null);

  const showToast = (message, kind = "success") => {
    setToast({ message, kind, id: Date.now() });
    setTimeout(() => {
      setToast((curr) => (curr && Date.now() - curr.id >= 3400 ? null : curr));
    }, 3500);
  };

  const loadUsers = async () => {
    const uRes = await api("/api/auth/users");
    setUsers(uRes.users);
    if (!activeUser && uRes.users[0]) setActiveUser(uRes.users[0]);
    else if (activeUser) {
      const updated = uRes.users.find((u) => u.id === activeUser.id);
      if (updated) setActiveUser(updated);
    }
  };

  useEffect(() => {
    Promise.all([api("/api/projects"), api("/api/auth/users")])
      .then(([pRes, uRes]) => {
        setProjects(pRes.projects);
        if (pRes.projects[0]) setActiveProjectId(pRes.projects[0].id);
        setUsers(uRes.users);
        if (uRes.users[0]) setActiveUser(uRes.users[0]);
      })
      .catch((err) => showToast(err.message, "error"));
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    api(`/api/projects/${activeProjectId}/chats`)
      .then((res) => {
        setUnreadTotal(res.chats.reduce((acc, c) => acc + (c.unread_count || 0), 0));
      })
      .catch(() => {});

    const disconnect = connectProjectSocket(activeProjectId, (evt) => {
      setSocketEvent({ ...evt, _ts: Date.now() });
    });
    return disconnect;
  }, [activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const handleProjectUpdated = (updated) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleProjectCreated = (created) => {
    setProjects((prev) => [...prev, created]);
    setActiveProjectId(created.id);
    showToast(`Project "${created.name}" created!`);
  };

  const handleToggleOnline = async (user) => {
    const res = await api(`/api/auth/users/${user.id}/online`, {
      method: "PUT",
      body: { online: !user.online },
    });
    setActiveUser(res.user);
    setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
  };

  return (
    <div className="app-shell">
      <Sidebar
        activePage={activePage}
        onNavigate={(p) => {
          setPreselectedCampaignTag("");
          setActivePage(p);
        }}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={setActiveProjectId}
        onProjectCreated={handleProjectCreated}
        users={users}
        activeUser={activeUser}
        onSelectUser={(u) => {
          setActiveUser(u);
          if (u.role === "agent" && !["dashboard", "inbox", "contacts"].includes(activePage)) {
            setActivePage("inbox");
          }
        }}
        onToggleOnline={handleToggleOnline}
        unreadTotal={unreadTotal}
      />

      <div className="main-area">
        <header className="topbar">
          <div style={{ fontWeight: 600, fontSize: 15, textTransform: "capitalize" }}>
            {activePage === "inbox"
              ? "Live Chat Inbox"
              : activePage === "tools"
                ? "Growth Tools & E-Commerce"
                : activePage === "campaigns"
                  ? "Broadcast & API Campaigns"
                  : activePage}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className={`badge ${activeProject?.mode === "live" ? "badge-green" : "badge-slate"}`}>
              {activeProject?.mode === "live" ? "Meta Cloud API: LIVE" : "Sandbox Mode"}
            </span>
            {activeUser && (
              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                Agent: <strong>{activeUser.name}</strong> ({activeUser.role})
              </span>
            )}
          </div>
        </header>

        {activePage === "inbox" ? (
          <div style={{ flex: 1, overflow: "hidden" }}>
            <Inbox
              projectId={activeProjectId}
              activeUser={activeUser}
              users={users}
              socketEvent={socketEvent}
              onToast={showToast}
              onUnreadChange={setUnreadTotal}
            />
          </div>
        ) : (
          <main className="page-scroll">
            {activePage === "dashboard" && (
              <Dashboard
                projectId={activeProjectId}
                project={activeProject}
                onNavigate={setActivePage}
                onToast={showToast}
              />
            )}
            {activePage === "contacts" && (
              <Contacts
                projectId={activeProjectId}
                onToast={showToast}
                onNavigateCampaigns={(tag) => {
                  setPreselectedCampaignTag(tag);
                  setActivePage("campaigns");
                }}
              />
            )}
            {activePage === "campaigns" && (
              <Campaigns
                projectId={activeProjectId}
                preselectedTag={preselectedCampaignTag}
                onToast={showToast}
              />
            )}
            {activePage === "templates" && (
              <Templates projectId={activeProjectId} onToast={showToast} />
            )}
            {activePage === "flows" && (
              <Flows projectId={activeProjectId} onToast={showToast} />
            )}
            {activePage === "tools" && (
              <Tools
                projectId={activeProjectId}
                project={activeProject}
                onToast={showToast}
              />
            )}
            {activePage === "settings" && (
              <Settings
                projectId={activeProjectId}
                project={activeProject}
                onProjectUpdated={handleProjectUpdated}
                onToast={showToast}
                onUsersUpdated={loadUsers}
              />
            )}
          </main>
        )}
      </div>

      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 20,
            right: 20,
            background: toast.kind === "error" ? "#dc2626" : "#0f172a",
            color: "#fff",
            padding: "10px 16px",
            borderRadius: 9,
            fontSize: 13,
            fontWeight: 500,
            boxShadow: "var(--shadow-md)",
            zIndex: 100,
          }}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
