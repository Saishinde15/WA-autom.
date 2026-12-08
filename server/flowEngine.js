import { parseJson, createId, logJourneyEvent } from "./db.js";
import { dispatchWhatsAppMessage, interpolateText, resolveField } from "./whatsapp.js";

export function matchFlowTrigger(flow, messageText, isFirstMessage) {
  if (!flow.enabled) return false;
  const text = String(messageText || "").trim();
  const val = String(flow.trigger_value || "").trim();

  switch (flow.trigger_type) {
    case "first_message":
      return Boolean(isFirstMessage);
    case "keyword_exact":
      return text.toLowerCase() === val.toLowerCase();
    case "keyword_contains": {
      if (!val) return false;
      const keywords = val.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
      return keywords.some((kw) => text.toLowerCase().includes(kw));
    }
    case "regex": {
      if (!val) return false;
      try {
        return new RegExp(val, "i").test(text);
      } catch {
        return false;
      }
    }
    case "template_reply":
      return text.toLowerCase() === val.toLowerCase();
    default:
      return false;
  }
}

function findStepIndex(steps, stepId) {
  if (!stepId) return -1;
  return steps.findIndex((s) => s.id === stepId);
}

function getSequentialNextStepId(steps, currentIndex, step) {
  if (step.nextStepId) return step.nextStepId;
  // In branching flows where nodes explicitly specify nextStepId, avoid falling into sibling branches
  const hasExplicitLinks = steps.some((s) => s.nextStepId || s.buttons?.some((b) => b.nextStepId) || s.sections?.some((sec) => sec.rows?.some((r) => r.nextStepId)));
  if (hasExplicitLinks) return null;
  return currentIndex + 1 < steps.length ? steps[currentIndex + 1].id : null;
}

export async function runMatchingFlows({
  db,
  project,
  chat,
  contact,
  messageText,
  buttonId = null,
  isFirstMessage = false,
  broadcast,
}) {
  if (contact.blocked) {
    return { executed: [], skippedReason: "contact_blocked" };
  }
  if (chat.status === "intervened") {
    return { executed: [], skippedReason: "chat_intervened" };
  }

  let flowVars = parseJson(chat.flow_variables_json, {});
  flowVars.last_message = messageText;

  // 1. Check if this chat is mid-flow waiting for an interactive button/list/text reply
  if (chat.active_flow_id && chat.flow_step_id) {
    const activeFlow = db
      .prepare("SELECT * FROM flows WHERE id = ? AND project_id = ? AND enabled = 1")
      .get(chat.active_flow_id, project.id);

    if (activeFlow) {
      const steps = parseJson(activeFlow.steps_json, []);
      const waitingStep = steps.find((s) => s.id === chat.flow_step_id);
      if (waitingStep) {
        let nextId = null;
        const normalizedText = String(messageText || "").trim().toLowerCase();

        if (waitingStep.type === "send_buttons") {
          const match = (waitingStep.buttons || []).find(
            (b) =>
              (buttonId && b.id === buttonId) ||
              String(b.title || "").trim().toLowerCase() === normalizedText ||
              String(b.id || "").trim().toLowerCase() === normalizedText
          );
          if (match) {
            flowVars[waitingStep.saveAs || "last_button"] = match.title;
            nextId = match.nextStepId || null;
          }
        } else if (waitingStep.type === "send_list") {
          for (const sec of waitingStep.sections || []) {
            const row = (sec.rows || []).find(
              (r) =>
                (buttonId && r.id === buttonId) ||
                String(r.title || "").trim().toLowerCase() === normalizedText ||
                String(r.id || "").trim().toLowerCase() === normalizedText
            );
            if (row) {
              flowVars[waitingStep.saveAs || "last_selection"] = row.title;
              nextId = row.nextStepId || null;
              break;
            }
          }
        } else if (waitingStep.type === "ask_question") {
          flowVars[waitingStep.saveAs || "answer"] = messageText;
          nextId = waitingStep.nextStepId || null;
        }

        if (nextId) {
          db.prepare("UPDATE chats SET active_flow_id = NULL, flow_step_id = NULL, flow_variables_json = ? WHERE id = ?").run(
            JSON.stringify(flowVars),
            chat.id
          );
          const res = await executeFlowFromStep({
            db,
            project,
            chat,
            contact,
            flow: activeFlow,
            steps,
            startStepId: nextId,
            flowVars,
            broadcast,
          });
          return { executed: [{ flowId: activeFlow.id, flowName: activeFlow.name, steps: res.stepResults, resumed: true }], skippedReason: null };
        }
      }
      // Clear stale wait state if user moved on to a different trigger
      db.prepare("UPDATE chats SET active_flow_id = NULL, flow_step_id = NULL WHERE id = ?").run(chat.id);
    }
  }

  // 2. Match new top-level flows
  const flows = db
    .prepare("SELECT * FROM flows WHERE project_id = ? AND enabled = 1 ORDER BY created_at ASC")
    .all(project.id);

  const executed = [];
  for (const flow of flows) {
    if (!matchFlowTrigger(flow, messageText, isFirstMessage)) continue;
    const steps = parseJson(flow.steps_json, []);
    if (steps.length === 0) continue;

    const res = await executeFlowFromStep({
      db,
      project,
      chat,
      contact,
      flow,
      steps,
      startStepId: steps[0].id,
      flowVars,
      broadcast,
    });

    db.prepare("UPDATE flows SET trigger_count = trigger_count + 1 WHERE id = ?").run(flow.id);
    logJourneyEvent(db, project.id, contact.id, "flow_triggered", `Triggered flow: ${flow.name}`);
    executed.push({ flowId: flow.id, flowName: flow.name, steps: res.stepResults });
    if (res.pausedForReply) break;
  }

  return { executed, skippedReason: null };
}

