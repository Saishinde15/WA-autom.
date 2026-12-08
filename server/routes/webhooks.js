import express from "express";
import { createId, parseJson, logJourneyEvent } from "../db.js";
import {
  dispatchWhatsAppMessage,
  ensureContactAndChat,
  isWithinBusinessHours,
  normalizePhone,
  renderTemplateBody,
} from "../whatsapp.js";
import { runMatchingFlows } from "../flowEngine.js";

function matchesKeywordList(text, csvList) {
  const clean = String(text || "").trim().toUpperCase();
  if (!clean) return false;
  const list = String(csvList || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return list.includes(clean);
}

export function createWebhooksRouter(db, broadcast) {
  const router = express.Router();

  // Meta Cloud API Webhook Verification Challenge
  router.get("/whatsapp", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (mode === "subscribe" && token) {
      const project = db.prepare("SELECT id FROM projects WHERE verify_token = ?").get(String(token));
      if (project) {
        return res.status(200).send(String(challenge || "OK"));
      }
    }
    return res.status(403).json({ error: "Webhook verification failed." });
  });

  // Meta Cloud API Webhook Receiver
  router.post("/whatsapp", async (req, res) => {
    const body = req.body || {};
    const entries = body.entry || [];
    const results = [];

    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const phoneNumberId = value.metadata?.phone_number_id;
        const project =
          (phoneNumberId &&
            db.prepare("SELECT * FROM projects WHERE phone_number_id = ?").get(String(phoneNumberId))) ||
          db.prepare("SELECT * FROM projects ORDER BY created_at ASC LIMIT 1").get();

        if (!project) continue;
        const now = new Date().toISOString();

        db.prepare(
          "INSERT INTO webhook_logs (id, project_id, event_type, payload_json, status, created_at) VALUES (?, ?, ?, ?, 'processed', ?)"
        ).run(createId("wh"), project.id, change.field || "messages", JSON.stringify(value), now);

        for (const st of value.statuses || []) {
          if (st.id && st.status) {
            db.prepare("UPDATE messages SET status = ? WHERE wa_message_id = ?").run(st.status, st.id);
            const msg = db.prepare("SELECT id, chat_id FROM messages WHERE wa_message_id = ?").get(st.id);
            if (msg) {
              const rcp = db.prepare("SELECT id, campaign_id FROM campaign_recipients WHERE message_id = ?").get(msg.id);
              if (rcp) {
                db.prepare("UPDATE campaign_recipients SET status = ?, updated_at = ? WHERE id = ?").run(st.status, now, rcp.id);
                if (st.status === "read") {
                  db.prepare("UPDATE campaigns SET read_count = read_count + 1 WHERE id = ?").run(rcp.campaign_id);
                } else if (st.status === "delivered") {
                  db.prepare("UPDATE campaigns SET delivered_count = delivered_count + 1 WHERE id = ?").run(rcp.campaign_id);
                }
              }
              broadcast?.(project.id, {
                type: "message_status",
                chatId: msg.chat_id,
                messageId: msg.id,
                status: st.status,
              });
            }
          }
        }

        const contactNames = new Map();
        for (const c of value.contacts || []) {
          if (c.wa_id) contactNames.set(c.wa_id, c.profile?.name || "");
        }

        for (const msg of value.messages || []) {
          const from = msg.from;
          const buttonId =
            msg.interactive?.button_reply?.id ||
            msg.interactive?.list_reply?.id ||
            msg.button?.payload ||
            null;
          const text =
            msg.text?.body ||
            msg.interactive?.button_reply?.title ||
            msg.interactive?.list_reply?.title ||
            msg.button?.text ||
            `[${msg.type || "media"}]`;
          const name = contactNames.get(from) || "";
          const out = await processInboundMessage({
            db,
            project,
            from,
            name,
            text,
            buttonId,
            waMessageId: msg.id,
            broadcast,
          });
          results.push(out);
        }
      }
    }

    res.status(200).json({ received: true, processed: results.length });
  });

  // External API Campaign Trigger Endpoint (POST /api/v1/campaign/send)
  router.post("/v1/campaign/send", async (req, res) => {
    const {
      apiKey,
      campaignName,
      destination,
      userName = "",
      source = "api_campaign",
      media = null,
      templateParams = [],
      tags = [],
      attributes = {},
    } = req.body || {};

    if (!apiKey || !campaignName || !destination) {
      return res.status(400).json({ error: "apiKey, campaignName, and destination are required." });
    }

    const keyRow = db
      .prepare("SELECT * FROM api_keys WHERE key_value = ? AND active = 1")
      .get(String(apiKey).trim());
    if (!keyRow) {
      return res.status(401).json({ error: "Invalid or revoked API key." });
    }

    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(keyRow.project_id);
    const campaign = db
      .prepare("SELECT * FROM campaigns WHERE project_id = ? AND name = ? AND kind = 'API' AND status = 'ACTIVE'")
      .get(project.id, campaignName.trim());
    if (!campaign) {
      return res.status(404).json({ error: `Active API campaign "${campaignName}" not found.` });
    }

    const template = db.prepare("SELECT * FROM templates WHERE id = ?").get(campaign.template_id);
    if (!template) return res.status(404).json({ error: "Linked template not found." });

    const { contact, chat } = ensureContactAndChat(db, project.id, {
      phone: destination,
      name: userName,
      source,
    });
    if (contact.blocked) {
      return res.status(403).json({ error: "Destination contact is blocked." });
    }

    // Merge tags & attributes passed in API payload
    const nextTags = Array.from(new Set([...parseJson(contact.tags_json, []), ...(Array.isArray(tags) ? tags : [])]));
    const nextAttrs = { ...parseJson(contact.attributes_json, {}), ...(attributes || {}) };
    db.prepare("UPDATE contacts SET tags_json = ?, attributes_json = ? WHERE id = ?").run(
      JSON.stringify(nextTags),
      JSON.stringify(nextAttrs),
      contact.id
    );
    contact.tags_json = JSON.stringify(nextTags);
    contact.attributes_json = JSON.stringify(nextAttrs);

    // Build numbered mapping from templateParams array
    const mapping = {};
    if (Array.isArray(templateParams)) {
      templateParams.forEach((val, idx) => {
        mapping[String(idx + 1)] = String(val);
      });
    }
    const renderedBody = renderTemplateBody(template, contact, mapping);

    const now = new Date().toISOString();
    const recipientId = createId("rcp");
    db.prepare(
      `INSERT INTO campaign_recipients (id, campaign_id, project_id, contact_id, phone, contact_name, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`
    ).run(recipientId, campaign.id, project.id, contact.id, contact.phone, contact.name, now);

    const result = await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "template",
      body: renderedBody,
      template,
      templateParams: Array.isArray(templateParams) ? templateParams : [],
      media,
      senderName: `API: ${campaign.name}`,
      campaignRecipientId: recipientId,
      broadcast,
    });

    const isFailed = result.message.status === "failed";
    db.prepare(
      `UPDATE campaigns
       SET total_count = total_count + 1,
           sent_count = sent_count + ?,
           delivered_count = delivered_count + ?,
           failed_count = failed_count + ?,
           sent_at = ?
       WHERE id = ?`
    ).run(isFailed ? 0 : 1, !isFailed && project.mode === "sandbox" ? 1 : 0, isFailed ? 1 : 0, now, campaign.id);

    db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(now, keyRow.id);
    logJourneyEvent(db, project.id, contact.id, "api_campaign", `API Campaign sent: ${campaign.name}`);

    res.status(200).json({
      success: !isFailed,
      messageId: result.message.id,
      waMessageId: result.message.wa_message_id,
      recipientId,
      error: result.error,
    });
  });

  // Click Tracking Redirect Endpoint
  router.get("/r/:recipientId", (req, res) => {
    const { recipientId } = req.params;
    const to = req.query.to ? String(req.query.to) : "https://example.com";
    const rcp = db.prepare("SELECT * FROM campaign_recipients WHERE id = ?").get(recipientId);
    if (rcp) {
      const now = new Date().toISOString();
      if (!rcp.clicked_at) {
        db.prepare("UPDATE campaign_recipients SET status = 'clicked', clicked_at = ?, updated_at = ? WHERE id = ?").run(
          now,
          now,
          recipientId
        );
        db.prepare("UPDATE campaigns SET clicked_count = clicked_count + 1 WHERE id = ?").run(rcp.campaign_id);
        logJourneyEvent(db, rcp.project_id, rcp.contact_id, "link_clicked", "Clicked campaign link");
      }
    }
    res.redirect(302, to);
  });

  // Sandbox Simulator Endpoint
  router.post("/projects/:projectId/simulate-inbound", async (req, res) => {
    const { projectId } = req.params;
    const { from, name = "", text, buttonId = null } = req.body || {};
    if (!from || !text) {
      return res.status(400).json({ error: "from (phone) and text are required." });
    }
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    if (!project) return res.status(404).json({ error: "Project not found." });

    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO webhook_logs (id, project_id, event_type, payload_json, status, created_at) VALUES (?, ?, 'sandbox.inbound', ?, 'processed', ?)"
    ).run(createId("wh"), project.id, JSON.stringify({ from, name, text, buttonId }), now);

    const outcome = await processInboundMessage({
      db,
      project,
      from,
      name,
      text,
      buttonId,
      waMessageId: `wamid.sim.in.${createId("m")}`,
      broadcast,
    });

    res.status(201).json(outcome);
  });

  router.get("/projects/:projectId/webhook-logs", (req, res) => {
    const logs = db
      .prepare("SELECT * FROM webhook_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50")
      .all(req.params.projectId);
    res.json({ logs });
  });

  // E-Commerce Event Automation Rules & Webhook
  router.get("/projects/:projectId/ecommerce/rules", (req, res) => {
    const rules = db
      .prepare("SELECT * FROM ecommerce_rules WHERE project_id = ? ORDER BY event_type ASC")
      .all(req.params.projectId)
      .map((r) => ({
        ...r,
        enabled: Boolean(r.enabled),
        variable_mapping: parseJson(r.variable_mapping_json, {}),
      }));
    res.json({ rules });
  });

  router.put("/projects/:projectId/ecommerce/rules/:ruleId", (req, res) => {
    const { projectId, ruleId } = req.params;
    const existing = db.prepare("SELECT * FROM ecommerce_rules WHERE id = ? AND project_id = ?").get(ruleId, projectId);
    if (!existing) return res.status(404).json({ error: "Rule not found." });
    const {
      enabled,
      template_id = existing.template_id,
      variable_mapping,
      tag_to_apply = existing.tag_to_apply,
    } = req.body || {};

    db.prepare(
      "UPDATE ecommerce_rules SET enabled = ?, template_id = ?, variable_mapping_json = ?, tag_to_apply = ? WHERE id = ?"
    ).run(
      enabled !== undefined ? (enabled ? 1 : 0) : existing.enabled,
      template_id,
      variable_mapping !== undefined ? JSON.stringify(variable_mapping) : existing.variable_mapping_json,
      tag_to_apply,
      ruleId
    );
    const updated = db.prepare("SELECT * FROM ecommerce_rules WHERE id = ?").get(ruleId);
    res.json({ rule: { ...updated, enabled: Boolean(updated.enabled), variable_mapping: parseJson(updated.variable_mapping_json, {}) } });
  });

  router.post("/projects/:projectId/ecommerce/webhook", async (req, res) => {
    const { projectId } = req.params;
    const { event_type, phone, name = "", attributes = {} } = req.body || {};
    if (!event_type || !phone) {
      return res.status(400).json({ error: "event_type and phone are required." });
    }
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    const rule = db
      .prepare("SELECT * FROM ecommerce_rules WHERE project_id = ? AND event_type = ? AND enabled = 1")
      .get(projectId, event_type);
    if (!project || !rule) {
      return res.status(404).json({ error: `No enabled e-commerce automation for "${event_type}".` });
    }
    const template = db.prepare("SELECT * FROM templates WHERE id = ?").get(rule.template_id);
    if (!template) return res.status(404).json({ error: "Linked template not found." });

    const { contact, chat } = ensureContactAndChat(db, projectId, {
      phone: normalizePhone(phone),
      name,
      source: `ecommerce:${event_type}`,
    });

    const mergedAttrs = { ...parseJson(contact.attributes_json, {}), ...(attributes || {}) };
    const tags = parseJson(contact.tags_json, []);
    if (rule.tag_to_apply && !tags.includes(rule.tag_to_apply)) tags.push(rule.tag_to_apply);
    db.prepare("UPDATE contacts SET attributes_json = ?, tags_json = ? WHERE id = ?").run(
      JSON.stringify(mergedAttrs),
      JSON.stringify(tags),
      contact.id
    );
    contact.attributes_json = JSON.stringify(mergedAttrs);
    contact.tags_json = JSON.stringify(tags);

    const mapping = parseJson(rule.variable_mapping_json, {});
    const body = renderTemplateBody(template, contact, mapping);
    const result = await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "template",
      body,
      template,
      senderName: `Ecommerce: ${event_type}`,
      broadcast,
    });

    db.prepare("UPDATE ecommerce_rules SET trigger_count = trigger_count + 1 WHERE id = ?").run(rule.id);
    db.prepare(
      "INSERT INTO webhook_logs (id, project_id, event_type, payload_json, status, created_at) VALUES (?, ?, ?, ?, 'processed', ?)"
    ).run(createId("wh"), projectId, `ecommerce.${event_type}`, JSON.stringify({ phone, attributes }), new Date().toISOString());
    logJourneyEvent(db, projectId, contact.id, `ecom_${event_type}`, `E-commerce event: ${event_type}`);

    res.status(201).json({ triggered: true, message: result.message });
  });

  return router;
}

