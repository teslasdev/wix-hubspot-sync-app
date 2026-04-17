export class WixService {
  constructor({ config }) {
    this.config = config;
  }

  async apiCall(path, options = {}) {
    if (!this.config.wix.accessToken || !this.config.wix.siteId) {
      throw new Error("Wix API credentials are missing (WIX_ACCESS_TOKEN / WIX_SITE_ID)");
    }

    const authHeader = this.config.wix.accessToken.startsWith("Bearer ")
      ? this.config.wix.accessToken
      : `Bearer ${this.config.wix.accessToken}`;

    const response = await fetch(`${this.config.wix.apiBaseUrl}${path}`, {
      ...options,
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        "wix-site-id": this.config.wix.siteId,
        ...(options.headers || {})
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Wix API error ${response.status}: ${body}`);
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  async upsertContact({ wixContactId, fields, syncMeta }) {
    // Ensure fields always have required values
    const firstName = fields.firstName || fields.firstname || "";
    const lastName = fields.lastName || fields.lastname || "";
    const email = fields.email || "";
    const phone = fields.phone || "";

    // Build info object, only including non-empty fields
    const info = {};

    if (firstName || lastName) {
      info.name = {
        first: firstName,
        last: lastName
      };
    }

    if (email) {
      info.emails = [
        {
          email,
          tag: "UNTAGGED",
          primary: true
        }
      ];
    }

    if (phone) {
      info.phones = [
        {
          phone,
          tag: "UNTAGGED",
          primary: true
        }
      ];
    }

    if (Object.keys(fields).length > 0) {
      info.extendedFields = {
        ...fields,
        wixSyncSource: syncMeta?.source,
        wixSyncId: syncMeta?.syncId,
        wixCorrelationId: syncMeta?.correlationId
      };
    }

    const payload = { info };

    if (wixContactId) {
      // Wix PATCH requires the current revision and at least one field to update.
      // Fetch it first. If the contact doesn't exist (404) or the ID isn't a valid GUID,
      // we can't update; the calling code should handle it as a failed update.
      let revision = null;
      try {
        const existing = await this.apiCall(`/contacts/v4/contacts/${wixContactId}`);
        revision = existing?.contact?.revision ?? existing?.revision ?? null;
      } catch (err) {
        // 404 or invalid GUID → contact not found in Wix.
        if (err.message.includes("404") || err.message.includes("not a valid GUID")) {
          // Silently return; the calling code can decide to create a new one if needed.
          return { id: wixContactId, notFound: true };
        }
        throw err;
      }

      if (revision !== null && Object.keys(info).length > 0) {
        await this.apiCall(`/contacts/v4/contacts/${wixContactId}`, {
          method: "PATCH",
          body: JSON.stringify({ contact: { revision, info } })
        });
        return { id: wixContactId };
      }
      // No info to update or no revision; skip the update.
      return { id: wixContactId, skipped: true, reason: "no-data-or-not-found" };
    }

    // POST a new contact (only if we have something to send).
    if (Object.keys(info).length === 0) {
      throw new Error("Cannot create contact: no fields provided (name, email, phone, or extendedFields)");
    }

    const created = await this.apiCall("/contacts/v4/contacts", {
      method: "POST",
      body: JSON.stringify({ contact: { info } })
    });

    return {
      id: created?.contact?.id || created?.id || null
    };
  }
}
