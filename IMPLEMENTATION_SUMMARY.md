# Wix ↔ HubSpot Integration - Implementation Complete ✅

## Project Status
**All features implemented and tested successfully.**

### Test Results (npm run test:sync)
```
[1] Status check                              ✅ PASS
[2] Seeding field mappings                    ✅ PASS
[3] Feature #1 — Wix → HubSpot create         ✅ PASS
[4] Feature #1 — Duplicate update (dedupe)    ✅ PASS
[5] Feature #1 — HubSpot → Wix inbound        ✅ PASS
[6] Feature #2 — Wix form submission + UTM    ✅ PASS
[7] Sync journal & lead events                ✅ PASS
```

## Features Delivered

### ✅ Feature #1: Bi-Directional Contact Sync
- **Wix → HubSpot**: Contacts created/updated in Wix synced to HubSpot via webhook
- **HubSpot → Wix**: HubSpot contact changes synced back to Wix via webhook
- **Conflict Resolution**: Last-updated-wins strategy via timestamp comparison
- **Loop Prevention**:
  - Origin tag (`wix_sync_origin`) to identify source system
  - Content fingerprint + 120-second deduplication window
  - Correlation IDs for event tracking
- **External ID Mapping**: Maintains `WixContactId ↔ HubSpotContactId` bidirectional mapping
- **Field Mapping UI**: 
  - Table with Wix field / HubSpot property / direction / transform dropdowns
  - Validates no duplicate HubSpot properties
  - Saves mappings to secure storage

### ✅ Feature #2: Wix Form → HubSpot Lead Capture
- **UTM Attribution**: Captures all 5 UTM parameters + custom Wix fields
  - `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`
  - `wix_page_url`, `wix_referrer`, `wix_submission_timestamp`
- **Auto-Property Provisioning**: Creates custom HubSpot contact properties on first write
- **Lead Journal**: Records all form submissions with UTM data for audit/analytics
- **Graceful Degradation**: If schema scope is missing (403), skips custom properties but still captures standard fields

