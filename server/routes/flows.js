import express from "express";
import { createId, parseJson } from "../db.js";
import { matchFlowTrigger } from "../flowEngine.js";

function formatFlow(row) {
  return {
    ...row,
    enabled: Boolean(row.enabled),
    steps: parseJson(row.steps_json, []),
  };
}

export function createFlowsRouter(db) {
  const router = express.Router({ mergeParams: true });

  router.get("/", (req, res) => {
    const flows = db
      .prepare("SELECT * FROM flows WHERE project_id = ? ORDER BY created_at DESC")
      .all(req.params.projectId)
      .map(formatFlow);
    res.json({ flows });
  });

  router.post("/", (req, res) => {
    const { projectId } = req.params;
    const {
      name,
      enabled = true,
      trigger_type = "keyword_contains",
      trigger_value = "",
      steps = [],
    } = req.body || {};

    if (!name) return res.status(400).json({ error: "Flow name is required." });
    const id = createId("flw");
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO flows (id, project_id, name, enabled, trigger_type, trigger_value, steps_json, trigger_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(id, projectId, name.trim(), enabled ? 1 : 0, trigger_type, trigger_value, JSON.stringify(steps), now);

    const created = formatFlow(db.prepare("SELECT * FROM flows WHERE id = ?").get(id));
    res.status(201).json({ flow: created });
  });

  router.put("/:flowId", (req, res) => {
    const { projectId, flowId } = req.params;
    const existing = db.prepare("SELECT * FROM flows WHERE id = ? AND project_id = ?").get(flowId, projectId);
    if (!existing) return res.status(404).json({ error: "Flow not found." });

    const {
      name = existing.name,
      enabled,
      trigger_type = existing.trigger_type,
      trigger_value = existing.trigger_value,
      steps,
    } = req.body || {};

    const nextEnabled = enabled !== undefined ? (enabled ? 1 : 0) : existing.enabled;
    const nextSteps = steps !== undefined ? JSON.stringify(steps) : existing.steps_json;

    db.prepare(
      "UPDATE flows SET name = ?, enabled = ?, trigger_type = ?, trigger_value = ?, steps_json = ? WHERE id = ?"
    ).run(name, nextEnabled, trigger_type, trigger_value, nextSteps, flowId);

    const updated = formatFlow(db.prepare("SELECT * FROM flows WHERE id = ?").get(flowId));
    res.json({ flow: updated });
  });

  router.post("/test-match", (req, res) => {
    const { projectId } = req.params;
    const { messageText = "", isFirstMessage = false } = req.body || {};
    const flows = db.prepare("SELECT * FROM flows WHERE project_id = ?").all(projectId);
    const matched = flows
      .filter((f) => matchFlowTrigger(f, messageText, isFirstMessage))
      .map(formatFlow);
    res.json({ matched });
  });

  router.delete("/:flowId", (req, res) => {
    const info = db
      .prepare("DELETE FROM flows WHERE id = ? AND project_id = ?")
      .run(req.params.flowId, req.params.projectId);
    if (info.changes === 0) return res.status(404).json({ error: "Flow not found." });
    res.json({ deleted: true });
  });

  return router;
}
