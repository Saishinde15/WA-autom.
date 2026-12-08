import { createId, parseJson, logJourneyEvent } from "./db.js";

export function normalizePhone(phone) {
  return String(phone || "").replace(/[^\d]/g, "");
}

export function resolveField(contact, entry, flowVars = {}) {
  const field = typeof entry === "object" && entry !== null ? entry.field : entry;
  const fallback = typeof entry === "object" && entry !== null ? entry.fallback || "" : "";

  if (!field) return fallback;
  let val = "";
  if (field === "name") val = contact.name || "";
  else if (field === "phone") val = contact.phone || "";
  else if (field === "email") val = contact.email || "";
  else if (field.startsWith("attr.")) {
    const key = field.slice(5);
    const attrs = parseJson(contact.attributes_json, {});
    val = attrs[key] !== undefined && attrs[key] !== null ? String(attrs[key]) : "";
  } else if (field.startsWith("flow.")) {
    const key = field.slice(5);
    val = flowVars[key] !== undefined && flowVars[key] !== null ? String(flowVars[key]) : "";
  } else {
    val = String(field);
  }
  return val || fallback;
}

export function renderTemplateBody(template, contact, variableMapping = {}) {
  let text = template.body || "";
  const matches = [...text.matchAll(/\{\{(\d+)\}\}/g)];
  for (const m of matches) {
    const idx = m[1];
    const entry = variableMapping[idx] ?? variableMapping[String(idx)];
    const val = entry !== undefined ? resolveField(contact, entry) : "";
    text = text.replaceAll(`{{${idx}}}`, val || `[var ${idx}]`);
  }
  return text;
}

export function getDeepValue(obj, pathStr) {
  if (!obj || !pathStr) return "";
  return pathStr.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj) ?? "";
}

export function interpolateText(text, contact, flowVars = {}) {
  const attrs = parseJson(contact.attributes_json, {});
  return String(text || "")
    .replaceAll("{{name}}", contact.name || "there")
    .replaceAll("{{phone}}", contact.phone || "")
    .replaceAll("{{email}}", contact.email || "")
    .replace(/\{\{attr\.([a-zA-Z0-9_]+)\}\}/g, (_, k) =>
      attrs[k] !== undefined ? String(attrs[k]) : ""
    )
    .replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (match, pathStr) => {
      if (pathStr.startsWith("flow.")) {
        const v = getDeepValue(flowVars, pathStr.slice(5));
        return v !== "" ? String(v) : "";
      }
      if (pathStr.startsWith("api.")) {
        const v = getDeepValue(flowVars.api, pathStr.slice(4));
        return v !== "" ? String(v) : "";
      }
      return match;
    });
}

export function isSessionWindowOpen(chat, nowMs = Date.now()) {
  if (!chat?.last_inbound_at) return false;
  const diff = nowMs - new Date(chat.last_inbound_at).getTime();
  return diff <= 24 * 60 * 60 * 1000;
}

export function isWithinBusinessHours(project, date = new Date()) {
  if (!project?.off_hours_enabled) return true;
  const cfg = parseJson(project.business_hours_json, { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] });
  const day = date.getDay(); // 0=Sun..6=Sat
  if (Array.isArray(cfg.days) && !cfg.days.includes(day)) return false;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const current = `${hh}:${mm}`;
  return current >= (cfg.start || "09:00") && current <= (cfg.end || "18:00");
}

