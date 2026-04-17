import crypto from "crypto";
import { getWixFieldValue, mapFromHubSpotToWix, mapFromWixToHubSpot, stableFingerprint } from "./mapping.js";

// Conflict strategy: last-updated-wins.
// Returns true if incomingTs is newer than storedTs (or if no stored timestamp exists).
function isNewerOrEqual(incomingTs, storedTs) {
  if (!incomingTs) return true; // no timestamp on incoming → allow
  if (!storedTs) return true;   // no stored timestamp → allow
  return new Date(incomingTs).getTime() >= new Date(storedTs).getTime();
}

export class SyncEngine {
  constructor({ store, hubspotService, wixService, dedupeWindowMs }) {
    this.store = store;
    this.hubspotService = hubspotService;
    this.wixService = wixService;
    this.dedupeWindowMs = dedupeWindowMs;
  }

  isDuplicate({ tenantId, source, entityType, entityId, fingerprint }) {
    const now = Date.now();

    return this.store.hasRecentSyncMatch((record) => {
      if (record.tenantId !== tenantId) return false;
      if (record.source !== source) return false;
      if (record.entityType !== entityType) return false;
      if (record.entityId !== entityId) return false;
      if (record.fingerprint !== fingerprint) return false;
      return now - new Date(record.at).getTime() <= this.dedupeWindowMs;
    });
  }

  recordSync({ tenantId, source, entityType, entityId, fingerprint, syncId, correlationId }) {
    this.store.appendSyncRecord({
      tenantId,
      source,
      entityType,
      entityId,
      fingerprint,
      syncId,
      correlationId,
      at: new Date().toISOString()
    });
  }

  async syncWixContactToHubSpot({ tenantId, wixContact, correlationId }) {
    const mappings = this.store.getMappings(tenantId);
    const hubspotPayload = mapFromWixToHubSpot(wixContact, mappings);

    if (Object.keys(hubspotPayload).length === 0) {
      return { skipped: true, reason: "no-mapped-fields" };
    }

    const fingerprint = stableFingerprint(hubspotPayload);

    if (this.isDuplicate({
      tenantId,
      source: "wix",
      entityType: "contact",
      entityId: wixContact.id,
      fingerprint
    })) {
      return { skipped: true, reason: "duplicate-write" };
    }

    const mappedHubSpotId = this.store.getMappedHubSpotId(tenantId, wixContact.id);
    const syncId = crypto.randomUUID();
    const email = hubspotPayload.email || getWixFieldValue(wixContact, "email");

    if (!mappedHubSpotId && !email) {
      return { skipped: true, reason: "missing-email-for-create" };
    }

    // Conflict check: compare Wix updatedAt vs. stored last-sync timestamp.
    const lastSync = this.store.getLastSyncTimestamp(tenantId, "contact", wixContact.id);
    const wixUpdatedAt = wixContact.updatedAt || wixContact.lastActivity || null;
    if (lastSync && !isNewerOrEqual(wixUpdatedAt, lastSync)) {
      return { skipped: true, reason: "conflict-not-newer" };
    }

    // Ensure loop-tracking properties exist before writing them.
    // This is a best-effort call; it silently skips if schema scope is missing.
    await this.hubspotService.ensureContactProperties(tenantId, [
      { name: "wix_sync_origin", label: "Wix Sync Origin", groupName: "contactinformation" },
      { name: "wix_sync_id",     label: "Wix Sync ID",     groupName: "contactinformation" }
    ]);

    // Build properties, excluding wix_sync fields if they couldn't be provisioned.
    const existingProps = await this.hubspotService.listContactProperties(tenantId);
    const existingNames = new Set(existingProps.map((p) => p.name));
    const syncProps = {};
    if (existingNames.has("wix_sync_origin")) syncProps.wix_sync_origin = "wix";
    if (existingNames.has("wix_sync_id"))     syncProps.wix_sync_id = syncId;

    const upserted = await this.hubspotService.upsertContact({
      tenantId,
      externalContactId: mappedHubSpotId,
      email,
      properties: {
        ...hubspotPayload,
        ...syncProps
      }
    });

    this.store.saveContactMapping(tenantId, wixContact.id, upserted.id);

    this.recordSync({
      tenantId,
      source: "wix",
      entityType: "contact",
      entityId: wixContact.id,
      fingerprint,
      syncId,
      correlationId: correlationId || syncId
    });

    return {
      skipped: false,
      hubSpotContactId: upserted.id,
      syncId
    };
  }

  async syncHubSpotContactToWix({ tenantId, hubSpotContact, correlationId }) {
    const mappings = this.store.getMappings(tenantId);
    const wixPayload = mapFromHubSpotToWix(hubSpotContact, mappings);

    if (Object.keys(wixPayload).length === 0) {
      return { skipped: true, reason: "no-mapped-fields" };
    }

    const fingerprint = stableFingerprint(wixPayload);

    if (this.isDuplicate({
      tenantId,
      source: "hubspot",
      entityType: "contact",
      entityId: String(hubSpotContact.id),
      fingerprint
    })) {
      return { skipped: true, reason: "duplicate-write" };
    }

    // Conflict check: compare HubSpot lastmodifieddate vs. stored last-sync timestamp.
    const lastSync = this.store.getLastSyncTimestamp(tenantId, "contact", String(hubSpotContact.id));
    const hsUpdatedAt = hubSpotContact.properties?.lastmodifieddate || hubSpotContact.updatedAt || null;
    if (lastSync && !isNewerOrEqual(hsUpdatedAt, lastSync)) {
      return { skipped: true, reason: "conflict-not-newer" };
    }

    const mappedWixId = this.store.getMappedWixId(tenantId, String(hubSpotContact.id));
    const syncId = crypto.randomUUID();

    const upserted = await this.wixService.upsertContact({
      tenantId,
      wixContactId: mappedWixId,
      fields: wixPayload,
      syncMeta: {
        source: "hubspot",
        syncId,
        correlationId: correlationId || syncId
      }
    });

    if (upserted?.id) {
      this.store.saveContactMapping(tenantId, upserted.id, String(hubSpotContact.id));
    }

    this.recordSync({
      tenantId,
      source: "hubspot",
      entityType: "contact",
      entityId: String(hubSpotContact.id),
      fingerprint,
      syncId,
      correlationId: correlationId || syncId
    });

    return {
      skipped: false,
      wixContactId: upserted?.id,
      syncId
    };
  }
}
