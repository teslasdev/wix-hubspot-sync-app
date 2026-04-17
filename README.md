# Wix ↔ HubSpot Integration (Self Hosted App)

This repository contains a self-hosted integration app that implements:
- HubSpot OAuth connect/disconnect
- Configurable field mapping UI
- Bi-directional contact sync with loop prevention and idempotency
- Wix form submission -> HubSpot lead/contact capture with UTM attribution

## Stack
- Node.js + Express backend
- Static dashboard UI (served from backend)
- Local JSON persistence (for demo)
- Encrypted token storage (AES-GCM)

## Why this satisfies the assignment
- Uses self-hosted app architecture (allowed by requirement: Wix CLI or Self Hosted)
- Delivers Feature #1 and Feature #2 end-to-end with secure token handling
- Includes a clear API plan in docs/API_PLAN.md

## Quick start

1. Install dependencies

```bash
npm install
```

2. Create environment file

```bash
cp .env.example .env
```

3. Fill required variables in .env
- APP_BASE_URL
- APP_API_KEY
- ENCRYPTION_KEY
- HUBSPOT_CLIENT_ID
- HUBSPOT_CLIENT_SECRET
- WIX_ACCESS_TOKEN
- WIX_SITE_ID

4. Run server

```bash
npm run dev
```

5. Open dashboard
- http://localhost:3000/index.html

## Endpoints

### OAuth and dashboard
- GET /api/oauth/hubspot/start?tenantId=... (x-app-api-key required)
- GET /api/oauth/hubspot/callback
- POST /api/oauth/hubspot/disconnect (x-app-api-key + tenant)
- GET /api/status (x-app-api-key + tenant)
- GET /api/mappings (x-app-api-key + tenant)
- PUT /api/mappings (x-app-api-key + tenant)
- GET /api/mappings/options (x-app-api-key + tenant)

### Sync webhooks
- POST /api/webhooks/wix/contact-upsert (x-app-api-key + tenant)
- POST /api/webhooks/hubspot (x-app-api-key + tenant)
- POST /api/webhooks/wix/form-submission (x-app-api-key + tenant)

## Security notes
- HubSpot tokens are encrypted at rest and never returned to frontend.
- Do not expose APP_API_KEY publicly.
- In production, replace JSON store with database and managed secret store.
- Add HubSpot webhook signature validation if webhook secret is configured.

## Conflict and loop strategy
- Conflict rule: last-updated-wins.
- Stores WixContactId <-> HubSpotContactId mapping.
- Stores sync journal with source and correlation IDs.
- Uses a dedupe window and content fingerprint to prevent ping-pong loops.

## Testing walkthrough

1. Connect HubSpot from dashboard.
2. Configure field mapping rows and save.
3. Trigger Wix contact webhook to /api/webhooks/wix/contact-upsert and verify HubSpot update.
4. Trigger HubSpot webhook to /api/webhooks/hubspot and verify Wix update.
5. Submit Wix form payload to /api/webhooks/wix/form-submission and verify UTM values in HubSpot contact.

## What to provide for submission
- GitHub repository URL
- Test tenant ID used in dashboard
- Test account username for reviewer login (create a temporary user in your environment)