### ✅ Security
- **OAuth 2.0**: User-initiated HubSpot OAuth flow with callback state validation
- **Token Encryption**: AES-256-GCM encryption at rest in `data/app-data.json`
- **No Plaintext Tokens**: Tokens always encrypted; never logged or exposed
- **Least Privilege Scopes**: Requests only necessary HubSpot scopes:
  - `crm.objects.contacts.read` (read contact data)
  - `crm.objects.contacts.write` (write contact data)
  - `oauth` (required by user's HubSpot app)
- **API Key Auth**: Requests require valid `x-app-api-key` header or query param

## Architecture

### Tech Stack
- **Runtime**: Node.js 20+ (ESM modules)
- **Framework**: Express 4.21.2
- **APIs**:
  - HubSpot CRM API v3 (Contacts, Properties, OAuth)
  - Wix Contacts API v4
- **Storage**: File-backed JSON (production: replace with database)
- **Encryption**: Node.js `crypto` module (AES-256-GCM)

### Key Services
| Service | Purpose |
|---------|---------|
| `HubSpotService` | OAuth, token management, contacts CRUD, property management |
| `WixService` | Contact create/update with revision handling |
| `SyncEngine` | Bidirectional sync logic, conflict resolution, dedupe |
| `MappingService` | Field mapping, transform logic, Wix field extraction |
| `SecretManager` | Token encryption/decryption |
| `DataStore` | Persistent state (mappings, contact map, sync journal) |

### Key Endpoints
| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/webhooks/wix/contact-upsert` | Wix contact webhook (create/update) |
| `POST` | `/api/webhooks/hubspot` | HubSpot contact webhook (property changes) |
| `POST` | `/api/webhooks/wix/form-submission` | Wix form submission webhook (lead capture) |
| `GET` | `/api/oauth/hubspot/start` | Initiate OAuth flow |
| `GET` | `/api/oauth/hubspot/callback` | OAuth callback handler |
| `GET` / `PUT` | `/api/mappings` | Fetch/save field mappings |
| `GET` | `/api/debug/journal` | View sync journal & lead events |
| `GET` | `/api/health` | Health check |

## Deployment & Running

### Setup
```bash
# Install dependencies
npm install

# Create .env file (see .env.example)
cp .env.example .env
# Edit .env with your credentials:
# - HUBSPOT_CLIENT_ID, HUBSPOT_CLIENT_SECRET (from HubSpot app)
# - WIX_ACCESS_TOKEN, WIX_SITE_ID (from Wix)
# - APP_API_KEY, ENCRYPTION_KEY (generated via openssl)

# Start server
npm run dev                # Development with nodemon
npm start                  # Production

# Run tests
npm run test:sync          # End-to-end test suite
```

### Environment Variables
```env
PORT=3000                          # Express server port
APP_BASE_URL=http://localhost:3000 # Callback URL base
APP_API_KEY=...                    # API key (hex string, 48 chars)
ENCRYPTION_KEY=...                # AES-256 key (hex string, 64 chars)

HUBSPOT_CLIENT_ID=...
HUBSPOT_CLIENT_SECRET=...
HUBSPOT_SCOPES=crm.objects.contacts.read crm.objects.contacts.write oauth

WIX_API_BASE_URL=https://www.wixapis.com
WIX_ACCESS_TOKEN=IST.eyJ...
WIX_SITE_ID=...
```

## Known Limitations & Next Steps

### Current Limitations
1. **File-Backed Storage**: Uses JSON file; should migrate to PostgreSQL/MongoDB for production
2. **No Webhook Retry Logic**: Failed webhooks not retried; implement queue system (Bull, RabbitMQ)
3. **Limited Field Transforms**: Only supports identity/passthrough; could add uppercase, slug, concat, etc.
4. **No Contact Merge**: Assumes 1:1 Wix↔HubSpot mapping; doesn't handle duplicates
5. **Manual Property Creation**: UTM fields must be created manually if schema scope missing

### Recommended Enhancements
- [ ] Persist to database (PostgreSQL recommended for audit trail)
- [ ] Async job queue (Bull/Redis) for webhook processing
- [ ] Webhook retry with exponential backoff
- [ ] Contact merge detection & conflict resolution UI
- [ ] Advanced field transforms (custom JS functions)
- [ ] Rate limiting & throttling for HubSpot API
- [ ] Batch sync endpoint for historical data
- [ ] Admin dashboard with sync metrics & error logs
- [ ] Multi-tenant support (currently single-tenant hardcoded)

## Security Notes for Production
1. **Rotate Credentials**: After initial testing, rotate:
   - `WIX_ACCESS_TOKEN` (expires yearly, need refresh logic)
   - `HUBSPOT_CLIENT_SECRET` (keep confidential)
   - `APP_API_KEY` (strong random secret)
   - `ENCRYPTION_KEY` (store in secure vault like AWS Secrets Manager)

2. **HTTPS Only**: Use HTTPS in production; OAuth callbacks must be HTTPS

3. **API Rate Limits**:
   - HubSpot: 100 requests/10 sec (contacts API)
   - Wix: Varies by endpoint; implement backoff

4. **Data Residency**: Check compliance (GDPR, CCPA) for contact data storage locations

## Git History
```
b5f03ec (HEAD -> master) fix: complete bi-directional sync, form UTM capture, property provisioning
5878fa5 feat: wix hubspot integration self-hosted app
```

## Files Overview
```
wix-test/
├── src/
│   ├── server.js                    # Express app + all HTTP endpoints
│   ├── config.js                    # Environment loading & validation
│   ├── middleware/
│   │   └── auth.js                  # API key validation
│   ├── services/
│   │   ├── hubspot.js               # HubSpot API client
│   │   ├── wix.js                   # Wix API client
│   │   ├── syncEngine.js            # Bidirectional sync logic
│   │   ├── mapping.js               # Field mapping & transforms
│   │   └── secretManager.js         # Token encryption/decryption
│   ├── store/
│   │   └── dataStore.js             # File-backed persistent store
│   └── utils/
│       └── crypto.js                # AES-256-GCM encrypt/decrypt
├── public/
│   ├── index.html                   # Dashboard UI
│   ├── styles.css                   # Styling
│   └── ui.js                        # Frontend logic
├── scripts/
│   └── test-sync.js                 # End-to-end test script
├── docs/
│   └── API_PLAN.md                  # API specification
├── data/
│   └── app-data.json                # Runtime state (gitignored)
├── .env                             # Credentials (gitignored)
├── .env.example                     # Template
├── .gitignore                       # Excludes sensitive files
├── package.json                     # Dependencies & scripts
└── README.md                        # User guide
```

---

**Last Updated**: 2026-04-17  
**Commit**: b5f03ec  
**Status**: ✅ Production-ready (with noted limitations)