async function executeFlowFromStep({
  db,
  project,
  chat,
  contact,
  flow,
  steps,
  startStepId,
  flowVars,
  broadcast,
}) {
  const stepResults = [];
  let currentStepId = startStepId;
  let guard = 0;
  let pausedForReply = false;

  while (currentStepId && guard < 20) {
    guard++;
    const idx = findStepIndex(steps, currentStepId);
    if (idx === -1) break;
    const step = steps[idx];

    if (step.type === "send_text" && step.text) {
      const body = interpolateText(step.text, contact, flowVars);
      const res = await dispatchWhatsAppMessage({
        db,
        project,
        chat,
        contact,
        type: "text",
        body,
        senderName: `Flow: ${flow.name}`,
        broadcast,
      });
      stepResults.push({ type: "send_text", messageId: res.message.id });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "send_media" && step.mediaUrl) {
      const caption = interpolateText(step.caption || "", contact, flowVars);
      const res = await dispatchWhatsAppMessage({
        db,
        project,
        chat,
        contact,
        type: "media",
        body: caption || `[${step.mediaType || "image"}]`,
        media: { mediaType: step.mediaType || "image", url: step.mediaUrl },
        senderName: `Flow: ${flow.name}`,
        broadcast,
      });
      stepResults.push({ type: "send_media", messageId: res.message.id });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "send_buttons" || step.type === "send_list" || step.type === "ask_question") {
      const body = interpolateText(step.text || "Please select an option:", contact, flowVars);
      const interactive =
        step.type === "send_buttons"
          ? { kind: "buttons", buttons: step.buttons || [] }
          : step.type === "send_list"
            ? { kind: "list", buttonText: step.buttonText || "View Options", sections: step.sections || [] }
            : null;

      const res = await dispatchWhatsAppMessage({
        db,
        project,
        chat,
        contact,
        type: interactive ? "interactive" : "text",
        body,
        interactive,
        senderName: `Flow: ${flow.name}`,
        broadcast,
      });
      stepResults.push({ type: step.type, messageId: res.message.id, waitingForReply: true });

      // Persist flow cursor so the user's reply branches cleanly
      db.prepare("UPDATE chats SET active_flow_id = ?, flow_step_id = ?, flow_variables_json = ? WHERE id = ?").run(
        flow.id,
        step.id,
        JSON.stringify(flowVars),
        chat.id
      );
      pausedForReply = true;
      break;
    } else if (step.type === "send_template" && step.templateId) {
      const tpl = db
        .prepare("SELECT * FROM templates WHERE id = ? AND project_id = ?")
        .get(step.templateId, project.id);
      if (tpl) {
        const body = interpolateText(tpl.body, contact, flowVars);
        const res = await dispatchWhatsAppMessage({
          db,
          project,
          chat,
          contact,
          type: "template",
          body,
          template: tpl,
          senderName: `Flow: ${flow.name}`,
          broadcast,
        });
        stepResults.push({ type: "send_template", template: tpl.name, messageId: res.message.id });
      }
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "api_request" && step.url) {
      const targetUrl = interpolateText(step.url, contact, flowVars);
      const method = (step.method || "GET").toUpperCase();
      let success = false;
      try {
        const resp = await fetch(targetUrl, {
          method,
          headers: { "Content-Type": "application/json" },
          ...(method !== "GET" && step.body ? { body: interpolateText(step.body, contact, flowVars) } : {}),
          signal: AbortSignal.timeout(5000),
        });
        const data = await resp.json().catch(() => ({ status: resp.status }));
        flowVars.api = data;
        success = resp.ok;
      } catch (err) {
        flowVars.api = { error: err.message };
        success = false;
      }
      stepResults.push({ type: "api_request", url: targetUrl, success });
      currentStepId = success
        ? step.onSuccessStepId || getSequentialNextStepId(steps, idx, step)
        : step.onErrorStepId || getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "condition") {
      const left = String(resolveField(contact, step.field || "flow.last_message", flowVars)).toLowerCase();
      const right = String(step.value || "").toLowerCase();
      const matched =
        step.operator === "equals"
          ? left === right
          : step.operator === "not_empty"
            ? left.length > 0
            : left.includes(right);
      stepResults.push({ type: "condition", matched });
      currentStepId = matched
        ? step.trueStepId || getSequentialNextStepId(steps, idx, step)
        : step.falseStepId || null;
    } else if (step.type === "add_tag" && step.tag) {
      const currentTags = parseJson(contact.tags_json, []);
      if (!currentTags.includes(step.tag)) {
        currentTags.push(step.tag);
        db.prepare("UPDATE contacts SET tags_json = ? WHERE id = ?").run(
          JSON.stringify(currentTags),
          contact.id
        );
        contact.tags_json = JSON.stringify(currentTags);
        const exists = db
          .prepare("SELECT id FROM tags WHERE project_id = ? AND name = ?")
          .get(project.id, step.tag);
        if (!exists) {
          db.prepare("INSERT INTO tags (id, project_id, name, color) VALUES (?, ?, ?, ?)").run(
            createId("tag"),
            project.id,
            step.tag,
            "#10b981"
          );
        }
        logJourneyEvent(db, project.id, contact.id, "tag_added", `Tagged "${step.tag}" by ${flow.name}`);
        if (broadcast) {
          broadcast(project.id, { type: "contact_updated", contactId: contact.id, tags: currentTags });
        }
      }
      stepResults.push({ type: "add_tag", tag: step.tag });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "set_attribute" && step.key) {
      const attrs = parseJson(contact.attributes_json, {});
      attrs[step.key] = interpolateText(step.value ?? "", contact, flowVars);
      db.prepare("UPDATE contacts SET attributes_json = ? WHERE id = ?").run(
        JSON.stringify(attrs),
        contact.id
      );
      contact.attributes_json = JSON.stringify(attrs);
      stepResults.push({ type: "set_attribute", key: step.key });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "request_intervention") {
      if (step.text) {
        await dispatchWhatsAppMessage({
          db,
          project,
          chat,
          contact,
          type: "text",
          body: interpolateText(step.text, contact, flowVars),
          senderName: `Flow: ${flow.name}`,
          broadcast,
        });
      }
      db.prepare("UPDATE chats SET status = 'requesting' WHERE id = ?").run(chat.id);
      chat.status = "requesting";
      logJourneyEvent(db, project.id, contact.id, "requesting_agent", `Moved to Requesting queue by ${flow.name}`);
      if (broadcast) {
        broadcast(project.id, { type: "chat_status_update", chatId: chat.id, status: "requesting" });
      }
      stepResults.push({ type: "request_intervention" });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else if (step.type === "intervene") {
      db.prepare("UPDATE chats SET status = 'intervened' WHERE id = ?").run(chat.id);
      chat.status = "intervened";
      logJourneyEvent(db, project.id, contact.id, "intervened", `Escalated to Human by ${flow.name}`);
      if (broadcast) {
        broadcast(project.id, { type: "chat_status_update", chatId: chat.id, status: "intervened" });
      }
      stepResults.push({ type: "intervene" });
      currentStepId = getSequentialNextStepId(steps, idx, step);
    } else {
      currentStepId = getSequentialNextStepId(steps, idx, step);
    }
  }

  return { stepResults, pausedForReply };
}
