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

export function mapFromWixToHubSpot(wixContact, mappings) {
  const properties = {};

  for (const row of mappings) {
    if (row.direction === "hubspot_to_wix") {
      continue;
    }

    const value = wixContact.fields?.[row.wixField] ?? wixContact[row.wixField];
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