export async function dispatchWhatsAppMessage({
  db,
  project,
  chat,
  contact,
  type = "text",
  body,
  template = null,
  templateParams = [],
  interactive = null,
  media = null,
  senderName = "Agent",
  campaignRecipientId = null,
  broadcast,
}) {
  const now = new Date().toISOString();
  let waMessageId = `wamid.sim.${createId("msg")}`;
  let deliveryStatus = "sent";
  let deliveryError = null;

  if (contact.blocked) {
    deliveryStatus = "failed";
    deliveryError = "Contact is blocked";
  } else if (project.mode === "live" && project.access_token && project.phone_number_id) {
    const endpoint = `https://graph.facebook.com/${project.api_version || "v21.0"}/${project.phone_number_id}/messages`;
    let payload;
    if (type === "template" && template) {
      payload = {
        messaging_product: "whatsapp",
        to: normalizePhone(contact.phone),
        type: "template",
        template: {
          name: template.name,
          language: { code: template.language || "en_US" },
          ...(templateParams.length > 0
            ? {
                components: [
                  {
                    type: "body",
                    parameters: templateParams.map((p) => ({ type: "text", text: String(p) })),
                  },
                ],
              }
            : {}),
        },
      };
    } else if (type === "interactive" && interactive) {
      payload = {
        messaging_product: "whatsapp",
        to: normalizePhone(contact.phone),
        type: "interactive",
        interactive:
          interactive.kind === "list"
            ? {
                type: "list",
                body: { text: body },
                action: {
                  button: interactive.buttonText || "Choose option",
                  sections: interactive.sections || [],
                },
              }
            : {
                type: "button",
                body: { text: body },
                action: {
                  buttons: (interactive.buttons || []).slice(0, 3).map((b) => ({
                    type: "reply",
                    reply: { id: b.id, title: String(b.title).slice(0, 20) },
                  })),
                },
              },
      };
    } else if (type === "media" && media?.url) {
      const mediaKind = media.mediaType || "image";
      payload = {
        messaging_product: "whatsapp",
        to: normalizePhone(contact.phone),
        type: mediaKind,
        [mediaKind]: { link: media.url, ...(body ? { caption: body } : {}) },
      };
    } else {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: normalizePhone(contact.phone),
        type: "text",
        text: { preview_url: false, body },
      };
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${project.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        deliveryStatus = "failed";
        deliveryError = data?.error?.message || `Meta API HTTP ${res.status}`;
      } else {
        waMessageId = data?.messages?.[0]?.id || waMessageId;
        deliveryStatus = "sent";
      }
    } catch (err) {
      deliveryStatus = "failed";
      deliveryError = err.message || "Network error calling Meta Cloud API";
    }
  }

  const msgId = createId("msg");
  const metadata = {
    mode: project.mode,
    ...(deliveryError ? { error: deliveryError } : {}),
    ...(interactive ? { interactive } : {}),
    ...(media ? { media } : {}),
    ...(campaignRecipientId ? { campaignRecipientId } : {}),
  };

  db.prepare(
    `INSERT INTO messages (id, project_id, chat_id, contact_id, direction, type, body, template_name, wa_message_id, status, sender_name, metadata_json, created_at)
     VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msgId,
    project.id,
    chat.id,
    contact.id,
    type,
    body,
    template?.name || null,
    waMessageId,
    deliveryStatus,
    senderName,
    JSON.stringify(metadata),
    now
  );

  const preview = type === "template" && template ? `Template: ${template.name}` : body;
  db.prepare("UPDATE chats SET last_message = ?, last_message_at = ? WHERE id = ?").run(
    preview.slice(0, 140),
    now,
    chat.id
  );

  if (campaignRecipientId) {
    db.prepare(
      "UPDATE campaign_recipients SET message_id = ?, status = ?, error_reason = ?, updated_at = ? WHERE id = ?"
    ).run(msgId, deliveryStatus === "failed" ? "failed" : "sent", deliveryError, now, campaignRecipientId);
  }

  const saved = db.prepare("SELECT * FROM messages WHERE id = ?").get(msgId);
  if (broadcast) {
    broadcast(project.id, { type: "new_message", chatId: chat.id, message: saved });
  }

  if (project.mode === "sandbox" && deliveryStatus === "sent") {
    setTimeout(() => {
      try {
        db.prepare("UPDATE messages SET status = 'delivered' WHERE id = ?").run(msgId);
        if (campaignRecipientId) {
          db.prepare("UPDATE campaign_recipients SET status = 'delivered', updated_at = ? WHERE id = ? AND status = 'sent'").run(
            new Date().toISOString(),
            campaignRecipientId
          );
        }
        if (broadcast) {
          broadcast(project.id, { type: "message_status", chatId: chat.id, messageId: msgId, status: "delivered" });
        }
      } catch {
        // Ignore if DB closed during tests
      }
    }, 450);
  }

  return { message: saved, error: deliveryError };
}

export function ensureContactAndChat(db, projectId, { phone, name = "", source = "whatsapp_inbound", isInbound = false }) {
  const cleanPhone = normalizePhone(phone);
  let contact = db
    .prepare("SELECT * FROM contacts WHERE project_id = ? AND phone = ?")
    .get(projectId, cleanPhone);

  const now = new Date().toISOString();
  let isNewContact = false;
  if (!contact) {
    isNewContact = true;
    const contactId = createId("cnt");
    db.prepare(
      `INSERT INTO contacts (id, project_id, name, phone, email, opted_in, blocked, tags_json, attributes_json, source, created_at)
       VALUES (?, ?, ?, ?, '', 1, 0, '[]', '{}', ?, ?)`
    ).run(contactId, projectId, name || `+${cleanPhone}`, cleanPhone, source, now);
    contact = db.prepare("SELECT * FROM contacts WHERE id = ?").get(contactId);
    logJourneyEvent(db, projectId, contactId, "contact_created", `Contact joined via ${source}`);
  } else if (name && contact.name.startsWith("+")) {
    db.prepare("UPDATE contacts SET name = ? WHERE id = ?").run(name, contact.id);
    contact = db.prepare("SELECT * FROM contacts WHERE id = ?").get(contact.id);
  }

  let chat = db
    .prepare("SELECT * FROM chats WHERE project_id = ? AND contact_id = ?")
    .get(projectId, contact.id);
  let isNewChat = false;
  if (!chat) {
    isNewChat = true;
    const chatId = createId("cht");
    db.prepare(
      `INSERT INTO chats (id, project_id, contact_id, status, assigned_agent_id, locked_by_agent_id, unread_count, last_message, last_message_at, last_inbound_at)
       VALUES (?, ?, ?, 'active', NULL, NULL, 0, '', ?, ?)`
    ).run(chatId, projectId, contact.id, now, isInbound ? now : null);
    chat = db.prepare("SELECT * FROM chats WHERE id = ?").get(chatId);
  } else {
    if (chat.status === "closed" && isInbound) {
      db.prepare("UPDATE chats SET status = 'active' WHERE id = ?").run(chat.id);
    }
    if (isInbound) {
      db.prepare("UPDATE chats SET last_inbound_at = ? WHERE id = ?").run(now, chat.id);
    }
    chat = db.prepare("SELECT * FROM chats WHERE id = ?").get(chat.id);
  }

  return { contact, chat, isNewContact, isNewChat };
}
