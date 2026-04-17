# API Plan - Wix ↔ HubSpot Integration

## App model
- Delivery model: Self-hosted app (backend + dashboard UI served from this service)
- Wix side: configure webhooks/events to call this app's secure endpoints
- HubSpot side: OAuth app + CRM Contacts + Webhooks subscriptions

## Feature #1 - Reliable bi-directional contact sync

### Wix APIs and events
- Wix Contacts API (create/update):
  - POST /contacts/v4/contacts
  - PATCH /contacts/v4/contacts/{contactId}
- Wix trigger source:
  - Contact created / updated event webhook sent to:
    - POST /api/webhooks/wix/contact-upsert

### HubSpot APIs and events
- OAuth 2.0:
  - GET app.hubspot.com/oauth/authorize
  - POST /oauth/v1/token (code exchange, refresh)
- Contacts API:
  - POST /crm/v3/objects/contacts/search (find by email)
  - POST /crm/v3/objects/contacts (create)
  - PATCH /crm/v3/objects/contacts/{id} (update)
  - GET /crm/v3/objects/contacts/{id} (hydrate webhook payload)
- Properties API:
  - GET /crm/v3/properties/contacts (mapping UI options)
- Webhooks:
  - HubSpot webhook subscription for contact events -> POST /api/webhooks/hubspot

### Conflict handling and loop prevention
- Conflict strategy: last-updated-wins
- External mapping storage:
  - WixContactId <-> HubSpotContactId persisted in app store
- Origin tracking:
  - Source tags: source = wix|hubspot
  - Correlation ID / sync ID stored in journal
- Infinite loop prevention:
  - Skip events marked as internally-originated
  - Deduplication window with fingerprint check
  - Idempotent writes by skipping unchanged equivalent payloads

## Feature #2 - Wix form -> HubSpot lead capture

### Chosen approach
- Approach selected: use Wix forms as UI and push submissions to HubSpot

### Wix sources
- Wix form submission webhook -> POST /api/webhooks/wix/form-submission
- Captured fields:
  - email, first name, last name, phone, custom fields
  - utm_source, utm_medium, utm_campaign, utm_term, utm_content
  - pageUrl, referrer, timestamp

### HubSpot destination
- Upsert contact in HubSpot Contacts API
- Store attribution as HubSpot contact properties:
  - utm_source, utm_medium, utm_campaign, utm_term, utm_content
  - wix_page_url, wix_referrer, wix_submission_timestamp
- Observability:
  - minimal metadata written to app leadEvents log

## Security and auth plan
- OAuth 2.0 only for HubSpot access (no API keys in browser)
- Tokens encrypted at rest and stored server-side only
- Access token refresh implemented server-side
- Least privilege HubSpot scopes:
  - crm.objects.contacts.read
  - crm.objects.contacts.write
  - oauth
- Safe logging:
  - no tokens or contact payload dumps in logs
- Endpoint auth:
  - protected with x-app-api-key + tenant context

## Field mapping UI plan
- Dashboard table model:
  - wixField
  - hubspotProperty
  - direction (wix_to_hubspot, hubspot_to_wix, bidirectional)
  - transform (none, trim, lowercase, uppercase)
- Mapping validation:
  - required columns
  - valid direction values
  - duplicate HubSpot property blocked by default
- Runtime:
  - sync engine reads stored mapping dynamically, no code change required
