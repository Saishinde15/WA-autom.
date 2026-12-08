import express from "express";
import { createId, parseJson } from "../db.js";
import { dispatchWhatsAppMessage, ensureContactAndChat, renderTemplateBody, resolveField, normalizePhone } from "../whatsapp.js";
import { resolveAudienceContacts } from "./contacts.js";
import { executeCampaignBlast } from "../scheduler.js";

export function createCampaignsRouter(db, broadcast) {
  const router = express.Router({ mergeParams: true });

  router.get("/", (req, res) => {
    const { projectId } = req.params;
    const campaigns = db
      .prepare("SELECT * FROM campaigns WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map((c) => {
        const tpl = db.prepare("SELECT name, category FROM templates WHERE id = ?").get(c.template_id);
        return {
          ...c,
          template_name: tpl?.name || "Unknown",
          template_category: tpl?.category || "MARKETING",
          variable_mapping: parseJson(c.variable_mapping_json, {}),
        };
      });
    res.json({ campaigns });
  });

  router.post("/test", async (req, res) => {
    const { projectId } = req.params;
    const { phone, template_id, variable_mapping = {} } = req.body || {};
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone || !template_id) {
      return res.status(400).json({ error: "Test phone number and template_id are required." });
    }
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    const template = db.prepare("SELECT * FROM templates WHERE id = ? AND project_id = ?").get(template_id, projectId);
    if (!project || !template) return res.status(404).json({ error: "Project or template not found." });

    const { contact, chat } = ensureContactAndChat(db, projectId, {
      phone: cleanPhone,
      name: `Test (${cleanPhone})`,
      source: "test_send",
    });
    const renderedBody = renderTemplateBody(template, contact, variable_mapping);
    const paramKeys = Object.keys(variable_mapping).sort((a, b) => Number(a) - Number(b));
    const templateParams = paramKeys.map((k) => resolveField(contact, variable_mapping[k]));

    const result = await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "template",
      body: renderedBody,
      template,
      templateParams,
      senderName: "Campaign Test",
      broadcast,
    });
    res.json({ ok: true, message: result.message, error: result.error });
  });

  router.post("/", async (req, res) => {
    const { projectId } = req.params;
    const {
      name,
      kind = "BROADCAST",
      template_id,
      audience_type = "all",
      audience_value = "",
      variable_mapping = {},
      send_now = true,
      scheduled_at = null,
    } = req.body || {};

    if (!name || !template_id) {
      return res.status(400).json({ error: "Campaign name and template_id are required." });
    }

    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    const template = db.prepare("SELECT * FROM templates WHERE id = ? AND project_id = ?").get(template_id, projectId);
    if (!project || !template) {
      return res.status(404).json({ error: "Project or template not found." });
    }

    const id = createId("cmp");
    const now = new Date().toISOString();

    if (kind === "API") {
      db.prepare(
        `INSERT INTO campaigns (id, project_id, name, kind, template_id, audience_type, audience_value, variable_mapping_json, status, created_at, sent_at)
         VALUES (?, ?, ?, 'API', ?, 'api', '', ?, 'ACTIVE', ?, ?)`
      ).run(id, projectId, name.trim(), template_id, JSON.stringify(variable_mapping), now, now);

      const created = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id);
      return res.status(201).json({
        campaign: { ...created, template_name: template.name, variable_mapping },
      });
    }

    const targets = resolveAudienceContacts(db, projectId, audience_type, audience_value);
    const isScheduled = Boolean(scheduled_at && !send_now);
    const initialStatus = isScheduled ? "SCHEDULED" : send_now ? "SENDING" : "DRAFT";

    db.prepare(
      `INSERT INTO campaigns (id, project_id, name, kind, template_id, audience_type, audience_value, variable_mapping_json, status, scheduled_at, total_count, created_at)
       VALUES (?, ?, ?, 'BROADCAST', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId,
      name.trim(),
      template_id,
      audience_type,
      typeof audience_value === "string" ? audience_value : JSON.stringify(audience_value),
      JSON.stringify(variable_mapping),
      initialStatus,
      scheduled_at || null,
      targets.length,
      now
    );

    let campaignRow = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id);
    if (send_now && !isScheduled) {
      campaignRow = await executeCampaignBlast({
        db,
        campaign: campaignRow,
        project,
        template,
        targets,
        variableMapping: variable_mapping,
        broadcast,
      });
    }

    res.status(201).json({
      campaign: {
        ...campaignRow,
        template_name: template.name,
        variable_mapping,
      },
    });
  });

  router.get("/:campaignId/recipients", (req, res) => {
    const { projectId, campaignId } = req.params;
    const recipients = db
      .prepare("SELECT * FROM campaign_recipients WHERE project_id = ? AND campaign_id = ? ORDER BY updated_at DESC")
      .all(projectId, campaignId);
    res.json({ recipients });
  });

  // Retargeting campaign on a sub-audience
  router.post("/:campaignId/retarget", async (req, res) => {
    const { projectId, campaignId } = req.params;
    const { filter = "delivered_not_read", name, template_id, variable_mapping = {} } = req.body || {};
    const parent = db.prepare("SELECT * FROM campaigns WHERE id = ? AND project_id = ?").get(campaignId, projectId);
    if (!parent) return res.status(404).json({ error: "Campaign not found." });

    const recipients = db
      .prepare("SELECT * FROM campaign_recipients WHERE campaign_id = ? AND project_id = ?")
      .all(campaignId, projectId);

    const matched = recipients.filter((r) => {
      if (filter === "delivered_not_read") return r.status === "delivered" || r.status === "sent";
      if (filter === "read_not_clicked") return r.status === "read" && !r.clicked_at;
      if (filter === "clicked") return Boolean(r.clicked_at) || r.status === "clicked";
      if (filter === "failed") return r.status === "failed";
      return true;
    });

    const contactIds = Array.from(new Set(matched.map((r) => r.contact_id)));
    const targets = resolveAudienceContacts(db, projectId, "ids", contactIds);
    const tplId = template_id || parent.template_id;
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    const template = db.prepare("SELECT * FROM templates WHERE id = ?").get(tplId);
    if (!template) return res.status(404).json({ error: "Template not found." });

    const newId = createId("cmp");
    const now = new Date().toISOString();
    const mapping = Object.keys(variable_mapping).length > 0 ? variable_mapping : parseJson(parent.variable_mapping_json, {});
    const campName = (name || `${parent.name} (${filter.replaceAll("_", " ")})`).trim();

    db.prepare(
      `INSERT INTO campaigns (id, project_id, name, kind, template_id, audience_type, audience_value, variable_mapping_json, status, total_count, created_at)
       VALUES (?, ?, ?, 'BROADCAST', ?, 'retarget', ?, ?, 'SENDING', ?, ?)`
    ).run(newId, projectId, campName, tplId, `${campaignId}:${filter}`, JSON.stringify(mapping), targets.length, now);

    const created = await executeCampaignBlast({
      db,
      campaign: db.prepare("SELECT * FROM campaigns WHERE id = ?").get(newId),
      project,
      template,
      targets,
      variableMapping: mapping,
      broadcast,
    });

    res.status(201).json({ campaign: { ...created, template_name: template.name } });
  });

  // Sandbox helper to simulate read/click outcomes on a campaign
  router.post("/:campaignId/simulate-engagement", (req, res) => {
    const { projectId, campaignId } = req.params;
    const { status = "read" } = req.body || {};
    const now = new Date().toISOString();
    const recipients = db
      .prepare("SELECT * FROM campaign_recipients WHERE campaign_id = ? AND project_id = ? AND status != 'failed'")
      .all(campaignId, projectId);

    for (const r of recipients) {
      if (status === "read") {
        db.prepare("UPDATE campaign_recipients SET status = 'read', updated_at = ? WHERE id = ?").run(now, r.id);
        if (r.message_id) db.prepare("UPDATE messages SET status = 'read' WHERE id = ?").run(r.message_id);
      } else if (status === "clicked") {
        db.prepare("UPDATE campaign_recipients SET status = 'clicked', clicked_at = ?, updated_at = ? WHERE id = ?").run(now, now, r.id);
      }
    }

    const readCnt = db
      .prepare("SELECT COUNT(*) AS c FROM campaign_recipients WHERE campaign_id = ? AND status IN ('read', 'clicked', 'replied')")
      .get(campaignId).c;
    const clickCnt = db
      .prepare("SELECT COUNT(*) AS c FROM campaign_recipients WHERE campaign_id = ? AND clicked_at IS NOT NULL")
      .get(campaignId).c;
    db.prepare("UPDATE campaigns SET read_count = ?, clicked_count = ? WHERE id = ?").run(readCnt, clickCnt, campaignId);

    res.json({ updated: recipients.length, read_count: readCnt, clicked_count: clickCnt });
  });

  router.delete("/:campaignId", (req, res) => {
    db.prepare("DELETE FROM campaign_recipients WHERE campaign_id = ? AND project_id = ?").run(req.params.campaignId, req.params.projectId);
    const info = db
      .prepare("DELETE FROM campaigns WHERE id = ? AND project_id = ?")
      .run(req.params.campaignId, req.params.projectId);
    if (info.changes === 0) return res.status(404).json({ error: "Campaign not found." });
    res.json({ deleted: true });
  });

  return router;
}
