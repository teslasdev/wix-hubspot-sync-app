export class WixService {
  constructor({ config }) {
    this.config = config;
  }

  async apiCall(path, options = {}) {
    if (!this.config.wix.accessToken || !this.config.wix.siteId) {
      throw new Error("Wix API credentials are missing (WIX_ACCESS_TOKEN / WIX_SITE_ID)");
    }

    const response = await fetch(`${this.config.wix.apiBaseUrl}${path}`, {
      ...options,
      headers: {
        Authorization: this.config.wix.accessToken,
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
    const payload = {
      info: {
        name: {
          first: fields.firstName || fields.firstname || "",
          last: fields.lastName || fields.lastname || ""
        },
        emails: fields.email ? [fields.email] : undefined,
        phones: fields.phone ? [fields.phone] : undefined,
        extendedFields: {
          ...fields,
          wixSyncSource: syncMeta?.source,
          wixSyncId: syncMeta?.syncId,
          wixCorrelationId: syncMeta?.correlationId
        }
      }
    };

    if (wixContactId) {
      await this.apiCall(`/contacts/v4/contacts/${wixContactId}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      return { id: wixContactId };
    }

    const created = await this.apiCall("/contacts/v4/contacts", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    return {
      id: created?.contact?.id || created?.id || null
    };
  }
}
