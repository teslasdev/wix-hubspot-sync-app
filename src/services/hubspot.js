export class HubSpotService {
  constructor({ config, secretManager }) {
    this.config = config;
    this.secretManager = secretManager;
  }

  buildOAuthUrl(tenantId, state) {
    const redirectUri = `${this.config.appBaseUrl}/api/oauth/hubspot/callback`;
    const url = new URL(this.config.hubspot.authorizeUrl);
    url.searchParams.set("client_id", this.config.hubspot.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", this.config.hubspot.scopes.join(" "));
    url.searchParams.set("state", `${tenantId}:${state}`);
    return url.toString();
  }

  async exchangeCodeForToken({ code }) {
    const redirectUri = `${this.config.appBaseUrl}/api/oauth/hubspot/callback`;
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.config.hubspot.clientId,
      client_secret: this.config.hubspot.clientSecret,
      redirect_uri: redirectUri,
      code
    });

    const response = await fetch(this.config.hubspot.tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Token exchange failed: ${response.status} ${err}`);
    }

    const tokenData = await response.json();
    return {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + (tokenData.expires_in || 1800) * 1000
    };
  }

  async refreshAccessToken(refreshToken) {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.config.hubspot.clientId,
      client_secret: this.config.hubspot.clientSecret,
      refresh_token: refreshToken
    });

    const response = await fetch(this.config.hubspot.tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Token refresh failed: ${response.status} ${err}`);
    }

    const tokenData = await response.json();
    return {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || refreshToken,
      expiresAt: Date.now() + (tokenData.expires_in || 1800) * 1000
    };
  }

  async getAccessToken(tenantId) {
    const token = this.secretManager.getHubSpotToken(tenantId);
    if (!token) {
      throw new Error("HubSpot is not connected for tenant");
    }

    if (token.expiresAt - 60000 > Date.now()) {
      return token.accessToken;
    }

    const refreshed = await this.refreshAccessToken(token.refreshToken);
    this.secretManager.setHubSpotToken(tenantId, refreshed);
    return refreshed.accessToken;
  }

  async apiCall(tenantId, path, options = {}) {
    const token = await this.getAccessToken(tenantId);
    const response = await fetch(`${this.config.hubspot.apiBaseUrl}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`HubSpot API error ${response.status}: ${body}`);
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  async getContactById(tenantId, contactId, properties = []) {
    const query = new URLSearchParams();
    for (const property of properties) {
      query.append("properties", property);
    }

    const suffix = query.toString() ? `?${query.toString()}` : "";
    return this.apiCall(tenantId, `/crm/v3/objects/contacts/${contactId}${suffix}`);
  }

  async searchContactByEmail(tenantId, email) {
    if (!email) {
      return null;
    }

    const payload = {
      filterGroups: [
        {
          filters: [
            {
              propertyName: "email",
              operator: "EQ",
              value: email
            }
          ]
        }
      ],
      limit: 1
    };

    const result = await this.apiCall(tenantId, "/crm/v3/objects/contacts/search", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    return result.results?.[0] || null;
  }

  async upsertContact({ tenantId, externalContactId, email, properties }) {
    if (externalContactId) {
      return this.apiCall(tenantId, `/crm/v3/objects/contacts/${externalContactId}`, {
        method: "PATCH",
        body: JSON.stringify({ properties })
      });
    }

    const existing = await this.searchContactByEmail(tenantId, email);
    if (existing) {
      return this.apiCall(tenantId, `/crm/v3/objects/contacts/${existing.id}`, {
        method: "PATCH",
        body: JSON.stringify({ properties })
      });
    }

    return this.apiCall(tenantId, "/crm/v3/objects/contacts", {
      method: "POST",
      body: JSON.stringify({ properties })
    });
  }

  async ensureContactProperties(tenantId, propertyDefs) {
    const existing = await this.listContactProperties(tenantId);
    const existingNames = new Set(existing.map((p) => p.name));

    for (const def of propertyDefs) {
      if (existingNames.has(def.name)) {
        continue;
      }

      try {
        await this.apiCall(tenantId, "/crm/v3/properties/contacts", {
          method: "POST",
          body: JSON.stringify({
            name: def.name,
            label: def.label,
            type: def.type || "string",
            fieldType: def.fieldType || "text",
            groupName: def.groupName || "contactinformation",
            description: def.description || ""
          })
        });
      } catch (err) {
        // 409 / "already exists" — race or cache miss, safe to ignore.
        if (err.message.includes("already exists") || err.message.includes("PROPERTY_EXISTS")) {
          continue;
        }
        // 403 means the OAuth token lacks crm.schemas.contacts.write scope.
        // Log a warning and skip — sync will still work, but loop-tag properties
        // won't be written until the user adds the scope and reconnects.
        if (err.message.includes("403") || err.message.includes("MISSING_SCOPES")) {
          console.warn(`[HubSpot] Cannot provision property '${def.name}': missing schema scope. Skipping.`);
          continue;
        }
        throw err;
      }
    }
  }

  async listContactProperties(tenantId) {
    const result = await this.apiCall(tenantId, "/crm/v3/properties/contacts");
    return result.results || [];
  }
}
