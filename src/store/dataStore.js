import fs from "fs";
import path from "path";

const STORE_FILE = path.resolve(process.cwd(), "data/app-data.json");

function defaultState() {
  return {
    tenants: {},
    syncJournal: [],
    leadEvents: []
  };
}

export class DataStore {
  constructor(filePath = STORE_FILE) {
    this.filePath = filePath;
    this.state = defaultState();
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.persist();
        return;
      }

      const raw = fs.readFileSync(this.filePath, "utf8");
      this.state = raw ? JSON.parse(raw) : defaultState();
    } catch (error) {
      this.state = defaultState();
      this.persist();
      console.error("Failed to load data store, recreated clean store", error.message);
    }
  }

  persist() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const tempFile = `${this.filePath}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(this.state, null, 2), "utf8");
    fs.renameSync(tempFile, this.filePath);
  }

  ensureTenant(tenantId) {
    if (!tenantId) {
      throw new Error("tenantId is required");
    }

    if (!this.state.tenants[tenantId]) {
      this.state.tenants[tenantId] = {
        mappings: [],
        hubspot: {
          connected: false,
          connectedAt: null,
          token: null
        },
        contactMap: {
          byWixId: {},
          byHubSpotId: {}
        }
      };
      this.persist();
    }

    return this.state.tenants[tenantId];
  }

  getTenant(tenantId) {
    return this.ensureTenant(tenantId);
  }

  saveTenant(tenantId, updater) {
    const tenant = this.ensureTenant(tenantId);
    updater(tenant);
    this.persist();
    return tenant;
  }

  getMappings(tenantId) {
    return this.ensureTenant(tenantId).mappings;
  }

  setMappings(tenantId, mappings) {
    this.saveTenant(tenantId, (tenant) => {
      tenant.mappings = mappings;
    });
  }

  saveHubSpotToken(tenantId, encryptedToken) {
    this.saveTenant(tenantId, (tenant) => {
      tenant.hubspot.connected = true;
      tenant.hubspot.connectedAt = new Date().toISOString();
      tenant.hubspot.token = encryptedToken;
    });
  }

  clearHubSpotToken(tenantId) {
    this.saveTenant(tenantId, (tenant) => {
      tenant.hubspot.connected = false;
      tenant.hubspot.token = null;
    });
  }

  getHubSpotTokenBlob(tenantId) {
    return this.ensureTenant(tenantId).hubspot.token;
  }

  saveContactMapping(tenantId, wixContactId, hubSpotContactId) {
    this.saveTenant(tenantId, (tenant) => {
      if (wixContactId) {
        tenant.contactMap.byWixId[wixContactId] = {
          hubSpotContactId,
          updatedAt: new Date().toISOString()
        };
      }

      if (hubSpotContactId) {
        tenant.contactMap.byHubSpotId[hubSpotContactId] = {
          wixContactId,
          updatedAt: new Date().toISOString()
        };
      }
    });
  }

  getMappedHubSpotId(tenantId, wixContactId) {
    const mapped = this.ensureTenant(tenantId).contactMap.byWixId[wixContactId];
    return mapped ? mapped.hubSpotContactId : null;
  }

  getMappedWixId(tenantId, hubSpotContactId) {
    const mapped = this.ensureTenant(tenantId).contactMap.byHubSpotId[hubSpotContactId];
    return mapped ? mapped.wixContactId : null;
  }

  appendSyncRecord(record) {
    this.state.syncJournal.push(record);
    if (this.state.syncJournal.length > 2000) {
      this.state.syncJournal.splice(0, this.state.syncJournal.length - 2000);
    }
    this.persist();
  }

  hasRecentSyncMatch(matchFn) {
    for (let i = this.state.syncJournal.length - 1; i >= 0; i -= 1) {
      if (matchFn(this.state.syncJournal[i])) {
        return true;
      }
    }
    return false;
  }

  // Returns the ISO timestamp of the most recent sync record for a given entity.
  getLastSyncTimestamp(tenantId, entityType, entityId) {
    for (let i = this.state.syncJournal.length - 1; i >= 0; i -= 1) {
      const record = this.state.syncJournal[i];
      if (
        record.tenantId === tenantId &&
        record.entityType === entityType &&
        record.entityId === entityId
      ) {
        return record.at;
      }
    }
    return null;
  }

  getRecentSyncJournal(tenantId, limit = 20) {
    return this.state.syncJournal
      .filter((r) => r.tenantId === tenantId)
      .slice(-limit)
      .reverse();
  }

  getRecentLeadEvents(tenantId, limit = 20) {
    return this.state.leadEvents
      .filter((r) => r.tenantId === tenantId)
      .slice(-limit)
      .reverse();
  }

  appendLeadEvent(event) {
    this.state.leadEvents.push(event);
    if (this.state.leadEvents.length > 5000) {
      this.state.leadEvents.splice(0, this.state.leadEvents.length - 5000);
    }
    this.persist();
  }
}
