import dotenv from "dotenv";

dotenv.config();

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function bool(name, fallback = false) {
  const value = process.env[name];
  if (value == null) {
    return fallback;
  }
  return value === "true";
}

export const config = {
  port: Number(process.env.PORT || 3000),
  appBaseUrl: required("APP_BASE_URL"),
  appApiKey: required("APP_API_KEY"),
  encryptionKey: required("ENCRYPTION_KEY"),
  trustProxy: bool("TRUST_PROXY", false),
  hubspot: {
    clientId: required("HUBSPOT_CLIENT_ID"),
    clientSecret: required("HUBSPOT_CLIENT_SECRET"),
    scopes: (process.env.HUBSPOT_SCOPES || "crm.objects.contacts.read crm.objects.contacts.write oauth")
      .split(" ")
      .map((scope) => scope.trim())
      .filter(Boolean),
    tokenUrl: "https://api.hubapi.com/oauth/v1/token",
    authorizeUrl: "https://app.hubspot.com/oauth/authorize",
    apiBaseUrl: "https://api.hubapi.com"
  },
  wix: {
    apiBaseUrl: process.env.WIX_API_BASE_URL || "https://www.wixapis.com",
    accessToken: process.env.WIX_ACCESS_TOKEN || "",
    siteId: process.env.WIX_SITE_ID || ""
  },
  sync: {
    dedupeWindowMs: 120000,
    conflictStrategy: "last-updated-wins"
  }
};
