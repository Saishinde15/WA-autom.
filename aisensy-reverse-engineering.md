# AiSensy Reverse Engineering Report

> **Methodology & Tooling:**
> - **REA (Reverse Engineer Anything)** v7.0.0 from `C:\Users\shind\rea` (compiled via `npm run compile`) and `rea-agents@latest` (`analyze-javascript-application`).
> - **Browser & Runtime Capture:** `rea capture-browser-scenario` and `rea inspect-web-page` against `https://app.aisensy.com` (redirected to `https://www.app.aisensy.com/login`).
> - **Static JS Bundle Analysis:** Extracted 5 captured scripts (including `main.110c92d3.js`, 3,350,410 bytes) and analyzed via `rea analyze-javascript-application` plus targeted AST/regex inspection.

---

## 1. High-Level Architecture

AiSensy (`https://www.app.aisensy.com`) is a **React + Redux SPA** (Create React App / Webpack 5) with **Webpack Module Federation** for micro-frontends (e.g., AI Ads MFE at `https://www.aiads.aisensy.com/remoteEntry.js`), backed by a **microservices API** under `https://backend.aisensy.com` and **Socket.IO / Engine.IO** for real-time chat and agent collaboration.

### Core Service Origins & Microservices
| Service / Origin | Role |
|---|---|
| `https://www.app.aisensy.com` | Main React/Redux SPA |
| `https://www.aiads.aisensy.com/remoteEntry.js` | Micro-frontend (Webpack Module Federation) for Meta/Google AI Ads (`ADS_MFE_REMOTE_URL`) |
| `https://backend.aisensy.com/client/t1` | Core client REST API (projects, contacts, chats, templates, auth, billing) |
| `https://backend.aisensy.com/campaign/t1` | Campaign & broadcast execution service |
| `https://backend.aisensy.com/agents` | Agent / live-chat / Socket.IO (`engine.io`) backend |
| `https://backend.aisensy.com/ads/v1` | Click-to-WhatsApp Ads (CTWA) & ad insights API |
| `https://backend.aisensy.com/apps` | App Store / third-party integrations (Shopify, Razorpay, PayU, Instamojo, Zoho, LeadSquared) |
| `https://backend.aisensy.com/partner/t1` | Partner & white-label / BSP APIs |
| `https://backend.gingerlabs.ai` | Embedded AI Assistant widget (`GingerSettings` iframe + `postMessage` token handoff) |
| `https://mcp.aisensy.com` | MCP host (`MCP_HOST`, paired with `/auth/mcp/grant` and `/auth/mcp/grants`) |
| `https://wa.aisensy.com` / `https://create.aisensy.com` | WhatsApp short-link generator & link/QR builder |
| `whatsapp-media-library*.s3.ap-south-1.amazonaws.com` & CloudFront | Media library storage & CDN |

---

## 2. Frontend Stack & State Management

- **Framework:** React (Create React App / Webpack 5) + Material-UI (`@material-ui/core` / JSS `withStyles`).
- **State Management:** Redux with **16 domain slices** observed in action types:
  - `USER`, `FILTERS`, `SHARED`
  - `HISTORY` (live chat inbox & message pagination), `CHATSEARCH`, `TEMPSELECTUSER`
  - `CONTACTS`, `LISTS`, `UPLOADCSV`
  - `TEMPLATE`, `CAMPAIGN`, `CAMPAIGNS`, `CAMPAIGN_AGENT`
  - `ADS` (Click-to-WhatsApp Ads, lead forms, streaming ad insights)
  - `MEDIA`, `SHOPIFYEVENT`
- **Client-Side Storage (observed via REA):**
  - **IndexedDB:** `firebase-heartbeat-database` (FCM push notifications), `mixpanelBrowserDb`
  - **LocalStorage / SessionStorage:** Mixpanel (`mixpanel_distinct_id`), LogRocket (`_lr_id_`, `__lr_navigation_history_v1`), Google Ads (`_gcl_ls`), Microsoft Clarity (`_cltk`)
- **SPA Routes (19 structural routes observed):**
  - Auth & Onboarding: `/login`, `/signup`, `/setup-password/:resetToken`, `/get-started`, `/whatsapp-verify-business`
  - Projects: `/projects`, `/projects/:projectId`, `/projects/:projectId/migrate`, `/projects/:projectId/project-status`
  - App Store / Integrations: `/connect/app`, `/app/shopify/setupmessages`, `/app/shopify/shopify-checkouts`, `/ecomdiscover`, `/integrations/appstore/app/landingpage/auth`, `/integrations/appstore/app/payu/auth`, `/integrations/appstore/app/razorpay/auth`, `/projects/:projectId/integrations/appstore/app/instamojo/auth`

