import express from "express";
import crypto from "node:crypto";
import { createId, parseJson } from "../db.js";

function formatProject(p) {
  if (!p) return null;
  const { access_token, ...rest } = p;
  return {
    ...rest,
    off_hours_enabled: Boolean(p.off_hours_enabled),
    business_hours: parseJson(p.business_hours_json, { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] }),
    profile: parseJson(p.profile_json, {}),
    has_access_token: Boolean(access_token),
  };
}

export function createProjectsRouter(db) {
  const router = express.Router();

  router.get("/", (_req, res) => {
    const projects = db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all().map(formatProject);
    res.json({ projects });
  });

  router.post("/", (req, res) => {
    const { name, business_name, display_phone, phone_number_id = "", waba_id = "", mode = "sandbox" } = req.body || {};
    if (!name || !display_phone) {
      return res.status(400).json({ error: "Project name and display_phone are required." });
    }
    const id = createId("prj");
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO projects (id, name, business_name, display_phone, phone_number_id, waba_id, access_token, verify_token, api_version, mode, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '', ?, 'v21.0', ?, 'CONNECTED', ?)`
    ).run(id, name.trim(), (business_name || name).trim(), display_phone.trim(), phone_number_id, waba_id, `wa_verify_${createId("tok")}`, mode, now);

    db.prepare(
      "INSERT INTO api_keys (id, project_id, name, key_value, active, created_at) VALUES (?, ?, 'Default Key', ?, 1, ?)"
    ).run(createId("key"), id, `wa_${crypto.randomBytes(12).toString("hex")}`, now);

    const project = formatProject(db.prepare("SELECT * FROM projects WHERE id = ?").get(id));
    res.status(201).json({ project });
  });

  router.put("/:projectId", (req, res) => {
    const { projectId } = req.params;
    const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    if (!existing) return res.status(404).json({ error: "Project not found." });

    const {
      name = existing.name,
      business_name = existing.business_name,
      display_phone = existing.display_phone,
      phone_number_id = existing.phone_number_id,
      waba_id = existing.waba_id,
      access_token,
      verify_token = existing.verify_token,
      api_version = existing.api_version,
      mode = existing.mode,
      quality_rating = existing.quality_rating,
      messaging_tier = existing.messaging_tier,
      opt_out_keywords = existing.opt_out_keywords,
      opt_out_reply = existing.opt_out_reply,
      opt_in_keywords = existing.opt_in_keywords,
      opt_in_reply = existing.opt_in_reply,
      welcome_message = existing.welcome_message,
      off_hours_enabled,
      business_hours,
      off_hours_message = existing.off_hours_message,
      profile,
    } = req.body || {};

    const nextToken = access_token !== undefined ? access_token : existing.access_token;
    const nextOffHours = off_hours_enabled !== undefined ? (off_hours_enabled ? 1 : 0) : existing.off_hours_enabled;
    const nextBizHours = business_hours !== undefined ? JSON.stringify(business_hours) : existing.business_hours_json;
    const nextProfile = profile !== undefined ? JSON.stringify(profile) : existing.profile_json;

    db.prepare(
      `UPDATE projects
       SET name = ?, business_name = ?, display_phone = ?, phone_number_id = ?, waba_id = ?, access_token = ?, verify_token = ?, api_version = ?, mode = ?,
           quality_rating = ?, messaging_tier = ?, opt_out_keywords = ?, opt_out_reply = ?, opt_in_keywords = ?, opt_in_reply = ?,
           welcome_message = ?, off_hours_enabled = ?, business_hours_json = ?, off_hours_message = ?, profile_json = ?
       WHERE id = ?`
    ).run(
      name,
      business_name,
      display_phone,
      phone_number_id,
      waba_id,
      nextToken,
      verify_token,
      api_version,
      mode,
      quality_rating,
      Number(messaging_tier) || 1000,
      opt_out_keywords,
      opt_out_reply,
      opt_in_keywords,
      opt_in_reply,
      welcome_message,
      nextOffHours,
      nextBizHours,
      off_hours_message,
      nextProfile,
      projectId
    );

    const updated = formatProject(db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId));
    res.json({ project: updated });
  });

  // API Keys for External API Campaigns
  router.get("/:projectId/api-keys", (req, res) => {
    const keys = db
      .prepare("SELECT * FROM api_keys WHERE project_id = ? ORDER BY created_at DESC")
      .all(req.params.projectId)
      .map((k) => ({ ...k, active: Boolean(k.active) }));
    res.json({ apiKeys: keys });
  });

  router.post("/:projectId/api-keys", (req, res) => {
    const { projectId } = req.params;
    const { name = "API Key" } = req.body || {};
    const id = createId("key");
    const keyValue = `wa_${crypto.randomBytes(14).toString("hex")}`;
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO api_keys (id, project_id, name, key_value, active, created_at) VALUES (?, ?, ?, ?, 1, ?)"
    ).run(id, projectId, name.trim(), keyValue, now);
    const created = db.prepare("SELECT * FROM api_keys WHERE id = ?").get(id);
    res.status(201).json({ apiKey: { ...created, active: true } });
  });

  router.delete("/:projectId/api-keys/:keyId", (req, res) => {
    const info = db
      .prepare("DELETE FROM api_keys WHERE id = ? AND project_id = ?")
      .run(req.params.keyId, req.params.projectId);
    if (info.changes === 0) return res.status(404).json({ error: "API key not found." });
    res.json({ deleted: true });
  });

  // Agent Analytics
  router.get("/:projectId/agents/analytics", (req, res) => {
    const { projectId } = req.params;
    const users = db.prepare("SELECT id, name, email, role, avatar_color, online FROM users ORDER BY created_at ASC").all();
    const stats = users.map((u) => {
      const assigned = db
        .prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND assigned_agent_id = ?")
        .get(projectId, u.id).c;
      const intervened = db
        .prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND assigned_agent_id = ? AND status = 'intervened'")
        .get(projectId, u.id).c;
      const messagesSent = db
        .prepare("SELECT COUNT(*) AS c FROM messages WHERE project_id = ? AND direction = 'outbound' AND sender_name = ?")
        .get(projectId, u.name).c;
      return {
        ...u,
        online: Boolean(u.online),
        assignedChats: assigned,
        intervenedChats: intervened,
        messagesSent,
      };
    });
    res.json({ agentAnalytics: stats });
  });

  router.get("/:projectId/analytics", (req, res) => {
    const { projectId } = req.params;
    const project = db.prepare("SELECT quality_rating, messaging_tier FROM projects WHERE id = ?").get(projectId);
    const contactsTotal = db.prepare("SELECT COUNT(*) AS c FROM contacts WHERE project_id = ?").get(projectId).c;
    const optedInTotal = db.prepare("SELECT COUNT(*) AS c FROM contacts WHERE project_id = ? AND opted_in = 1 AND blocked = 0").get(projectId).c;
    const activeChats = db.prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND status = 'active'").get(projectId).c;
    const requestingChats = db.prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND status = 'requesting'").get(projectId).c;
    const intervenedChats = db.prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND status = 'intervened'").get(projectId).c;
    const closedChats = db.prepare("SELECT COUNT(*) AS c FROM chats WHERE project_id = ? AND status = 'closed'").get(projectId).c;
    const inboundCount = db.prepare("SELECT COUNT(*) AS c FROM messages WHERE project_id = ? AND direction = 'inbound'").get(projectId).c;
    const outboundCount = db.prepare("SELECT COUNT(*) AS c FROM messages WHERE project_id = ? AND direction = 'outbound'").get(projectId).c;
    const deliveredCount = db.prepare("SELECT COUNT(*) AS c FROM messages WHERE project_id = ? AND direction = 'outbound' AND status IN ('delivered', 'read')").get(projectId).c;
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const usedQuota24h = db
      .prepare("SELECT COUNT(DISTINCT contact_id) AS c FROM messages WHERE project_id = ? AND direction = 'outbound' AND created_at >= ?")
      .get(projectId, since24h).c;
    const campaignsCount = db.prepare("SELECT COUNT(*) AS c FROM campaigns WHERE project_id = ?").get(projectId).c;
    const activeFlowsCount = db.prepare("SELECT COUNT(*) AS c FROM flows WHERE project_id = ? AND enabled = 1").get(projectId).c;
    const templatesCount = db.prepare("SELECT COUNT(*) AS c FROM templates WHERE project_id = ? AND status = 'APPROVED'").get(projectId).c;
    const recentLogs = db
      .prepare("SELECT * FROM webhook_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 8")
      .all(projectId);

    res.json({
      analytics: {
        contactsTotal,
        optedInTotal,
        qualityRating: project?.quality_rating || "HIGH",
        messagingTier: project?.messaging_tier || 1000,
        usedQuota24h,
        chats: { active: activeChats, requesting: requestingChats, intervened: intervenedChats, closed: closedChats },
        messages: { inbound: inboundCount, outbound: outboundCount, delivered: deliveredCount },
        campaignsCount,
        activeFlowsCount,
        templatesCount,
        recentLogs,
      },
    });
  });

  return router;
}