export async function processInboundMessage({
  db,
  project,
  from,
  name,
  text,
  buttonId = null,
  waMessageId,
  broadcast,
}) {
  const { contact, chat, isNewContact, isNewChat } = ensureContactAndChat(db, project.id, {
    phone: from,
    name,
    source: "whatsapp_inbound",
    isInbound: true,
  });

  const existingMsgs = db
    .prepare("SELECT COUNT(*) AS c FROM messages WHERE chat_id = ?")
    .get(chat.id).c;
  const isFirstMessage = isNewContact || isNewChat || existingMsgs === 0;

  const now = new Date().toISOString();
  const msgId = createId("msg");
  db.prepare(
    `INSERT INTO messages (id, project_id, chat_id, contact_id, direction, type, body, template_name, wa_message_id, status, sender_name, metadata_json, created_at)
     VALUES (?, ?, ?, ?, 'inbound', 'text', ?, NULL, ?, 'read', ?, ?, ?)`
  ).run(msgId, project.id, chat.id, contact.id, text, waMessageId, contact.name, JSON.stringify(buttonId ? { buttonId } : {}), now);

  db.prepare(
    "UPDATE chats SET last_message = ?, last_message_at = ?, last_inbound_at = ?, unread_count = unread_count + 1 WHERE id = ?"
  ).run(text.slice(0, 140), now, now, chat.id);

  // Track campaign reply attribution if contact recently received a campaign
  const recentRcp = db
    .prepare(
      "SELECT id, campaign_id FROM campaign_recipients WHERE contact_id = ? AND project_id = ? AND replied_at IS NULL ORDER BY updated_at DESC LIMIT 1"
    )
    .get(contact.id, project.id);
  if (recentRcp) {
    db.prepare("UPDATE campaign_recipients SET status = 'replied', replied_at = ?, updated_at = ? WHERE id = ?").run(
      now,
      now,
      recentRcp.id
    );
    db.prepare("UPDATE campaigns SET replied_count = replied_count + 1 WHERE id = ?").run(recentRcp.campaign_id);
  }

  const savedMsg = db.prepare("SELECT * FROM messages WHERE id = ?").get(msgId);
  broadcast?.(project.id, { type: "new_message", chatId: chat.id, message: savedMsg });

  // 1. Check Opt-Out / Opt-In Keywords
  if (matchesKeywordList(text, project.opt_out_keywords)) {
    db.prepare("UPDATE contacts SET opted_in = 0 WHERE id = ?").run(contact.id);
    contact.opted_in = 0;
    logJourneyEvent(db, project.id, contact.id, "opted_out", `Opted out via "${text}"`);
    broadcast?.(project.id, { type: "contact_updated", contactId: contact.id, opted_in: false });
    if (project.opt_out_reply) {
      await dispatchWhatsAppMessage({
        db,
        project,
        chat,
        contact,
        type: "text",
        body: project.opt_out_reply,
        senderName: "Opt-Out Automation",
        broadcast,
      });
    }
    return { contactId: contact.id, chatId: chat.id, message: savedMsg, optStatusChanged: "opted_out", flowOutcome: { executed: [] } };
  }

  if (matchesKeywordList(text, project.opt_in_keywords)) {
    db.prepare("UPDATE contacts SET opted_in = 1 WHERE id = ?").run(contact.id);
    contact.opted_in = 1;
    logJourneyEvent(db, project.id, contact.id, "opted_in", `Opted in via "${text}"`);
    broadcast?.(project.id, { type: "contact_updated", contactId: contact.id, opted_in: true });
    if (project.opt_in_reply) {
      await dispatchWhatsAppMessage({
        db,
        project,
        chat,
        contact,
        type: "text",
        body: project.opt_in_reply,
        senderName: "Opt-In Automation",
        broadcast,
      });
    }
    return { contactId: contact.id, chatId: chat.id, message: savedMsg, optStatusChanged: "opted_in", flowOutcome: { executed: [] } };
  }

  // 2. Welcome message on first contact if configured
  if (isFirstMessage && project.welcome_message) {
    await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "text",
      body: project.welcome_message.replaceAll("{{name}}", contact.name || "there"),
      senderName: "Welcome Auto-Reply",
      broadcast,
    });
  }

  // 3. Run Automation Flows
  const flowOutcome = await runMatchingFlows({
    db,
    project,
    chat,
    contact,
    messageText: text,
    buttonId,
    isFirstMessage,
    broadcast,
  });

  // 4. Off-hours auto-reply if enabled, outside hours, and no flow replied
  if (project.off_hours_enabled && !isWithinBusinessHours(project) && flowOutcome.executed.length === 0 && chat.status !== "intervened") {
    await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "text",
      body: project.off_hours_message,
      senderName: "Off-Hours Auto-Reply",
      broadcast,
    });
  }

  return {
    contactId: contact.id,
    chatId: chat.id,
    message: savedMsg,
    flowOutcome,
  };
}