---

## 3. Real-Time Messaging (Socket.IO / Engine.IO)

AiSensy uses **Socket.IO** (`/engine.io`) for real-time inbox updates, agent handoff, and lock coordination. Observed socket event names include:
- **Chat & Messages:** `init`, `message`, `convoRead`, `firstMessageRemoved`, `updatedConvoParams`, `msgToWebhook`
- **Agent & Locking:** `join`, `leave`, `interveneUser`, `closeUser`, `updateAgent`, `dashboardLock`, `logoutUser`
- **Tags, Canned Messages & Attributes:** `addTag`, `removeTag`, `tagCreated`, `tagDeleted`, `cannedMessageCreated`, `cannedMessageUpdated`, `cannedMessageDeleted`, `fetchAttributes`, `resetAssistantDetails`
- **Auth:** `reverseOtpAuthenticated`

---

## 4. API Surface Summary

### Authentication & Sessions
- `/auth/login`, `/auth/google-signin`, `/auth/sso-login`, `/auth/logOut`, `/auth/logout-partner`
- `/auth/send-otp`, `/auth/verify-otp`, `/auth/reverse-otp/send`, `/auth/check-two-factor-auth`, `/auth/resend-two-factor-auth`
- `/auth/sessions`, `/auth/sessions/terminate`, `/auth/get-new-agent-token`, `/auth/modify-agent`
- `/auth/mcp/grant`, `/auth/mcp/grants`, `/client/t1/auth/recaptcha`

### WhatsApp Business Account (WABA) & Embedded Signup
- `/api/create-project`, `/api/get-projects`, `/api/get-wba-details`, `/api/sync-channel-status`
- `/api/submit-facebook-access-token`, `/api/rate-limit-connect-to-fb`
- WABA Migration: `/api/request-otp-for-migration`, `/api/validate-otp-for-migration`, `/api/submit-facebook-access-token-for-migration` (and `*-to-partner` variants)

### Inbox, Contacts, Templates & Campaigns
- **Inbox / Chat:** `/api/get-chats`, `/api/history`, `/api/history-count`, `/api/load-more-messages`, `/api/fetch-agents`, `/api/fetch-canned-messages`, `/api/dashboard-lock/`, `/api/acknowledge-dashboard-lock`
- **Contacts & Segmentation:** `/api/contacts`, `/api/contacts-count`, `/api/lists`, `/api/lists/import-status`, `/api/segments`, `/api/clone-segment`, `/api/fetch-tags`, `/api/archive-tags-and-attributes`, `/api/get-contact-segregated-opted`
- **Templates & Media:** `/api/templates`, `/api/get-matching-templates-with-status`, `/api/get-daily-template-quota`, `/api/template-analytics-report`, `/api/media-library`, `/api/recent-media-library`, `/api/get-upload-url`, `/api/save-media-details`, `/api/delete-media-details`
- **Campaigns & Flows:** `/api/fetch-campaigns`, `/campaign/list`, `/campaign/meta-audience-upload`, `/flow-builder`, `/flows/connect-catalgue`

### AI Assistant (GingerLabs)
- Embedded via an `iframe` (`srcDoc` relay) communicating with `https://backend.gingerlabs.ai/widget/embed-panel.js` or `embed-embedded.js` using `postMessage` (`GINGER_TOKEN_REQUEST`, `GINGER_TOKEN_HANDOFF_ACK`, `GINGER_WIDGET_READY`), backed by `/api/ginger/session-token` and `/api/ginger/token-handoff`.

---

## 5. Third-Party Integrations Observed

- **WhatsApp / Meta:** Facebook JS SDK (`connect.facebook.net/en_US/sdk.js`), Meta Embedded Signup (`ES_CONFIG_ID`), Direct 360dialog (`D360_SOURCE_PARAM`)
- **Billing & Payments:** Chargebee (`js.chargebee.com/v2/chargebee.js`), Razorpay, PayU, Instamojo
- **Auth & Forms:** Google OAuth / FedCM (`accounts.google.com`), Arengu (`sdk.arengu.com/forms.js`)
- **Push & Analytics:** Firebase Cloud Messaging (FCM), Mixpanel, LogRocket, WebEngage, Microsoft Clarity, Google Tag Manager / GA4, Zoho PageSense, LeadSquared, Intercom, ChartMogul, Tapfiliate, Popupsmart, Wistia
