function normalize(value) {
  if (typeof value === "string") {
    return value.trim();
  }
  return value;
}

function applyTransform(value, transform) {
  if (value == null) {
    return value;
  }

  if (transform === "trim") {
    return String(value).trim();
  }

  if (transform === "lowercase") {
    return String(value).toLowerCase();
  }

  if (transform === "uppercase") {
    return String(value).toUpperCase();
  }

  return value;
}

export function validateMappings(mappings) {
  const errors = [];
  const hubSpotTargets = new Set();

  mappings.forEach((row, index) => {
    if (!row.wixField || !row.hubspotProperty || !row.direction) {
      errors.push(`Row ${index + 1}: wixField, hubspotProperty and direction are required`);
      return;
    }

    if (!["wix_to_hubspot", "hubspot_to_wix", "bidirectional"].includes(row.direction)) {
      errors.push(`Row ${index + 1}: invalid direction`);
      return;
    }

    if (hubSpotTargets.has(row.hubspotProperty)) {
      errors.push(`Row ${index + 1}: duplicate HubSpot property ${row.hubspotProperty}`);
      return;
    }

    hubSpotTargets.add(row.hubspotProperty);
  });

  return {
    ok: errors.length === 0,
    errors
  };
}

function firstArrayValue(items, key) {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  const first = items[0];
  if (first == null) {
    return null;
  }

  if (typeof first === "string") {
    return first;
  }

  if (typeof first === "object") {
    return first[key] ?? first.value ?? null;
  }

  return null;
}

export function getWixFieldValue(wixContact, fieldName) {
  const direct = wixContact?.fields?.[fieldName] ?? wixContact?.[fieldName];
  if (direct != null) {
    return direct;
  }

  if (fieldName === "email") {
    return (
      wixContact?.primaryInfo?.email ||
      firstArrayValue(wixContact?.info?.emails, "email") ||
      wixContact?.info?.email ||
      null
    );
  }

  if (fieldName === "firstName") {
    return wixContact?.info?.name?.first || wixContact?.name?.first || null;
  }

  if (fieldName === "lastName") {
    return wixContact?.info?.name?.last || wixContact?.name?.last || null;
  }

  if (fieldName === "phone") {
    return (
      wixContact?.primaryInfo?.phone ||
      firstArrayValue(wixContact?.info?.phones, "phone") ||
      wixContact?.info?.phone ||
      null
    );
  }

  if (fieldName === "company") {
    return wixContact?.info?.company || null;
  }

  if (fieldName === "jobTitle") {
    return wixContact?.info?.jobTitle || null;
  }

  return null;
}

export function mapFromWixToHubSpot(wixContact, mappings) {
  const properties = {};

  for (const row of mappings) {
    if (row.direction === "hubspot_to_wix") {
      continue;
    }

    const value = getWixFieldValue(wixContact, row.wixField);
    if (value == null) {
      continue;
    }

    properties[row.hubspotProperty] = applyTransform(normalize(value), row.transform);
  }

  return properties;
}

export function mapFromHubSpotToWix(hubSpotContact, mappings) {
  const fields = {};
  const source = hubSpotContact.properties || {};

  for (const row of mappings) {
    if (row.direction === "wix_to_hubspot") {
      continue;
    }

    const value = source[row.hubspotProperty];
    if (value == null) {
      continue;
    }

    fields[row.wixField] = applyTransform(normalize(value), row.transform);
  }

  return fields;
}

export function stableFingerprint(obj) {
  const sorted = Object.keys(obj)
    .sort()
    .reduce((acc, key) => {
      acc[key] = obj[key];
      return acc;
    }, {});

  return JSON.stringify(sorted);
}
