import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Search,
  Bot,
  UserCheck,
  CheckCircle2,
  CheckCheck,
  Sparkles,
  FileText,
  Plus,
  Clock,
  Ban,
  ShieldAlert,
} from "lucide-react";
import { api } from "../api.js";
import { Modal } from "../components/Modal.jsx";

export function Inbox({ projectId, activeUser, users = [], socketEvent, onToast, onUnreadChange }) {
  const [chats, setChats] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [sessionOpen, setSessionOpen] = useState(true);
  const [canned, setCanned] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [draft, setDraft] = useState("");
  const [showCanned, setShowCanned] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [simReplyOpen, setSimReplyOpen] = useState(false);
  const [simReplyText, setSimReplyText] = useState("pricing");
  const [newTag, setNewTag] = useState("");
  const [inspectorTab, setInspectorTab] = useState("profile");
  const [journeyData, setJourneyData] = useState({ journey: [], campaignHistory: [] });
  const messagesEndRef = useRef(null);

  const loadChats = async () => {
    const res = await api(`/api/projects/${projectId}/chats`);
    setChats(res.chats);
    const totalUnread = res.chats.reduce((acc, c) => acc + (c.unread_count || 0), 0);
    onUnreadChange?.(totalUnread);
    if (!selectedChatId && res.chats.length > 0) {
      setSelectedChatId(res.chats[0].id);
    }
  };

  const loadMeta = async () => {
    const [canRes, tplRes] = await Promise.all([
      api(`/api/projects/${projectId}/chats/canned/list`),
      api(`/api/projects/${projectId}/templates`),
    ]);
    setCanned(canRes.cannedMessages);
    setTemplates(tplRes.templates.filter((t) => t.status === "APPROVED"));
  };

  const loadMessages = async (chatId) => {
    if (!chatId) return;
    const res = await api(`/api/projects/${projectId}/chats/${chatId}/messages`);
    setMessages(res.messages);
    setSessionOpen(res.sessionWindowOpen);
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread_count: 0 } : c)));
  };

  const loadJourney = async (contactId) => {
    if (!contactId) return;
    const res = await api(`/api/projects/${projectId}/contacts/${contactId}/journey`);
    setJourneyData(res);
  };

  useEffect(() => {
    setSelectedChatId(null);
    loadChats().catch((e) => onToast(e.message, "error"));
    loadMeta().catch(() => {});
  }, [projectId]);

  const selectedChat = chats.find((c) => c.id === selectedChatId);

  useEffect(() => {
    if (selectedChatId) {
      loadMessages(selectedChatId).catch((e) => onToast(e.message, "error"));
    }
  }, [selectedChatId]);

  useEffect(() => {
    if (selectedChat?.contact?.id && inspectorTab === "journey") {
      loadJourney(selectedChat.contact.id).catch(() => {});
    }
  }, [selectedChat?.contact?.id, inspectorTab]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!socketEvent) return;
    if (socketEvent.type === "new_message") {
      loadChats().catch(() => {});
      if (socketEvent.chatId === selectedChatId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === socketEvent.message.id)) return prev;
          return [...prev, { ...socketEvent.message, metadata: socketEvent.message.metadata || JSON.parse(socketEvent.message.metadata_json || "{}") }];
        });
        if (socketEvent.message.direction === "inbound") setSessionOpen(true);
      }
    } else if (socketEvent.type === "message_status") {
      if (socketEvent.chatId === selectedChatId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === socketEvent.messageId ? { ...m, status: socketEvent.status } : m))
        );
      }
    } else if (socketEvent.type === "chat_status_update" || socketEvent.type === "contact_updated") {
      loadChats().catch(() => {});
    }
  }, [socketEvent]);

  const visibleChats = chats.filter((c) => {
    if (statusFilter === "history") {
      if (c.sessionWindowOpen) return false;
    } else if (statusFilter !== "all" && c.status !== statusFilter) {
      return false;
    }
    if (search) {
      const q = search.toLowerCase();
      return (
        c.contact.name.toLowerCase().includes(q) ||
        c.contact.phone.includes(q) ||
        c.last_message.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleSend = async (e) => {
    e.preventDefault();
    if (!draft.trim() || !selectedChat) return;
    const text = draft;
    setDraft("");
    setShowCanned(false);
    try {
      await api(`/api/projects/${projectId}/chats/${selectedChat.id}/messages`, {
        method: "POST",
        body: {
          type: "text",
          body: text,
          senderName: activeUser?.name || "Agent",
          agentId: activeUser?.id || null,
        },
      });
    } catch (err) {
      setDraft(text);
      onToast(err.message, "error");
    }
  };

  const handleSendTemplate = async () => {
    if (!selectedTemplateId || !selectedChat) return;
    try {
      await api(`/api/projects/${projectId}/chats/${selectedChat.id}/messages`, {
        method: "POST",
        body: {
          type: "template",
          templateId: selectedTemplateId,
          senderName: activeUser?.name || "Agent",
          agentId: activeUser?.id || null,
        },
      });
      setShowTemplateModal(false);
      onToast("Template message sent!");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleStatusChange = async (status) => {
    if (!selectedChat) return;
    try {
      await api(`/api/projects/${projectId}/chats/${selectedChat.id}/status`, {
        method: "POST",
        body: { status, agentId: activeUser?.id || null },
      });
      await loadChats();
      onToast(
        status === "intervened"
          ? "Intervened: Bot paused for this chat."
          : status === "active"
            ? "Handed back to Automation Bot."
            : "Conversation marked closed."
      );
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleAssignAgent = async (agentId) => {
    if (!selectedChat) return;
    try {
      await api(`/api/projects/${projectId}/chats/${selectedChat.id}/assign`, {
        method: "POST",
        body: { agentId: agentId || null },
      });
      await loadChats();
      onToast("Chat assignment updated.");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleSimulateInbound = async (customText, buttonId = null) => {
    if (!selectedChat) return;
    const text = customText ?? simReplyText;
    if (!String(text).trim()) return;
    try {
      const res = await api(`/api/projects/${projectId}/simulate-inbound`, {
        method: "POST",
        body: {
          from: selectedChat.contact.phone,
          name: selectedChat.contact.name,
          text: String(text).trim(),
          buttonId,
        },
      });
      setSimReplyOpen(false);
      setSessionOpen(true);
      const flows = res.flowOutcome?.executed?.map((f) => f.flowName).join(", ");
      onToast(
        res.optStatusChanged
          ? `Contact ${res.optStatusChanged.replace("_", " ")}!`
          : flows
            ? `Simulated reply! Triggered: ${flows}`
            : "Simulated customer reply!"
      );
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleAddTag = async (e) => {
    e.preventDefault();
    if (!newTag.trim() || !selectedChat) return;
    const nextTags = Array.from(new Set([...selectedChat.contact.tags, newTag.trim()]));
    try {
      await api(`/api/projects/${projectId}/contacts/${selectedChat.contact.id}`, {
        method: "PUT",
        body: { tags: nextTags },
      });
      setNewTag("");
      await loadChats();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleRemoveTag = async (tagToRemove) => {
    if (!selectedChat) return;
    const nextTags = selectedChat.contact.tags.filter((t) => t !== tagToRemove);
    try {
      await api(`/api/projects/${projectId}/contacts/${selectedChat.contact.id}`, {
        method: "PUT",
        body: { tags: nextTags },
      });
      await loadChats();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleToggleBlock = async () => {
    if (!selectedChat) return;
    try {
      await api(`/api/projects/${projectId}/contacts/${selectedChat.contact.id}`, {
        method: "PUT",
        body: { blocked: !selectedChat.contact.blocked },
      });
      await loadChats();
      onToast(selectedChat.contact.blocked ? "Contact unblocked." : "Contact blocked.");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const canSendFreeform = sessionOpen && !selectedChat?.contact?.blocked;

  return (
    <div className="inbox-layout">
      {/* Left Pane: Chat List */}
      <div className="inbox-list">
        <div style={{ padding: 12, borderBottom: "1px solid var(--border)" }}>
          <div style={{ position: "relative", marginBottom: 10 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 10, color: "var(--text-muted)" }} />
            <input
              className="input"
              style={{ paddingLeft: 30, fontSize: 13 }}
              placeholder="Search name or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {[
              { id: "all", label: "All" },
              { id: "active", label: "Bot" },
              { id: "requesting", label: "Requesting" },
              { id: "intervened", label: "Human" },
              { id: "history", label: "History" },
              { id: "closed", label: "Closed" },
            ].map((tab) => (
              <button
                key={tab.id}
                className={`btn btn-sm ${statusFilter === tab.id ? "btn-primary" : "btn-secondary"}`}
                style={{ fontSize: 11, padding: "4px 8px" }}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          {visibleChats.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
              No conversations match.
            </div>
          ) : (
            visibleChats.map((c) => {
              const active = c.id === selectedChatId;
              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedChatId(c.id)}
                  style={{
                    padding: "11px 14px",
                    borderBottom: "1px solid var(--border)",
                    cursor: "pointer",
                    background: active ? "var(--primary-soft)" : "transparent",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{c.contact.name}</span>
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {new Date(c.last_message_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        color: "var(--text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {c.last_message || "No messages yet"}
                    </span>
                    {c.unread_count > 0 && (
                      <span className="badge badge-green" style={{ fontSize: 10.5 }}>
                        {c.unread_count}
                      </span>
                    )}
                  </div>
                  <div style={{ marginTop: 6, display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
                    <span
                      className={`badge ${
                        c.status === "requesting"
                          ? "badge-red"
                          : c.status === "intervened"
                            ? "badge-amber"
                            : c.status === "closed"
                              ? "badge-slate"
                              : "badge-green"
                      }`}
                      style={{ fontSize: 10 }}
                    >
                      {c.status === "requesting"
                        ? "Requesting"
                        : c.status === "intervened"
                          ? "Human"
                          : c.status === "closed"
                            ? "Closed"
                            : "Bot Active"}
                    </span>
                    {!c.sessionWindowOpen && (
                      <span className="badge badge-slate" style={{ fontSize: 10 }}>
                        &gt;24h
                      </span>
                    )}
                    {c.assigned_agent_name && (
                      <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                        · {c.assigned_agent_name.split(" ")[0]}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Center Pane: Thread */}
      {selectedChat ? (
        <div className="inbox-thread">
          <div
            style={{
              background: "var(--surface)",
              borderBottom: "1px solid var(--border)",
              padding: "10px 16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 14.5 }}>
                {selectedChat.contact.name}{" "}
                {selectedChat.contact.blocked && <span className="badge badge-red">Blocked</span>}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>+{selectedChat.contact.phone}</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="select"
                style={{ width: 145, padding: "4px 8px", fontSize: 12 }}
                value={selectedChat.assigned_agent_id || ""}
                onChange={(e) => handleAssignAgent(e.target.value)}
                title="Transfer / Assign Agent"
              >
                <option value="">Unassigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    Agent: {u.name}
                  </option>
                ))}
              </select>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setSimReplyOpen(true)}
                title="Simulate a customer reply from this contact"
              >
                <Sparkles size={13} /> Sim Reply
              </button>
              {selectedChat.status !== "intervened" ? (
                <button className="btn btn-secondary btn-sm" onClick={() => handleStatusChange("intervened")}>
                  <UserCheck size={13} /> Intervene
                </button>
              ) : (
                <button className="btn btn-secondary btn-sm" onClick={() => handleStatusChange("active")}>
                  <Bot size={13} /> Hand to Bot
                </button>
              )}
              {selectedChat.status !== "closed" && (
                <button className="btn btn-primary btn-sm" onClick={() => handleStatusChange("closed")}>
                  <CheckCircle2 size={13} /> Resolve
                </button>
              )}
            </div>
          </div>

          {!sessionOpen && (
            <div
              style={{
                background: "#fffbeb",
                borderBottom: "1px solid #fde68a",
                padding: "8px 16px",
                fontSize: 12.5,
                color: "#92400e",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Clock size={14} />
                <strong>24-hour customer session window expired.</strong> Send an approved template message to re-open chat.
              </span>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setSelectedTemplateId(templates[0]?.id || "");
                  setShowTemplateModal(true);
                }}
              >
                Send Template
              </button>
            </div>
          )}

          <div className="inbox-messages">
            {messages.map((m) => {
              const meta = m.metadata || {};
              const interactive = meta.interactive;
              return (
                <div
                  key={m.id}
                  className={`msg-bubble ${m.direction === "outbound" ? "msg-outbound" : "msg-inbound"}`}
                >
                  {m.template_name && (
                    <div style={{ fontSize: 11, fontWeight: 600, color: "var(--primary-hover)", marginBottom: 4 }}>
                      TEMPLATE: {m.template_name}
                    </div>
                  )}
                  {meta.media?.url && (
                    <div style={{ fontSize: 11.5, color: "#0369a1", marginBottom: 4 }}>
                      [{meta.media.mediaType || "media"}] {meta.media.url}
                    </div>
                  )}
                  <div>{m.body}</div>

                  {/* Interactive Buttons / List Menu (clickable in sandbox!) */}
                  {interactive?.kind === "buttons" && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, borderTop: "1px solid rgba(0,0,0,0.08)", paddingTop: 7 }}>
                      {(interactive.buttons || []).map((b) => (
                        <button
                          key={b.id}
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: 11.5, color: "#0369a1" }}
                          onClick={() => handleSimulateInbound(b.title, b.id)}
                          title="Click to simulate customer tapping this Quick Reply"
                        >
                          {b.title}
                        </button>
                      ))}
                    </div>
                  )}

                  {interactive?.kind === "list" && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8, borderTop: "1px solid rgba(0,0,0,0.08)", paddingTop: 7 }}>
                      {(interactive.sections || []).flatMap((sec) => sec.rows || []).map((row) => (
                        <button
                          key={row.id}
                          className="btn btn-secondary btn-sm"
                          style={{ justifyContent: "flex-start", fontSize: 11.5, color: "#0369a1" }}
                          onClick={() => handleSimulateInbound(row.title, row.id)}
                        >
                          {row.title}
                        </button>
                      ))}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 10.5,
                      color: "var(--text-muted)",
                      marginTop: 4,
                    }}
                  >
                    <span>{m.sender_name}</span>
                    <span>·</span>
                    <span>{new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    {m.direction === "outbound" && (
                      <CheckCheck
                        size={13}
                        color={m.status === "read" ? "#0ea5e9" : m.status === "failed" ? "#dc2626" : "#64748b"}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          <div style={{ background: "var(--surface)", borderTop: "1px solid var(--border)", padding: "10px 14px", position: "relative" }}>
            {showCanned && (
              <div
                className="card"
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: 14,
                  right: 14,
                  marginBottom: 6,
                  maxHeight: 200,
                  overflowY: "auto",
                  boxShadow: "var(--shadow-md)",
                  zIndex: 10,
                }}
              >
                {canned.map((cm) => (
                  <div
                    key={cm.id}
                    onClick={() => {
                      setDraft(cm.body.replaceAll("{{name}}", selectedChat.contact.name));
                      setShowCanned(false);
                    }}
                    style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", cursor: "pointer" }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                      {cm.shortcut} — {cm.title}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{cm.body}</div>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSend} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowCanned((v) => !v)}
                disabled={!canSendFreeform}
              >
                / Canned
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSelectedTemplateId(templates[0]?.id || "");
                  setShowTemplateModal(true);
                }}
                disabled={selectedChat.contact.blocked}
              >
                <FileText size={13} /> Template
              </button>
              <input
                className="input"
                placeholder={
                  selectedChat.contact.blocked
                    ? "Contact is blocked..."
                    : !sessionOpen
                      ? "24h window expired — send an Approved Template"
                      : "Type a WhatsApp message..."
                }
                value={draft}
                disabled={!canSendFreeform}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (e.target.value === "/") setShowCanned(true);
                }}
              />
              <button className="btn btn-primary" type="submit" disabled={!canSendFreeform}>
                <Send size={14} /> Send
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", placeItems: "center", background: "var(--wa-bg)", color: "var(--text-muted)" }}>
          Select a conversation to view messages
        </div>
      )}

      {/* Right Pane: Contact Inspector & Customer Journey */}
      {selectedChat ? (
        <div className="inbox-inspector">
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            <button
              className={`btn btn-sm ${inspectorTab === "profile" ? "btn-primary" : "btn-secondary"}`}
              style={{ flex: 1 }}
              onClick={() => setInspectorTab("profile")}
            >
              Profile
            </button>
            <button
              className={`btn btn-sm ${inspectorTab === "journey" ? "btn-primary" : "btn-secondary"}`}
              style={{ flex: 1 }}
              onClick={() => setInspectorTab("journey")}
            >
              Journey
            </button>
          </div>

          {inspectorTab === "profile" ? (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
                <div><span style={{ color: "var(--text-muted)" }}>Name:</span> <strong>{selectedChat.contact.name}</strong></div>
                <div><span style={{ color: "var(--text-muted)" }}>Phone:</span> +{selectedChat.contact.phone}</div>
                <div><span style={{ color: "var(--text-muted)" }}>Email:</span> {selectedChat.contact.email || "—"}</div>
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Opted-In:</span>{" "}
                  <span className={`badge ${selectedChat.contact.opted_in ? "badge-green" : "badge-red"}`}>
                    {selectedChat.contact.opted_in ? "Opted In" : "Opted Out"}
                  </span>
                </div>
                <div><span style={{ color: "var(--text-muted)" }}>Source:</span> {selectedChat.contact.source}</div>
              </div>

              <button
                className={`btn btn-sm ${selectedChat.contact.blocked ? "btn-secondary" : "btn-danger"}`}
                style={{ width: "100%", marginTop: 12 }}
                onClick={handleToggleBlock}
              >
                {selectedChat.contact.blocked ? (
                  <><ShieldAlert size={13} /> Unblock Contact</>
                ) : (
                  <><Ban size={13} /> Block Contact</>
                )}
              </button>

              <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "16px 0" }} />

              <h4 style={{ margin: "0 0 8px", fontSize: 13.5 }}>Tags</h4>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {selectedChat.contact.tags.map((t) => (
                  <span
                    key={t}
                    className="badge badge-blue"
                    style={{ cursor: "pointer" }}
                    onClick={() => handleRemoveTag(t)}
                    title="Click to remove tag"
                  >
                    {t} ×
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddTag} style={{ display: "flex", gap: 6 }}>
                <input
                  className="input"
                  style={{ fontSize: 12.5, padding: "5px 8px" }}
                  placeholder="Add tag..."
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                />
                <button className="btn btn-secondary btn-sm" type="submit"><Plus size={13} /></button>
              </form>

              <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "16px 0" }} />

              <h4 style={{ margin: "0 0 8px", fontSize: 13.5 }}>Custom Attributes</h4>
              {Object.keys(selectedChat.contact.attributes || {}).length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No attributes set.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                  {Object.entries(selectedChat.contact.attributes).map(([k, v]) => (
                    <div
                      key={k}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        background: "var(--surface-muted)",
                        padding: "6px 8px",
                        borderRadius: 6,
                      }}
                    >
                      <span style={{ color: "var(--text-muted)" }}>{k}</span>
                      <strong>{String(v)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h4 style={{ margin: 0, fontSize: 13.5 }}>Customer Journey</h4>
              {journeyData.journey.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No events recorded yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {journeyData.journey.map((ev) => (
                    <div key={ev.id} style={{ borderLeft: "2px solid var(--primary)", paddingLeft: 10, fontSize: 12.5 }}>
                      <div style={{ fontWeight: 600 }}>{ev.title}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {new Date(ev.created_at).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <h4 style={{ margin: "8px 0 0", fontSize: 13.5 }}>Campaign History</h4>
              {journeyData.campaignHistory.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>No campaigns sent yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {journeyData.campaignHistory.map((ch) => (
                    <div key={ch.id} style={{ background: "var(--surface-muted)", padding: "7px 9px", borderRadius: 6, fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{ch.campaign_name}</div>
                      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 3 }}>
                        <span className="badge badge-blue">{ch.status}</span>
                        <span style={{ color: "var(--text-muted)" }}>{new Date(ch.updated_at).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="inbox-inspector" />
      )}

      <Modal
        open={showTemplateModal}
        title="Send Approved Template"
        onClose={() => setShowTemplateModal(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setShowTemplateModal(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSendTemplate}>Send Template</button>
          </>
        }
      >
        <div>
          <label className="field-label">Select Template</label>
          <select className="select" value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.category})</option>
            ))}
          </select>
        </div>
        {selectedTemplateId && (
          <div className="wa-phone-preview">
            <div className="wa-preview-card">{templates.find((t) => t.id === selectedTemplateId)?.body}</div>
          </div>
        )}
      </Modal>

      <Modal
        open={simReplyOpen}
        title={`Simulate Incoming Reply from ${selectedChat?.contact?.name || "Customer"}`}
        onClose={() => setSimReplyOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setSimReplyOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={() => handleSimulateInbound()}>Send Simulated Inbound</button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
          Test interactive chatbot replies, opt-out (<code>STOP</code>), or re-open an expired 24h session window.
        </p>
        <div>
          <label className="field-label">Message Text</label>
          <input className="input" value={simReplyText} onChange={(e) => setSimReplyText(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
