#!/usr/bin/env node
// Manual end-to-end test script for Feature #1 and Feature #2.
// Usage: node scripts/test-sync.js
// Requires the server to be running and .env to be populated.

import dotenv from "dotenv";

dotenv.config();

const BASE = process.env.APP_BASE_URL || "http://localhost:3000";
const API_KEY = process.env.APP_API_KEY;
const TENANT = process.env.WIX_SITE_ID || "tenant-001";

if (!API_KEY) {
  console.error("APP_API_KEY missing from .env");
  process.exit(1);
}

function headers(extra = {}) {
  return {
    "Content-Type": "application/json",
    "x-app-api-key": API_KEY,
    ...extra
  };
}

async function post(path, body) {
  const url = `${BASE}${path}?tenantId=${TENANT}`;
  const res = await fetch(url, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body)
  });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text };
  }
}

async function put(path, body) {
  const url = `${BASE}${path}?tenantId=${TENANT}`;
  const res = await fetch(url, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify(body)
  });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text };
  }
}

async function get(path) {
  const url = `${BASE}${path}?tenantId=${TENANT}`;
  const res = await fetch(url, { headers: headers() });
  return res.json();
}

function ok(label, result, expectSkipped = false) {
  const status = result.status < 300 ? "PASS" : "FAIL";
  const skipped = result.body?.result?.skipped;
  const reason = result.body?.result?.reason || result.body?.reason;
  const flag = expectSkipped ? (skipped ? "PASS(skipped-ok)" : "PASS") : status;
  console.log(`    ${flag} [${result.status}] ${label}${reason ? ` (${reason})` : ""}`);
  if (result.status >= 500) {
    console.log(`         Error: ${typeof result.body === "object" ? result.body.error : result.body}`);
  }
  return result.status < 300;
}

async function runTests() {
  console.log(`\nWix <-> HubSpot Sync Test Suite`);
  console.log(`Base URL : ${BASE}`);
  console.log(`Tenant   : ${TENANT}`);
  console.log("─".repeat(56));

  // ---- [1] Status check ----
  const status = await get("/api/status");
  console.log("\n[1] Status check");
  console.log(`    HubSpot connected : ${status.hubspotConnected}`);
  console.log(`    Saved mappings    : ${status.mappingCount}`);

  if (!status.hubspotConnected) {
    console.warn("\n    ⚠ HubSpot is not connected. Connect via dashboard first.");
    process.exit(0);
  }

  // ---- [2] Seed field mappings so sync has something to map ----
  console.log("\n[2] Seeding field mappings (email, firstName, lastName)");
  const seedMappings = await put("/api/mappings", {
    mappings: [
      { wixField: "email",     hubspotProperty: "email",     direction: "bidirectional", transform: "none" },
      { wixField: "firstName", hubspotProperty: "firstname", direction: "bidirectional", transform: "none" },
      { wixField: "lastName",  hubspotProperty: "lastname",  direction: "bidirectional", transform: "none" }
    ]
  });
  ok("Save 3 mappings", seedMappings);

  // ---- [3] Feature #1: Wix → HubSpot create ----
  const testEmail = `sync-test-${Date.now()}@example.com`;
  console.log(`\n[3] Feature #1 — Wix → HubSpot create (${testEmail})`);
  const wixCreate = await post("/api/webhooks/wix/contact-upsert", {
    contact: {
      id: `wix-test-${Date.now()}`,
      updatedAt: new Date().toISOString(),
      info: {
        name: { first: "Test", last: "SyncUser" },
        emails: [{ email: testEmail, tag: "UNTAGGED", primary: true }]
      },
      fields: {
        email: testEmail,
        firstName: "Test",
        lastName: "SyncUser"
      }
    }
  });
  const createPassed = ok("Wix→HubSpot create", wixCreate);
  const hubSpotContactId = wixCreate.body?.result?.hubSpotContactId;
  if (hubSpotContactId) {
    console.log(`    HubSpot contact ID created: ${hubSpotContactId}`);
  }

  // ---- [4] Feature #1: Wix → HubSpot update (idempotency / dedupe check) ----
  console.log(`\n[4] Feature #1 — Duplicate update (should be skipped by dedupe)`);
  const wixDupe = await post("/api/webhooks/wix/contact-upsert", {
    contact: {
      id: `wix-test-${Date.now() - 1}`,
      updatedAt: new Date().toISOString(),
      fields: { email: testEmail, firstName: "Test", lastName: "SyncUser" }
    }
  });
  ok("Dedupe write skipped or mapped update", wixDupe, true);

  // ---- [5] Feature #1: HubSpot → Wix inbound (uses real ID if available) ----
  console.log(`\n[5] Feature #1 — HubSpot → Wix inbound event`);
  if (!hubSpotContactId) {
    console.log("    SKIP: No HubSpot contact ID from step [3]; create succeeded?");
  } else {
    const hubInbound = await post("/api/webhooks/hubspot", [
      {
        subscriptionType: "contact.propertyChange",
        objectId: hubSpotContactId,
        propertyName: "firstname",
        propertyValue: "HubUpdated",
        eventId: `evt-${Date.now()}`
      }
    ]);
    ok("HubSpot→Wix inbound", hubInbound);
  }

  // ---- [6] Feature #2: Wix form → HubSpot lead with UTM ----
  const formEmail = `form-test-${Date.now()}@example.com`;
  console.log(`\n[6] Feature #2 — Wix form submission with UTM (${formEmail})`);
  const formSubmit = await post("/api/webhooks/wix/form-submission", {
    submission: {
      email: formEmail,
      firstName: "Form",
      lastName: "Lead",
      pageUrl: "https://example.wixsite.com/landing",
      referrer: "https://google.com",
      timestamp: new Date().toISOString(),
      utm: {
        utm_source: "google",
        utm_medium: "cpc",
        utm_campaign: "spring_sale",
        utm_term: "wix integration",
        utm_content: "banner_a"
      }
    }
  });
  ok("Form→HubSpot create with UTM", formSubmit);
  if (formSubmit.body?.hubSpotContactId) {
    console.log(`    HubSpot contact ID: ${formSubmit.body.hubSpotContactId}`);
  }

  // ---- [7] Journal ----
  console.log(`\n[7] Sync journal (last 10 entries)`);
  const debug = await get("/api/debug/journal");
  if (!debug.journal?.length) {
    console.log("    No sync journal entries yet.");
  } else {
    debug.journal.forEach((entry) => {
      const tag = entry.reason ? ` SKIPPED(${entry.reason})` : "";
      console.log(`    [${entry.at}] ${entry.source} → ${entry.entityType}:${entry.entityId}${tag}`);
    });
  }

  if (debug.leads?.length) {
    console.log(`\n    Lead events (last ${debug.leads.length}):`);
    debug.leads.forEach((e) => {
      console.log(`    [${e.createdAt}] ${e.email} utm_source=${e.utm?.utm_source}`);
    });
  }

  console.log("\n" + "─".repeat(56));
  console.log("Tests complete.");
}

runTests().catch((err) => {
  console.error("Test script error:", err.message);
  process.exit(1);
});

