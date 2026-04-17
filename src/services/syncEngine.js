import crypto from "crypto";
import { mapFromHubSpotToWix, mapFromWixToHubSpot, stableFingerprint } from "./mapping.js";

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

    const upserted = await this.hubspotService.upsertContact({
      tenantId,
      externalContactId: mappedHubSpotId,
      email: hubspotPayload.email,
      properties: {
        ...hubspotPayload,
        wix_sync_origin: "wix",
        wix_sync_id: syncId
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
