import express from "express";
import { createId, parseJson, logJourneyEvent } from "../db.js";
import { normalizePhone } from "../whatsapp.js";

export function formatContact(row) {
  return {
    ...row,
    opted_in: Boolean(row.opted_in),
    blocked: Boolean(row.blocked),
    tags: parseJson(row.tags_json, []),
    attributes: parseJson(row.attributes_json, {}),
  };
}

export function resolveAudienceContacts(db, projectId, audienceType, audienceValue) {
  const all = db
    .prepare("SELECT * FROM contacts WHERE project_id = ? ORDER BY created_at DESC")
    .all(projectId)
    .map(formatContact);

  if (audienceType === "all") {
    return all.filter((c) => c.opted_in && !c.blocked);
  }
  if (audienceType === "tag") {
    return all.filter((c) => c.opted_in && !c.blocked && c.tags.includes(audienceValue));
  }
  if (audienceType === "segment") {
    const seg = db
      .prepare("SELECT * FROM segments WHERE id = ? AND project_id = ?")
      .get(audienceValue, projectId);
    if (!seg) return [];
    const filter = parseJson(seg.filter_json, {});
    return all.filter((c) => {
      if (c.blocked) return false;
      if (filter.opted_in !== undefined && c.opted_in !== Boolean(filter.opted_in)) return false;
      if (filter.tag && !c.tags.includes(filter.tag)) return false;
      if (filter.attributeKey) {
        const val = c.attributes?.[filter.attributeKey];
        if (filter.attributeValue && String(val || "").toLowerCase() !== String(filter.attributeValue).toLowerCase()) {
          return false;
        }
        if (!filter.attributeValue && (val === undefined || val === "")) return false;
      }
      return true;
    });
  }
  if (audienceType === "ids" && Array.isArray(audienceValue)) {
    const set = new Set(audienceValue);
    return all.filter((c) => !c.blocked && set.has(c.id));
  }
  return [];
}

