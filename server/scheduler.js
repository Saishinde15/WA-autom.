import { createId, parseJson, logJourneyEvent } from "./db.js";
import { dispatchWhatsAppMessage, ensureContactAndChat, renderTemplateBody, resolveField } from "./whatsapp.js";
import { resolveAudienceContacts } from "./routes/contacts.js";

export async function executeCampaignBlast({
  db,
  campaign,
  project,
  template,
  targets,
  variableMapping,
  broadcast,
}) {
  const now = new Date().toISOString();
  let sentCount = 0;
  let failedCount = 0;

  for (const contact of targets) {
    const { chat } = ensureContactAndChat(db, project.id, {
      phone: contact.phone,
      name: contact.name,
      source: "campaign",
    });

    const recipientId = createId("rcp");
    db.prepare(
      `INSERT INTO campaign_recipients (id, campaign_id, project_id, contact_id, phone, contact_name, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`
    ).run(recipientId, campaign.id, project.id, contact.id, contact.phone, contact.name, now);

    const renderedBody = renderTemplateBody(template, contact, variableMapping);
    const paramKeys = Object.keys(variableMapping).sort((a, b) => Number(a) - Number(b));
    const templateParams = paramKeys.map((k) => resolveField(contact, variableMapping[k]));

    const result = await dispatchWhatsAppMessage({
      db,
      project,
      chat,
      contact,
      type: "template",
      body: renderedBody,
      template,
      templateParams,
      senderName: `Campaign: ${campaign.name}`,
      campaignRecipientId: recipientId,
      broadcast,
    });

    if (result.message.status === "failed") {
      failedCount++;
    } else {
      sentCount++;
      logJourneyEvent(db, project.id, contact.id, "campaign_sent", `Sent campaign: ${campaign.name}`);
    }
  }

  const deliveredCount = project.mode === "sandbox" ? sentCount : 0;
  db.prepare(
    `UPDATE campaigns
     SET status = 'SENT', total_count = ?, sent_count = ?, delivered_count = ?, failed_count = ?, sent_at = ?
     WHERE id = ?`
  ).run(targets.length, sentCount, deliveredCount, failedCount, now, campaign.id);

  const updated = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaign.id);
  broadcast?.(project.id, { type: "campaign_updated", campaign: updated });
  return updated;
}

export async function runScheduledCampaignsTick(db, broadcast) {
  const now = new Date().toISOString();
  const due = db
    .prepare("SELECT * FROM campaigns WHERE status = 'SCHEDULED' AND scheduled_at IS NOT NULL AND scheduled_at <= ?")
    .all(now);

  for (const camp of due) {
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(camp.project_id);
    const template = db.prepare("SELECT * FROM templates WHERE id = ?").get(camp.template_id);
    if (!project || !template) continue;
    const variableMapping = parseJson(camp.variable_mapping_json, {});
    const targets = resolveAudienceContacts(db, project.id, camp.audience_type, camp.audience_value);
    await executeCampaignBlast({
      db,
      campaign: camp,
      project,
      template,
      targets,
      variableMapping,
      broadcast,
    });
  }
  return due.length;
}

export function startScheduler(db, broadcast, intervalMs = 10_000) {
  const timer = setInterval(() => {
    runScheduledCampaignsTick(db, broadcast).catch(() => {});
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
