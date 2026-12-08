import express from "express";
import { createId, parseJson, logJourneyEvent } from "../db.js";
import { dispatchWhatsAppMessage, ensureContactAndChat, interpolateText, isSessionWindowOpen } from "../whatsapp.js";
import { formatContact } from "./contacts.js";

export function createChatsRouter(db, broadcast) {
  const router = express.Router({ mergeParams: true });

  router.get("/", (req, res) => {
    const { projectId } = req.params;
    const { status = "", q = "", agentId = "" } = req.query;

    const chats = db
      .prepare("SELECT * FROM chats WHERE project_id = ? ORDER BY last_message_at DESC")
      .all(projectId);
    const users = db.prepare("SELECT id, name FROM users").all();
    const userMap = new Map(users.map((u) => [u.id, u.name]));

    let enriched = chats
      .map((chat) => {
        const contactRow = db.prepare("SELECT * FROM contacts WHERE id = ?").get(chat.contact_id);
        if (!contactRow) return null;
        return {
          ...chat,
          sessionWindowOpen: isSessionWindowOpen(chat),
          assigned_agent_name: chat.assigned_agent_id ? userMap.get(chat.assigned_agent_id) || null : null,
          contact: formatContact(contactRow),
        };
      })
      .filter(Boolean);

    if (status === "history") {
      enriched = enriched.filter((c) => !c.sessionWindowOpen);
    } else if (status && status !== "all") {
      enriched = enriched.filter((c) => c.status === status);
    }

    if (agentId) {
      enriched = enriched.filter((c) => c.assigned_agent_id === agentId);
    }

    if (q) {
      const needle = String(q).toLowerCase();
      enriched = enriched.filter(
        (c) =>
          c.contact.name.toLowerCase().includes(needle) ||
          c.contact.phone.includes(needle) ||
          c.last_message.toLowerCase().includes(needle)
      );
    }

    res.json({ chats: enriched });
  });

  router.post("/open", (req, res) => {
    const { projectId } = req.params;
    const { phone, name = "" } = req.body || {};
    if (!phone) return res.status(400).json({ error: "Phone is required." });
    const { contact, chat } = ensureContactAndChat(db, projectId, { phone, name, source: "manual" });
    res.json({
      chat: {
        ...chat,
        sessionWindowOpen: isSessionWindowOpen(chat),
        contact: formatContact(contact),
      },
    });
  });

  router.get("/:chatId/messages", (req, res) => {
    const { projectId, chatId } = req.params;
    const chat = db.prepare("SELECT * FROM chats WHERE id = ? AND project_id = ?").get(chatId, projectId);
    if (!chat) return res.status(404).json({ error: "Chat not found." });

    db.prepare("UPDATE chats SET unread_count = 0 WHERE id = ?").run(chatId);
    const messages = db
      .prepare("SELECT * FROM messages WHERE chat_id = ? AND project_id = ? ORDER BY created_at ASC")
      .all(chatId, projectId)
      .map((m) => ({ ...m, metadata: parseJson(m.metadata_json, {}) }));

    res.json({ messages, sessionWindowOpen: isSessionWindowOpen(chat) });
  });

  router.post("/:chatId/messages", async (req, res) => {
    const { projectId, chatId } = req.params;
    const {
      type = "text",
      body = "",
      templateId = null,
      media = null,
      senderName = "Agent",
      agentId = null,
    } = req.body || {};

    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    const chat = db.prepare("SELECT * FROM chats WHERE id = ? AND project_id = ?").get(chatId, projectId);
    if (!project || !chat) return res.status(404).json({ error: "Chat or project not found." });

    const contact = db.prepare("SELECT * FROM contacts WHERE id = ?").get(chat.contact_id);
    if (!contact) return res.status(404).json({ error: "Contact not found." });
    if (contact.blocked) return res.status(403).json({ error: "Contact is blocked. Unblock to message." });

    // Enforce WhatsApp 24-hour session window for non-template replies
    if (type !== "template" && !isSessionWindowOpen(chat)) {
      return res.status(400).json({
        error: "24-hour customer session window has expired. Send an Approved Template message to re-open.",
        code: "SESSION_WINDOW_EXPIRED",
      });
    }

    let template = null;
    let finalBody = body;
    if (type === "template" && templateId) {
      template = db.prepare("SELECT * FROM templates WHERE id = ? AND project_id = ?").get(templateId, projectId);
      if (!template) return res.status(404).json({ error: "Template not found." });
      finalBody = finalBody || interpolateText(template.body, contact);
    }

    if (!finalBody.trim() && type !== "media") {
      return res.status(400).json({ error: "Message body cannot be empty." });
    }

    if ((chat.status === "active" || chat.status === "requesting") && agentId) {
      db.prepare("UPDATE chats SET status = 'intervened', assigned_agent_id = ?, locked_by_agent_id = ? WHERE id = ?").run(
        agentId,
        agentId,
        chatId
      );
      logJourneyEvent(db, projectId, contact.id, "intervened", `Agent ${senderName} intervened`);
      broadcast?.(projectId, { type: "chat_status_update", chatId, status: "intervened", agentId });
    }

    const result = await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type,
      body: finalBody || `[${media?.mediaType || "media"}]`,
      template,
      media,
      senderName,
      broadcast,
    });

    res.status(201).json(result);
  });

  // Status update (active / requesting / intervened / closed)
  router.post("/:chatId/status", (req, res) => {
    const { projectId, chatId } = req.params;
    const { status, agentId = null } = req.body || {};
    if (!["active", "requesting", "intervened", "closed"].includes(status)) {
      return res.status(400).json({ error: "Invalid chat status." });
    }
    const chat = db.prepare("SELECT * FROM chats WHERE id = ? AND project_id = ?").get(chatId, projectId);
    if (!chat) return res.status(404).json({ error: "Chat not found." });

    const lockOwner = status === "intervened" ? agentId : null;
    const assigned = status === "closed" ? chat.assigned_agent_id : agentId || chat.assigned_agent_id;
    db.prepare(
      "UPDATE chats SET status = ?, assigned_agent_id = ?, locked_by_agent_id = ? WHERE id = ?"
    ).run(status, assigned, lockOwner, chatId);

    logJourneyEvent(db, projectId, chat.contact_id, `status_${status}`, `Chat moved to ${status}`);
    const updated = db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId);
    broadcast?.(projectId, { type: "chat_status_update", chatId, status, agentId: assigned });
    res.json({ chat: updated });
  });

  // Transfer / Assign Chat to Agent
  router.post("/:chatId/assign", (req, res) => {
    const { projectId, chatId } = req.params;
    const { agentId } = req.body || {};
    const chat = db.prepare("SELECT * FROM chats WHERE id = ? AND project_id = ?").get(chatId, projectId);
    if (!chat) return res.status(404).json({ error: "Chat not found." });

    const agent = agentId ? db.prepare("SELECT id, name FROM users WHERE id = ?").get(agentId) : null;
    db.prepare(
      "UPDATE chats SET assigned_agent_id = ?, locked_by_agent_id = ?, status = CASE WHEN status = 'closed' THEN 'intervened' ELSE status END WHERE id = ?"
    ).run(agent?.id || null, agent?.id || null, chatId);

    logJourneyEvent(
      db,
      projectId,
      chat.contact_id,
      "agent_assigned",
      agent ? `Transferred chat to ${agent.name}` : "Unassigned chat"
    );
    const updated = db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId);
    broadcast?.(projectId, { type: "chat_status_update", chatId, agentId: agent?.id || null });
    res.json({ chat: updated });
  });

  // Canned messages
  router.get("/canned/list", (req, res) => {
    const items = db
      .prepare("SELECT * FROM canned_messages WHERE project_id = ? ORDER BY shortcut ASC")
      .all(req.params.projectId);
    res.json({ cannedMessages: items });
  });

  router.post("/canned", (req, res) => {
    const { projectId } = req.params;
    const { shortcut, title, body } = req.body || {};
    if (!shortcut || !title || !body) {
      return res.status(400).json({ error: "shortcut, title, and body are required." });
    }
    const cleanShortcut = shortcut.startsWith("/") ? shortcut.trim() : `/${shortcut.trim()}`;
    const id = createId("can");
    db.prepare("INSERT INTO canned_messages (id, project_id, shortcut, title, body) VALUES (?, ?, ?, ?, ?)").run(
      id,
      projectId,
      cleanShortcut,
      title.trim(),
      body.trim()
    );
    const created = db.prepare("SELECT * FROM canned_messages WHERE id = ?").get(id);
    res.status(201).json({ cannedMessage: created });
  });

  router.delete("/canned/:id", (req, res) => {
    const info = db
      .prepare("DELETE FROM canned_messages WHERE id = ? AND project_id = ?")
      .run(req.params.id, req.params.projectId);
    if (info.changes === 0) return res.status(404).json({ error: "Canned message not found." });
    res.json({ deleted: true });
  });

  return router;
}
