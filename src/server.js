import crypto from "crypto";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import { config } from "./config.js";
import { requireApiKey, requireTenant } from "./middleware/auth.js";
import { HubSpotService } from "./services/hubspot.js";
import { validateMappings } from "./services/mapping.js";
import { SecretManager } from "./services/secretManager.js";
import { SyncEngine } from "./services/syncEngine.js";
import { WixService } from "./services/wix.js";
import { DataStore } from "./store/dataStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
if (config.trustProxy) {
  app.set("trust proxy", true);
}

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

const store = new DataStore();
const secretManager = new SecretManager({ store, encryptionKey: config.encryptionKey });
const hubspotService = new HubSpotService({ config, secretManager });
const wixService = new WixService({ config });
const syncEngine = new SyncEngine({
  store,
  hubspotService,
  wixService,
  dedupeWindowMs: config.sync.dedupeWindowMs
});

app.locals.config = config;

function nowIso() {
  return new Date().toISOString();
}

function getStateNonce() {
  return crypto.randomBytes(12).toString("hex");
}

function parseState(input) {
  const [tenantId, nonce] = String(input || "").split(":");
  if (!tenantId || !nonce) {
    throw new Error("Invalid OAuth state");
  }
  return { tenantId, nonce };
}

app.get("/api/health", (_req, res) => {
  return res.json({
    ok: true,
    conflictStrategy: config.sync.conflictStrategy,
    now: nowIso()
  });
});

app.get("/api/default-tenant", (_req, res) => {
  return res.json({
    tenantId: config.wix.siteId || ""
  });
});

app.get("/api/oauth/hubspot/start", requireApiKey, requireTenant, (req, res) => {
  const nonce = getStateNonce();
  const oauthUrl = hubspotService.buildOAuthUrl(req.tenantId, nonce);
  return res.redirect(oauthUrl);
});

app.get("/api/oauth/hubspot/callback", async (req, res) => {
  try {
    const code = req.query.code;
    const state = req.query.state;
    if (!code || !state) {
      return res.status(400).send("Missing code or state");
    }

    const { tenantId } = parseState(state);
    const token = await hubspotService.exchangeCodeForToken({ code: String(code) });
    secretManager.setHubSpotToken(tenantId, token);

    return res.redirect(`/index.html?connected=1&tenantId=${encodeURIComponent(tenantId)}`);
  } catch (error) {
    return res.status(500).send(`OAuth callback failed: ${error.message}`);
  }
});

app.post("/api/oauth/hubspot/disconnect", requireApiKey, requireTenant, (req, res) => {
  secretManager.clearHubSpotToken(req.tenantId);
  return res.json({ ok: true, disconnected: true });
});

app.get("/api/status", requireApiKey, requireTenant, (req, res) => {
  const tenant = store.getTenant(req.tenantId);
  return res.json({
    tenantId: req.tenantId,
    hubspotConnected: tenant.hubspot.connected,
    connectedAt: tenant.hubspot.connectedAt,
    mappingCount: tenant.mappings.length
  });
});

app.get("/api/mappings", requireApiKey, requireTenant, (req, res) => {
  return res.json({ mappings: store.getMappings(req.tenantId) });
});

app.put("/api/mappings", requireApiKey, requireTenant, (req, res) => {
  const mappings = Array.isArray(req.body?.mappings) ? req.body.mappings : [];
  const check = validateMappings(mappings);
  if (!check.ok) {
    return res.status(400).json({ error: "Invalid mappings", details: check.errors });
  }

  store.setMappings(req.tenantId, mappings);
  return res.json({ ok: true, mappingsSaved: mappings.length });
});