export function createContactsRouter(db, broadcast) {
  const router = express.Router({ mergeParams: true });

  router.get("/", (req, res) => {
    const { projectId } = req.params;
    const { q = "", tag = "", opted_in = "" } = req.query;
    let rows = db
      .prepare("SELECT * FROM contacts WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map(formatContact);

    if (q) {
      const needle = String(q).toLowerCase();
      rows = rows.filter(
        (c) =>
          c.name.toLowerCase().includes(needle) ||
          c.phone.includes(needle) ||
          c.email.toLowerCase().includes(needle)
      );
    }
    if (tag) {
      rows = rows.filter((c) => c.tags.includes(String(tag)));
    }
    if (opted_in === "true" || opted_in === "1") {
      rows = rows.filter((c) => c.opted_in);
    } else if (opted_in === "false" || opted_in === "0") {
      rows = rows.filter((c) => !c.opted_in);
    }

    res.json({ contacts: rows });
  });

  router.post("/", (req, res) => {
    const { projectId } = req.params;
    const { name, phone, email = "", opted_in = true, tags = [], attributes = {} } = req.body || {};
    const cleanPhone = normalizePhone(phone);
    if (!name || !cleanPhone) {
      return res.status(400).json({ error: "Name and valid phone number are required." });
    }
    const existing = db
      .prepare("SELECT id FROM contacts WHERE project_id = ? AND phone = ?")
      .get(projectId, cleanPhone);
    if (existing) {
      return res.status(409).json({ error: "A contact with this phone number already exists." });
    }

    const id = createId("cnt");
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO contacts (id, project_id, name, phone, email, opted_in, blocked, tags_json, attributes_json, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'manual', ?)`
    ).run(id, projectId, name.trim(), cleanPhone, email.trim(), opted_in ? 1 : 0, JSON.stringify(tags), JSON.stringify(attributes), now);

    for (const t of tags) {
      const tagExists = db.prepare("SELECT id FROM tags WHERE project_id = ? AND name = ?").get(projectId, t);
      if (!tagExists) {
        db.prepare("INSERT INTO tags (id, project_id, name, color) VALUES (?, ?, ?, ?)").run(createId("tag"), projectId, t, "#0ea5e9");
      }
    }

    logJourneyEvent(db, projectId, id, "contact_created", "Added manually");
    const created = formatContact(db.prepare("SELECT * FROM contacts WHERE id = ?").get(id));
    broadcast?.(projectId, { type: "contact_created", contact: created });
    res.status(201).json({ contact: created });
  });

  router.put("/:contactId", (req, res) => {
    const { projectId, contactId } = req.params;
    const existing = db.prepare("SELECT * FROM contacts WHERE id = ? AND project_id = ?").get(contactId, projectId);
    if (!existing) return res.status(404).json({ error: "Contact not found." });

    const { name = existing.name, email = existing.email, opted_in, blocked, tags, attributes } = req.body || {};

    const nextOpted = opted_in !== undefined ? (opted_in ? 1 : 0) : existing.opted_in;
    const nextBlocked = blocked !== undefined ? (blocked ? 1 : 0) : existing.blocked;
    const nextTags = tags !== undefined ? JSON.stringify(tags) : existing.tags_json;
    const nextAttrs = attributes !== undefined ? JSON.stringify(attributes) : existing.attributes_json;

    db.prepare(
      "UPDATE contacts SET name = ?, email = ?, opted_in = ?, blocked = ?, tags_json = ?, attributes_json = ? WHERE id = ?"
    ).run(name, email, nextOpted, nextBlocked, nextTags, nextAttrs, contactId);

    if (Array.isArray(tags)) {
      for (const t of tags) {
        const tagExists = db.prepare("SELECT id FROM tags WHERE project_id = ? AND name = ?").get(projectId, t);
        if (!tagExists) {
          db.prepare("INSERT INTO tags (id, project_id, name, color) VALUES (?, ?, ?, ?)").run(createId("tag"), projectId, t, "#0ea5e9");
        }
      }
    }

    const updated = formatContact(db.prepare("SELECT * FROM contacts WHERE id = ?").get(contactId));
    broadcast?.(projectId, { type: "contact_updated", contact: updated });
    res.json({ contact: updated });
  });

  router.get("/:contactId/journey", (req, res) => {
    const { projectId, contactId } = req.params;
    const journey = db
      .prepare("SELECT * FROM journey_events WHERE project_id = ? AND contact_id = ? ORDER BY created_at DESC LIMIT 30")
      .all(projectId, contactId)
      .map((j) => ({ ...j, details: parseJson(j.details_json, {}) }));

    const campaignHistory = db
      .prepare(
        `SELECT cr.*, c.name AS campaign_name
         FROM campaign_recipients cr
         JOIN campaigns c ON c.id = cr.campaign_id
         WHERE cr.project_id = ? AND cr.contact_id = ?
         ORDER BY cr.updated_at DESC LIMIT 20`
      )
      .all(projectId, contactId);

    res.json({ journey, campaignHistory });
  });

  router.delete("/:contactId", (req, res) => {
    const { projectId, contactId } = req.params;
    db.prepare("DELETE FROM journey_events WHERE contact_id = ? AND project_id = ?").run(contactId, projectId);
    db.prepare("DELETE FROM messages WHERE contact_id = ? AND project_id = ?").run(contactId, projectId);
    db.prepare("DELETE FROM chats WHERE contact_id = ? AND project_id = ?").run(contactId, projectId);
    const info = db.prepare("DELETE FROM contacts WHERE id = ? AND project_id = ?").run(contactId, projectId);
    if (info.changes === 0) return res.status(404).json({ error: "Contact not found." });
    res.json({ deleted: true });
  });

  router.post("/import-csv", (req, res) => {
    const { projectId } = req.params;
    const { csvText = "", defaultTag = "" } = req.body || {};
    const lines = String(csvText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      return res.status(400).json({ error: "CSV must include a header row and at least one contact row." });
    }
    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const nameIdx = headers.indexOf("name");
    const phoneIdx = headers.indexOf("phone");
    const emailIdx = headers.indexOf("email");
    if (phoneIdx === -1) {
      return res.status(400).json({ error: "CSV must include a 'phone' column." });
    }

    let imported = 0;
    let skipped = 0;
    const contactIds = [];
    const now = new Date().toISOString();

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map((c) => c.trim());
      const phone = normalizePhone(cols[phoneIdx]);
      if (!phone) {
        skipped++;
        continue;
      }
      const name = (nameIdx !== -1 && cols[nameIdx]) || `+${phone}`;
      const email = (emailIdx !== -1 && cols[emailIdx]) || "";
      const attrs = {};
      headers.forEach((h, idx) => {
        if (!["name", "phone", "email"].includes(h) && cols[idx]) {
          attrs[h] = cols[idx];
        }
      });
      const tags = defaultTag ? [defaultTag] : [];
      const existing = db.prepare("SELECT id FROM contacts WHERE project_id = ? AND phone = ?").get(projectId, phone);
      if (existing) {
        skipped++;
        contactIds.push(existing.id);
        continue;
      }
      const cid = createId("cnt");
      db.prepare(
        `INSERT INTO contacts (id, project_id, name, phone, email, opted_in, blocked, tags_json, attributes_json, source, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, 'csv_import', ?)`
      ).run(cid, projectId, name, phone, email, JSON.stringify(tags), JSON.stringify(attrs), now);
      contactIds.push(cid);
      imported++;
    }

    if (defaultTag) {
      const tagExists = db.prepare("SELECT id FROM tags WHERE project_id = ? AND name = ?").get(projectId, defaultTag);
      if (!tagExists) {
        db.prepare("INSERT INTO tags (id, project_id, name, color) VALUES (?, ?, ?, ?)").run(createId("tag"), projectId, defaultTag, "#10b981");
      }
    }

    res.json({ imported, skipped, contactIds });
  });

  // Tags
  router.get("/tags/list", (req, res) => {
    const tags = db.prepare("SELECT * FROM tags WHERE project_id = ? ORDER BY name ASC").all(req.params.projectId);
    res.json({ tags });
  });

  router.post("/tags", (req, res) => {
    const { projectId } = req.params;
    const { name, color = "#0ea5e9" } = req.body || {};
    if (!name) return res.status(400).json({ error: "Tag name is required." });
    const existing = db.prepare("SELECT * FROM tags WHERE project_id = ? AND name = ?").get(projectId, name.trim());
    if (existing) return res.json({ tag: existing });
    const id = createId("tag");
    db.prepare("INSERT INTO tags (id, project_id, name, color) VALUES (?, ?, ?, ?)").run(id, projectId, name.trim(), color);
    res.status(201).json({ tag: db.prepare("SELECT * FROM tags WHERE id = ?").get(id) });
  });

  // Segments
  router.get("/segments/list", (req, res) => {
    const { projectId } = req.params;
    const segments = db
      .prepare("SELECT * FROM segments WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map((s) => ({
        ...s,
        filter: parseJson(s.filter_json, {}),
        count: resolveAudienceContacts(db, projectId, "segment", s.id).length,
      }));
    res.json({ segments });
  });

  router.post("/segments", (req, res) => {
    const { projectId } = req.params;
    const { name, filter = {} } = req.body || {};
    if (!name) return res.status(400).json({ error: "Segment name is required." });
    const id = createId("seg");
    const now = new Date().toISOString();
    db.prepare("INSERT INTO segments (id, project_id, name, filter_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
      id,
      projectId,
      name.trim(),
      JSON.stringify(filter),
      now
    );
    const created = db.prepare("SELECT * FROM segments WHERE id = ?").get(id);
    res.status(201).json({
      segment: {
        ...created,
        filter,
        count: resolveAudienceContacts(db, projectId, "segment", id).length,
      },
    });
  });

  return router;
}
