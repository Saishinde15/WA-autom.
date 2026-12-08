import React, { useEffect, useState } from "react";
import { Plus, Trash2, Play, ArrowDown, GitBranch } from "lucide-react";
import { api } from "../api.js";
import { Modal } from "../components/Modal.jsx";

export function Flows({ projectId, onToast }) {
  const [flows, setFlows] = useState([]);
  const [open, setOpen] = useState(false);
  const [testText, setTestText] = useState("hi");
  const [matchedNames, setMatchedNames] = useState(null);

  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState("keyword_contains");
  const [triggerValue, setTriggerValue] = useState("");
  const [steps, setSteps] = useState([
    { id: "st_1", type: "send_text", text: "Thanks for reaching out, {{name}}!", nextStepId: "" },
  ]);

  const load = async () => {
    const res = await api(`/api/projects/${projectId}/flows`);
    setFlows(res.flows);
  };

  useEffect(() => {
    load().catch((e) => onToast(e.message, "error"));
  }, [projectId]);

  const toggleEnabled = async (flow) => {
    try {
      await api(`/api/projects/${projectId}/flows/${flow.id}`, {
        method: "PUT",
        body: { enabled: !flow.enabled },
      });
      await load();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) return;
    try {
      await api(`/api/projects/${projectId}/flows`, {
        method: "POST",
        body: {
          name,
          enabled: true,
          trigger_type: triggerType,
          trigger_value: triggerValue,
          steps,
        },
      });
      setOpen(false);
      setName("");
      setTriggerValue("");
      await load();
      onToast("Automation flow created!");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const handleTestMatch = async () => {
    try {
      const res = await api(`/api/projects/${projectId}/flows/test-match`, {
        method: "POST",
        body: { messageText: testText, isFirstMessage: true },
      });
      setMatchedNames(res.matched.map((f) => f.name));
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  const addStep = (type) => {
    const id = `st_${steps.length + 1}_${Math.floor(Math.random() * 100)}`;
    if (type === "send_text") setSteps([...steps, { id, type, text: "", nextStepId: "" }]);
    else if (type === "send_buttons")
      setSteps([
        ...steps,
        {
          id,
          type,
          text: "Choose an option:",
          buttons: [
            { id: `${id}_b1`, title: "Option 1", nextStepId: "" },
            { id: `${id}_b2`, title: "Option 2", nextStepId: "" },
          ],
        },
      ]);
    else if (type === "api_request")
      setSteps([...steps, { id, type, method: "GET", url: "https://api.example.com/status?phone={{phone}}", onSuccessStepId: "", onErrorStepId: "" }]);
    else if (type === "send_media")
      setSteps([...steps, { id, type, mediaType: "image", mediaUrl: "", caption: "", nextStepId: "" }]);
    else if (type === "add_tag") setSteps([...steps, { id, type, tag: "", nextStepId: "" }]);
    else if (type === "request_intervention") setSteps([...steps, { id, type, text: "Connecting you to an agent..." }]);
    else if (type === "intervene") setSteps([...steps, { id, type }]);
  };

  const loadBranchingPreset = () => {
    setName("Order Status API Lookup");
    setTriggerType("keyword_contains");
    setTriggerValue("order status, track");
    setSteps([
      {
        id: "ask_menu",
        type: "send_buttons",
        text: "Hi {{name}}! What would you like to check?",
        buttons: [
          { id: "b_track", title: "Track Latest Order", nextStepId: "reply_track" },
          { id: "b_help", title: "Talk to Support", nextStepId: "escalate_req" },
        ],
      },
      { id: "reply_track", type: "send_text", text: "Your order #{{attr.order_id}} is currently in transit!" },
      { id: "escalate_req", type: "request_intervention", text: "Routing you to our support queue..." },
    ]);
  };

  const handleDelete = async (id) => {
    try {
      await api(`/api/projects/${projectId}/flows/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>No-Code Automation Flow Builder</h2>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
            Build interactive multi-turn Quick Reply / List branches, External API Requests, and Requesting queues.
          </div>
        </div>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          <Plus size={14} /> New Flow
        </button>
      </div>

      <div className="card card-pad" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13 }}>Dry-Run Trigger Tester:</strong>
        <input
          className="input"
          style={{ maxWidth: 280 }}
          placeholder="Type sample customer message..."
          value={testText}
          onChange={(e) => setTestText(e.target.value)}
        />
        <button className="btn btn-secondary" onClick={handleTestMatch}>
          <Play size={13} /> Test Match
        </button>
        {matchedNames !== null && (
          <span style={{ fontSize: 13 }}>
            {matchedNames.length === 0 ? (
              <span className="badge badge-slate">No matching flows</span>
            ) : (
              <span>
                Matches:{" "}
                {matchedNames.map((n) => (
                  <span key={n} className="badge badge-green" style={{ marginRight: 4 }}>
                    {n}
                  </span>
                ))}
              </span>
            )}
          </span>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(350px, 1fr))", gap: 14 }}>
        {flows.map((f) => (
          <div key={f.id} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{f.name}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Triggered {f.trigger_count} times</div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button
                  className={`btn btn-sm ${f.enabled ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => toggleEnabled(f)}
                >
                  {f.enabled ? "Enabled" : "Paused"}
                </button>
                <button className="btn btn-danger btn-sm" onClick={() => handleDelete(f.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            <div style={{ background: "#f8fafc", border: "1px solid var(--border)", borderRadius: 8, padding: 10, fontSize: 12.5 }}>
              <strong>Trigger:</strong> <code>{f.trigger_type}</code>{" "}
              {f.trigger_value && <span className="badge badge-blue">{f.trigger_value}</span>}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {f.steps.map((st, idx) => (
                <React.Fragment key={st.id || idx}>
                  {idx > 0 && (
                    <div style={{ display: "flex", justifyContent: "center" }}>
                      <ArrowDown size={14} color="var(--text-muted)" />
                    </div>
                  )}
                  <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px", fontSize: 12.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                      <span className="badge badge-slate">{st.type}</span>
                      <code style={{ fontSize: 11, color: "var(--text-muted)" }}>{st.id}</code>
                    </div>
                    <div>
                      {st.text ||
                        st.tag ||
                        st.url ||
                        (st.type === "intervene" ? "Escalate chat to human agent" : "")}
                    </div>
                    {st.buttons?.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                        {st.buttons.map((b) => (
                          <span key={b.id} className="badge badge-blue" style={{ fontSize: 10.5 }}>
                            {b.title} {b.nextStepId ? `→ ${b.nextStepId}` : ""}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Build Flow Modal */}
      <Modal
        open={open}
        title="Build Branching Automation Flow"
        maxWidth={720}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={loadBranchingPreset}>
              <GitBranch size={13} /> Load Interactive Preset
            </button>
            <div style={{ flex: 1 }} />
            <button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={handleCreate}>Save Flow</button>
          </>
        }
      >
        <div>
          <label className="field-label">Flow Name *</label>
          <input className="input" placeholder="e.g. Demo Booking Flow" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label className="field-label">Trigger Type</label>
            <select className="select" value={triggerType} onChange={(e) => setTriggerType(e.target.value)}>
              <option value="keyword_contains">Keyword Contains (comma separated)</option>
              <option value="keyword_exact">Exact Keyword Match</option>
              <option value="regex">Regex Pattern</option>
              <option value="first_message">First Message from Contact</option>
              <option value="template_reply">Template Quick Reply</option>
            </select>
          </div>
          <div>
            <label className="field-label">Trigger Value</label>
            <input
              className="input"
              placeholder="demo, walkthrough"
              disabled={triggerType === "first_message"}
              value={triggerValue}
              onChange={(e) => setTriggerValue(e.target.value)}
            />
          </div>
        </div>

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
            <label className="field-label" style={{ margin: 0 }}>Workflow Nodes</label>
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("send_text")}>+ Text</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("send_buttons")}>+ Interactive Buttons</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("api_request")}>+ API Request</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("send_media")}>+ Media</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("add_tag")}>+ Tag</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addStep("request_intervention")}>+ Request Queue</button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {steps.map((st, idx) => (
              <div key={st.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span className="badge badge-blue">Node {idx + 1}: {st.type}</span>
                    <code style={{ fontSize: 11 }}>{st.id}</code>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setSteps(steps.filter((_, i) => i !== idx))}
                  >
                    Remove
                  </button>
                </div>

                {(st.type === "send_text" || st.type === "send_buttons" || st.type === "request_intervention") && (
                  <textarea
                    className="textarea"
                    rows={2}
                    placeholder="Message text (supports {{name}}, {{attr.order_id}}, {{api.status}})"
                    value={st.text}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...st, text: e.target.value };
                      setSteps(next);
                    }}
                  />
                )}

                {st.type === "send_buttons" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {(st.buttons || []).map((b, bIdx) => (
                      <div key={b.id} style={{ display: "grid", gridTemplateColumns: "1fr 160px", gap: 6 }}>
                        <input
                          className="input"
                          placeholder="Button label"
                          value={b.title}
                          onChange={(e) => {
                            const next = [...steps];
                            const btns = [...st.buttons];
                            btns[bIdx] = { ...b, title: e.target.value };
                            next[idx] = { ...st, buttons: btns };
                            setSteps(next);
                          }}
                        />
                        <select
                          className="select"
                          value={b.nextStepId || ""}
                          onChange={(e) => {
                            const next = [...steps];
                            const btns = [...st.buttons];
                            btns[bIdx] = { ...b, nextStepId: e.target.value };
                            next[idx] = { ...st, buttons: btns };
                            setSteps(next);
                          }}
                        >
                          <option value="">Branch to node...</option>
                          {steps.filter((s) => s.id !== st.id).map((s) => (
                            <option key={s.id} value={s.id}>{s.id} ({s.type})</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                {st.type === "api_request" && (
                  <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 6 }}>
                    <select
                      className="select"
                      value={st.method || "GET"}
                      onChange={(e) => {
                        const next = [...steps];
                        next[idx] = { ...st, method: e.target.value };
                        setSteps(next);
                      }}
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </select>
                    <input
                      className="input"
                      placeholder="https://api.example.com/orders?phone={{phone}}"
                      value={st.url}
                      onChange={(e) => {
                        const next = [...steps];
                        next[idx] = { ...st, url: e.target.value };
                        setSteps(next);
                      }}
                    />
                  </div>
                )}

                {st.type === "send_media" && (
                  <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 6 }}>
                    <select
                      className="select"
                      value={st.mediaType || "image"}
                      onChange={(e) => {
                        const next = [...steps];
                        next[idx] = { ...st, mediaType: e.target.value };
                        setSteps(next);
                      }}
                    >
                      <option value="image">Image</option>
                      <option value="video">Video</option>
                      <option value="document">Document</option>
                    </select>
                    <input
                      className="input"
                      placeholder="Public Media URL (https://...)"
                      value={st.mediaUrl}
                      onChange={(e) => {
                        const next = [...steps];
                        next[idx] = { ...st, mediaUrl: e.target.value };
                        setSteps(next);
                      }}
                    />
                  </div>
                )}

                {st.type === "add_tag" && (
                  <input
                    className="input"
                    placeholder="Tag name to apply"
                    value={st.tag}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...st, tag: e.target.value };
                      setSteps(next);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
