import express from "express";
import { createId, parseJson } from "../db.js";

const STARTER_TEMPLATES = [
  {
    name: "ecommerce_order_confirmation",
    category: "UTILITY",
    language: "en_US",
    header_type: "TEXT",
    header_text: "Order Confirmed! 🎉",
    body: "Hi {{1}}, thank you for shopping with us! Your order *#{{2}}* totaling ₹{{3}} has been confirmed.",
    footer: "Acme Commerce",
    sample_values: { "1": "Aarav", "2": "ORD-8841", "3": "1,499" },
    buttons: [{ type: "URL", text: "View Order", url: "https://example.com/orders", trackClicks: true }],
  },
  {
    name: "cod_order_verification",
    category: "UTILITY",
    language: "en_US",
    header_type: "NONE",
    header_text: "",
    body: "Hello {{1}}, please confirm your Cash on Delivery order *#{{2}}* (₹{{3}}) so we can dispatch it today.",
    footer: "Reply or tap below",
    sample_values: { "1": "Neha", "2": "ORD-9012", "3": "2,199" },
    buttons: [
      { type: "QUICK_REPLY", text: "Confirm COD Order" },
      { type: "QUICK_REPLY", text: "Cancel Order" },
    ],
  },
  {
    name: "appointment_reminder_24h",
    category: "UTILITY",
    language: "en_US",
    header_type: "TEXT",
    header_text: "Upcoming Appointment",
    body: "Hi {{1}}, reminder for your appointment with *{{2}}* on {{3}} at {{4}}.",
    footer: "Need to reschedule? Tap below",
    sample_values: { "1": "Riya", "2": "Dr. Mehta", "3": "Tomorrow", "4": "11:00 AM" },
    buttons: [
      { type: "QUICK_REPLY", text: "Confirm" },
      { type: "PHONE_NUMBER", text: "Call Clinic", phone_number: "+919876543210" },
    ],
  },
  {
    name: "festive_flash_sale",
    category: "MARKETING",
    language: "en_US",
    header_type: "IMAGE",
    header_text: "",
    header_media_url: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=600",
    body: "Hey {{1}}! Our Festive Flash Sale is LIVE for 24 hours. Use code *{{2}}* at checkout for flat 25% off!",
    footer: "Reply STOP to unsubscribe",
    sample_values: { "1": "Kabir", "2": "FEST25" },
    buttons: [{ type: "URL", text: "Shop Sale", url: "https://example.com/sale", trackClicks: true }],
  },
  {
    name: "order_feedback_nps",
    category: "MARKETING",
    language: "en_US",
    header_type: "NONE",
    header_text: "",
    body: "Hi {{1}}, how was your experience with order *#{{2}}*? Tap a rating below!",
    footer: "Your feedback helps us improve",
    sample_values: { "1": "Ananya", "2": "ORD-9921" },
    buttons: [
      { type: "QUICK_REPLY", text: "Loved it ⭐" },
      { type: "QUICK_REPLY", text: "Needs Help" },
    ],
  },
];

function formatTemplate(row) {
  return {
    ...row,
    buttons: parseJson(row.buttons_json, []),
    sample_values: parseJson(row.sample_values_json, {}),
  };
}

