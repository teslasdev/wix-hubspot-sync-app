import { decryptJson, encryptJson } from "../utils/crypto.js";

export class SecretManager {
  constructor({ store, encryptionKey }) {
    this.store = store;
    this.encryptionKey = encryptionKey;
  }

  setHubSpotToken(tenantId, tokenPayload) {
    const encrypted = encryptJson(tokenPayload, this.encryptionKey);
    this.store.saveHubSpotToken(tenantId, encrypted);
  }

  getHubSpotToken(tenantId) {
    const blob = this.store.getHubSpotTokenBlob(tenantId);
    if (!blob) {
      return null;
    }
    return decryptJson(blob, this.encryptionKey);
  }

  clearHubSpotToken(tenantId) {
    this.store.clearHubSpotToken(tenantId);
  }
}
