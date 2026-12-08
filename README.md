# WA Automation

A clean-room, full-stack **WhatsApp Business Automation Platform** built from the architectural blueprint in [aisensy-reverse-engineering.md](./aisensy-reverse-engineering.md).

## Features
- **Dashboard & Inbound Simulator:** Workspace KPIs, webhook event log, and a built-in customer message simulator to test automation flows and real-time inbox delivery without needing live Meta credentials.
- **3-Pane Live Chat Inbox (`/api/projects/:id/chats`, WebSocket `/ws`):** Real-time messaging, **Bot Active vs. Human Intervened vs. Closed** state machine, canned quick-reply snippets (`/`), approved template sending, and live tag/attribute inspection.
- **Contacts & Audience Segments:** Search, tag filtering, opt-in toggle, custom JSON attributes, CSV bulk import, and dynamic audience segments.
- **Message Templates:** Template builder (`MARKETING`, `UTILITY`, `AUTHENTICATION`) with live WhatsApp bubble preview, `{{1}}`/`{{2}}` variables, quick-reply buttons, and Meta Cloud API template sync.
- **Broadcast Campaigns:** Target all opted-in contacts, a specific tag, or a saved segment; map template variables to contact fields/attributes (`name`, `attr.city`, etc.) and track sent/delivered counts.
- **Automation Flow Builder:** Trigger workflows on `keyword_contains`, `keyword_exact`, `regex`, or `first_message` with multi-step actions (`send_text`, `send_template`, `add_tag`, `set_attribute`, `intervene`).
- **Meta WhatsApp Cloud API + Sandbox Mode:** Works immediately in **Sandbox Mode** using built-in SQLite (`node:sqlite`), or switch to **Live Mode** in **Settings** with your Meta `Phone Number ID`, `WABA ID`, `Access Token`, and `Verify Token` (`/webhook/whatsapp`).

## Quick Start

```bash
npm install
npm --prefix client install
npm run build
npm start
```

Open `http://localhost:4000` in your browser.

### Development Mode (Hot Reload)
Run the backend and Vite dev server in two terminals:
```bash
npm run dev
npm run dev:client
```

### Tests
```bash
npm test
```
