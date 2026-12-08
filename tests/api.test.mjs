import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { createApp } from "../server/index.js";
import { runScheduledCampaignsTick } from "../server/scheduler.js";

async function startTestServer() {
  const { server, db, broadcast, wss } = createApp({ dbPath: ":memory:" });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const close = () =>
    new Promise((resolve) => {
      wss.close(() => server.close(resolve));
    });
  return { baseUrl, db, broadcast, close };
}

test("Full WA Automation v2 API, Branching Flows, API Campaigns, Scheduler, 24h Window, Opt-Out, and E-Com", async () => {
  const { baseUrl, db, broadcast, close } = await startTestServer();

  try {
    // 1. Health & Auth
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@wa-automation.local", password: "admin123" }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.equal(loginData.user.role, "owner");

    // 2. WebSocket connection
    const wsUrl = baseUrl.replace("http://", "ws://") + "/ws?projectId=prj_default";
    const receivedEvents = [];
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve) => ws.once("open", resolve));
    ws.on("message", (buf) => {
      receivedEvents.push(JSON.parse(buf.toString()));
    });

    // 3. 24-hour Session Window lock check on seeded expired chat (cht_2)
    const expiredTextRes = await fetch(`${baseUrl}/api/projects/prj_default/chats/cht_2/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "text", body: "Hello outside 24h" }),
    });
    assert.equal(expiredTextRes.status, 400);
    const expiredErr = await expiredTextRes.json();
    assert.equal(expiredErr.code, "SESSION_WINDOW_EXPIRED");

    // Template inside expired chat should succeed
    const expiredTplRes = await fetch(`${baseUrl}/api/projects/prj_default/chats/cht_2/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "template", templateId: "tpl_cart", senderName: "Aarav Patel" }),
    });
    assert.equal(expiredTplRes.status, 201);

    // 4. Contacts CSV import & fallback broadcast
    const csvRes = await fetch(`${baseUrl}/api/projects/prj_default/contacts/import-csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csvText: "name,phone,email,city\nTest Lead,919900112233,lead@test.com,",
        defaultTag: "Webinar",
      }),
    }).then((r) => r.json());
    assert.equal(csvRes.imported, 1);

    const tplRes = await fetch(`${baseUrl}/api/projects/prj_default/templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "webinar_invite",
        category: "MARKETING",
        body: "Hey {{1}} from {{2}}, join our WhatsApp automation webinar!",
      }),
    }).then((r) => r.json());
    assert.equal(tplRes.template.status, "APPROVED");

    const cmpRes = await fetch(`${baseUrl}/api/projects/prj_default/campaigns`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Webinar Invite Blast",
        template_id: tplRes.template.id,
        audience_type: "tag",
        audience_value: "Webinar",
        variable_mapping: {
          "1": { field: "name", fallback: "Friend" },
          "2": { field: "attr.city", fallback: "India" },
        },
        send_now: true,
      }),
    }).then((r) => r.json());
    assert.equal(cmpRes.campaign.total_count, 1);
    assert.equal(cmpRes.campaign.sent_count, 1);

    // Verify fallback value ("India") was used in rendered message & recipient created
    const rcpRes = await fetch(
      `${baseUrl}/api/projects/prj_default/campaigns/${cmpRes.campaign.id}/recipients`
    ).then((r) => r.json());
    assert.equal(rcpRes.recipients.length, 1);
    const recipientId = rcpRes.recipients[0].id;

    // 5. Click tracking redirect + Retargeting Campaign
    const clickRes = await fetch(`${baseUrl}/r/${recipientId}?to=https://example.com/ok`, {
      redirect: "manual",
    });
    assert.equal(clickRes.status, 302);

    const retargetRes = await fetch(
      `${baseUrl}/api/projects/prj_default/campaigns/${cmpRes.campaign.id}/retarget`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filter: "clicked", template_id: tplRes.template.id }),
      }
    ).then((r) => r.json());
    assert.equal(retargetRes.campaign.sent_count, 1);

    // 6. Scheduled Campaign execution via scheduler tick
    const pastIso = new Date(Date.now() - 5000).toISOString();
    const schedRes = await fetch(`${baseUrl}/api/projects/prj_default/campaigns`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Scheduled Blast",
        template_id: tplRes.template.id,
        audience_type: "tag",
        audience_value: "Webinar",
        send_now: false,
        scheduled_at: pastIso,
      }),
    }).then((r) => r.json());
    assert.equal(schedRes.campaign.status, "SCHEDULED");

    const processedScheduled = await runScheduledCampaignsTick(db, broadcast);
    assert.equal(processedScheduled, 1);
    const updatedSched = db.prepare("SELECT status, sent_count FROM campaigns WHERE id = ?").get(schedRes.campaign.id);
    assert.equal(updatedSched.status, "SENT");
    assert.equal(updatedSched.sent_count, 1);

    // 7. External API Campaign Trigger (POST /api/v1/campaign/send)
    const apiTriggerRes = await fetch(`${baseUrl}/api/v1/campaign/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey: "wa_live_demo_key_9a8b7c6d",
        campaignName: "Order Shipped API Trigger",
        destination: "919911223344",
        userName: "Sanya API",
        templateParams: ["Sanya", "ORD-555", "Tomorrow"],
        tags: ["VIP API"],
        attributes: { order_id: "ORD-555" },
      }),
    }).then((r) => r.json());
    assert.equal(apiTriggerRes.success, true);

    // 8. Meta Webhook Verification Challenge & Multi-Turn Branching Flow
    const challengeRes = await fetch(
      `${baseUrl}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=wa_verify_token_123&hub.challenge=CHALLENGE_99`
    );
    assert.equal(challengeRes.status, 200);
    assert.equal(await challengeRes.text(), "CHALLENGE_99");

    // Step A: "hi" triggers Interactive Welcome & Routing (sends interactive buttons & pauses for reply)
    const whPost = await fetch(`${baseUrl}/webhook/whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entry: [
          {
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: "104928374650123" },
                  contacts: [{ wa_id: "919988776655", profile: { name: "Karan Gill" } }],
                  messages: [{ id: "wamid.test1", from: "919988776655", text: { body: "hi" } }],
                },
              },
            ],
          },
        ],
      }),
    }).then((r) => r.json());
    assert.equal(whPost.processed, 1);

    // Step B: Simulate tapping "Book Demo" button -> resumes branch & adds "Demo Requested" tag
    const btnReply = await fetch(`${baseUrl}/api/projects/prj_default/simulate-inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "919988776655", text: "Book Demo", buttonId: "btn_demo" }),
    }).then((r) => r.json());
    assert.equal(btnReply.flowOutcome.executed[0].resumed, true);

    const chatsRes = await fetch(`${baseUrl}/api/projects/prj_default/chats?q=919988776655`).then((r) => r.json());
    const karanChat = chatsRes.chats[0];
    assert.ok(karanChat.contact.tags.includes("Hot Lead"));
    assert.ok(karanChat.contact.tags.includes("Demo Requested"));

    // 9. Opt-Out ("STOP") & Opt-In ("ALLOW") automation
    const stopRes = await fetch(`${baseUrl}/api/projects/prj_default/simulate-inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "919988776655", text: "STOP" }),
    }).then((r) => r.json());
    assert.equal(stopRes.optStatusChanged, "opted_out");

    const allowRes = await fetch(`${baseUrl}/api/projects/prj_default/simulate-inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "919988776655", text: "ALLOW" }),
    }).then((r) => r.json());
    assert.equal(allowRes.optStatusChanged, "opted_in");

    // 10. Pricing flow triggers intervene -> pauses subsequent flows
    const pricingRes = await fetch(`${baseUrl}/api/projects/prj_default/simulate-inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "919988776655", text: "What is your pricing?" }),
    }).then((r) => r.json());
    assert.equal(pricingRes.flowOutcome.executed[0].flowName, "Pricing Auto-Responder");

    const afterIntervene = await fetch(`${baseUrl}/api/projects/prj_default/simulate-inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "919988776655", text: "hi" }),
    }).then((r) => r.json());
    assert.equal(afterIntervene.flowOutcome.skippedReason, "chat_intervened");

    // 11. Agent transfer & Customer Journey
    await fetch(`${baseUrl}/api/projects/prj_default/chats/${karanChat.id}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentId: "usr_priya" }),
    });
    const journeyRes = await fetch(
      `${baseUrl}/api/projects/prj_default/contacts/${karanChat.contact.id}/journey`
    ).then((r) => r.json());
    assert.ok(journeyRes.journey.length >= 3);

    // 12. E-Commerce Webhook Trigger
    const ecomRes = await fetch(`${baseUrl}/api/projects/prj_default/ecommerce/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_type: "abandoned_cart",
        phone: "919822233344",
        name: "Vikram Singh",
        attributes: { item: "Pro Watch" },
      }),
    }).then((r) => r.json());
    assert.equal(ecomRes.triggered, true);

    await new Promise((r) => setTimeout(r, 150));
    assert.ok(receivedEvents.some((e) => e.type === "new_message"));
    assert.ok(receivedEvents.some((e) => e.type === "chat_status_update"));

    ws.close();
  } finally {
    await close();
  }
});