app.get("/api/mappings/options", requireApiKey, requireTenant, async (req, res) => {
  try {
    const hubspotProperties = await hubspotService.listContactProperties(req.tenantId);
    return res.json({
      wixFields: [
        "email",
        "firstName",
        "lastName",
        "phone",
        "company",
        "jobTitle",
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        "pageUrl",
        "referrer"
      ],
      hubspotProperties: hubspotProperties.map((property) => ({
        name: property.name,
        label: property.label || property.name
      }))
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post("/api/webhooks/wix/contact-upsert", requireApiKey, requireTenant, async (req, res) => {
  try {
    const wixContact = req.body?.contact;
    if (!wixContact?.id) {
      return res.status(400).json({ error: "contact.id is required" });
    }

    if (req.body?.syncMeta?.source === "hubspot") {
      return res.json({ ok: true, ignored: true, reason: "originated-from-hubspot" });
    }

    const result = await syncEngine.syncWixContactToHubSpot({
      tenantId: req.tenantId,
      wixContact,
      correlationId: req.body?.syncMeta?.correlationId
    });

    return res.json({ ok: true, result });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post("/api/webhooks/hubspot", requireApiKey, requireTenant, async (req, res) => {
  try {
    const events = Array.isArray(req.body) ? req.body : [];
    const outcomes = [];

    for (const event of events) {
      if (event.subscriptionType && !String(event.subscriptionType).includes("contact")) {
        continue;
      }

      if (event.propertyName === "wix_sync_origin") {
        continue;
      }

      const objectId = event.objectId;
      if (!objectId) {
        continue;
      }

      const mappings = store.getMappings(req.tenantId);
      const mappedHubSpotProperties = Array.from(
        new Set([
          ...mappings.map((row) => row.hubspotProperty),
          "email",
          "firstname",
          "lastname",
          "phone",
          "wix_sync_origin",
          "wix_sync_id"
        ])
      );

      const contact = await hubspotService.getContactById(req.tenantId, objectId, mappedHubSpotProperties);

      if (contact?.properties?.wix_sync_origin === "wix") {
        continue;
      }

      const result = await syncEngine.syncHubSpotContactToWix({
        tenantId: req.tenantId,
        hubSpotContact: contact,
        correlationId: event.eventId || event.changeSource || undefined
      });

      outcomes.push({ objectId, ...result });
    }

    return res.json({ ok: true, outcomes });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.post("/api/webhooks/wix/form-submission", requireApiKey, requireTenant, async (req, res) => {
  try {
    const submission = req.body?.submission;
    if (!submission) {
      return res.status(400).json({ error: "submission payload is required" });
    }

    const email = submission.email || submission.fields?.email;
    if (!email) {
      return res.status(400).json({ error: "submission email is required" });
    }

    // Auto-provision custom HubSpot contact properties required for attribution.
    // Silently skips any property that can't be created due to missing schema scope.
    const customPropDefs = [
      { name: "utm_source",               label: "UTM Source",               groupName: "contactinformation" },
      { name: "utm_medium",               label: "UTM Medium",               groupName: "contactinformation" },
      { name: "utm_campaign",             label: "UTM Campaign",             groupName: "contactinformation" },
      { name: "utm_term",                 label: "UTM Term",                 groupName: "contactinformation" },
      { name: "utm_content",              label: "UTM Content",              groupName: "contactinformation" },
      { name: "wix_page_url",             label: "Wix Page URL",             groupName: "contactinformation" },
      { name: "wix_referrer",             label: "Wix Referrer",             groupName: "contactinformation" },
      { name: "wix_submission_timestamp", label: "Wix Submission Timestamp", groupName: "contactinformation" }
    ];
    await hubspotService.ensureContactProperties(req.tenantId, customPropDefs);

    // Fetch which properties actually exist so we don't write to non-existent ones.
    const existingProps = await hubspotService.listContactProperties(req.tenantId);
    const existingPropNames = new Set(existingProps.map((p) => p.name));

    // Build full properties object, then strip out any custom ones that don't exist
    // in this HubSpot portal (happens when schema scope is missing).
    const allProperties = {
      email,
      firstname: submission.firstName || submission.fields?.firstName || "",
      lastname: submission.lastName || submission.fields?.lastName || "",
      phone: submission.phone || submission.fields?.phone || "",
      company: submission.fields?.company || "",
      jobtitle: submission.fields?.jobTitle || "",
      utm_source: submission.utm?.utm_source || "",
      utm_medium: submission.utm?.utm_medium || "",
      utm_campaign: submission.utm?.utm_campaign || "",
      utm_term: submission.utm?.utm_term || "",
      utm_content: submission.utm?.utm_content || "",
      wix_page_url: submission.pageUrl || "",
      wix_referrer: submission.referrer || "",
      wix_submission_timestamp: submission.timestamp || nowIso(),
      lifecyclestage: "lead"
    };

    // Standard properties always exist; custom ones only if provisioned.
    const standardProps = new Set(["email", "firstname", "lastname", "phone", "company", "jobtitle", "lifecyclestage"]);
    const properties = Object.fromEntries(
      Object.entries(allProperties).filter(
        ([k]) => standardProps.has(k) || existingPropNames.has(k)
      )
    );

    const upserted = await hubspotService.upsertContact({
      tenantId: req.tenantId,
      email,
      properties
    });

    store.appendLeadEvent({
      tenantId: req.tenantId,
      email,
      hubSpotContactId: upserted.id,
      pageUrl: allProperties.wix_page_url,
      referrer: allProperties.wix_referrer,
      utm: {
        utm_source: allProperties.utm_source,
        utm_medium: allProperties.utm_medium,
        utm_campaign: allProperties.utm_campaign,
        utm_term: allProperties.utm_term,
        utm_content: allProperties.utm_content
      },
      createdAt: nowIso()
    });

    return res.json({ ok: true, hubSpotContactId: upserted.id });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get("/api/debug/journal", requireApiKey, requireTenant, (req, res) => {
  const limit = Math.min(Number(req.query.limit || 20), 200);
  const journal = store.getRecentSyncJournal(req.tenantId, limit);
  const leads = store.getRecentLeadEvents(req.tenantId, limit);
  return res.json({ journal, leads });
});

app.use(express.static(path.resolve(__dirname, "../public")));

app.listen(config.port, () => {
  console.log(`Wix ↔ HubSpot sync server is running on port ${config.port}`);
});