export function createTemplatesRouter(db) {
  const router = express.Router({ mergeParams: true });

  router.get("/library", (_req, res) => {
    res.json({ library: STARTER_TEMPLATES });
  });

  router.get("/", (req, res) => {
    const { projectId } = req.params;
    const rows = db
      .prepare("SELECT * FROM templates WHERE project_id = ? ORDER BY created_at DESC")
      .all(projectId)
      .map(formatTemplate);
    res.json({ templates: rows });
  });

  router.post("/", async (req, res) => {
    const { projectId } = req.params;
    const {
      name,
      category = "MARKETING",
      language = "en_US",
      header_type = "NONE",
      header_text = "",
      header_media_url = "",
      body,
      footer = "",
      buttons = [],
      sample_values = {},
    } = req.body || {};

    if (!name || !body) {
      return res.status(400).json({ error: "Template name and body are required." });
    }
    const cleanName = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    const existing = db
      .prepare("SELECT id FROM templates WHERE project_id = ? AND name = ?")
      .get(projectId, cleanName);
    if (existing) {
      return res.status(409).json({ error: "A template with this name already exists." });
    }

    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    let status = "APPROVED";
    let metaError = null;

    if (project?.mode === "live" && project.access_token && project.waba_id) {
      const components = [];
      if (header_type === "TEXT" && header_text) {
        components.push({ type: "HEADER", format: "TEXT", text: header_text });
      } else if (["IMAGE", "VIDEO", "DOCUMENT", "LOCATION"].includes(header_type)) {
        components.push({ type: "HEADER", format: header_type });
      }
      components.push({ type: "BODY", text: body });
      if (footer) components.push({ type: "FOOTER", text: footer });
      if (buttons.length > 0) {
        components.push({
          type: "BUTTONS",
          buttons: buttons.map((b) => {
            if (b.type === "PHONE_NUMBER") {
              return { type: "PHONE_NUMBER", text: b.text, phone_number: b.phone_number };
            }
            if (b.type === "URL") {
              return { type: "URL", text: b.text, url: b.url };
            }
            return { type: "QUICK_REPLY", text: b.text };
          }),
        });
      }
      try {
        const resp = await fetch(
          `https://graph.facebook.com/${project.api_version || "v21.0"}/${project.waba_id}/message_templates`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${project.access_token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: cleanName, category, language, components }),
          }
        );
        const data = await resp.json();
        if (!resp.ok) {
          metaError = data?.error?.message || `Meta API HTTP ${resp.status}`;
          status = "PENDING";
        } else {
          status = data.status || "PENDING";
        }
      } catch (err) {
        metaError = err.message;
        status = "PENDING";
      }
    }

    const id = createId("tpl");
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO templates (id, project_id, name, category, language, header_type, header_text, header_media_url, body, footer, buttons_json, sample_values_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      projectId,
      cleanName,
      category,
      language,
      header_type,
      header_text,
      header_media_url,
      body,
      footer,
      JSON.stringify(buttons),
      JSON.stringify(sample_values),
      status,
      now
    );

    const created = formatTemplate(db.prepare("SELECT * FROM templates WHERE id = ?").get(id));
    res.status(201).json({ template: created, metaError });
  });

  router.post("/sync", async (req, res) => {
    const { projectId } = req.params;
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
    if (!project) return res.status(404).json({ error: "Project not found." });

    if (project.mode !== "live" || !project.access_token || !project.waba_id) {
      return res.json({
        synced: 0,
        mode: "sandbox",
        message: "Sandbox mode active: local templates are already approved and ready to send.",
      });
    }

    try {
      const resp = await fetch(
        `https://graph.facebook.com/${project.api_version || "v21.0"}/${project.waba_id}/message_templates?limit=100`,
        { headers: { Authorization: `Bearer ${project.access_token}` } }
      );
      const data = await resp.json();
      if (!resp.ok) {
        return res.status(400).json({ error: data?.error?.message || "Failed to sync from Meta" });
      }
      let synced = 0;
      const now = new Date().toISOString();
      for (const t of data.data || []) {
        const bodyComp = (t.components || []).find((c) => c.type === "BODY");
        const headerComp = (t.components || []).find((c) => c.type === "HEADER");
        const footerComp = (t.components || []).find((c) => c.type === "FOOTER");
        const btnComp = (t.components || []).find((c) => c.type === "BUTTONS");
        const existing = db.prepare("SELECT id FROM templates WHERE project_id = ? AND name = ?").get(projectId, t.name);
        if (existing) {
          db.prepare("UPDATE templates SET status = ?, body = ? WHERE id = ?").run(
            t.status || "APPROVED",
            bodyComp?.text || "",
            existing.id
          );
        } else {
          db.prepare(
            `INSERT INTO templates (id, project_id, name, category, language, header_type, header_text, header_media_url, body, footer, buttons_json, sample_values_json, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, '{}', ?, ?)`
          ).run(
            createId("tpl"),
            projectId,
            t.name,
            t.category || "MARKETING",
            t.language || "en_US",
            headerComp?.format || "NONE",
            headerComp?.text || "",
            bodyComp?.text || "",
            footerComp?.text || "",
            JSON.stringify(btnComp?.buttons || []),
            t.status || "APPROVED",
            now
          );
        }
        synced++;
      }
      res.json({ synced, mode: "live" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.delete("/:templateId", (req, res) => {
    const info = db
      .prepare("DELETE FROM templates WHERE id = ? AND project_id = ?")
      .run(req.params.templateId, req.params.projectId);
    if (info.changes === 0) return res.status(404).json({ error: "Template not found." });
    res.json({ deleted: true });
  });

  return router;
}
