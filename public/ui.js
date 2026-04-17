const tenantIdEl = document.getElementById("tenantId");
const apiKeyEl = document.getElementById("apiKey");
const statusText = document.getElementById("statusText");
const mappingBody = document.getElementById("mappingBody");
const rowTemplate = document.getElementById("mappingRowTemplate");

let wixOptions = [];
let hubspotOptions = [];

function getTenantId() {
  return tenantIdEl.value.trim();
}

function getApiKey() {
  return apiKeyEl.value.trim();
}

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusText.style.color = isError ? "#b42318" : "#5f584e";
}

async function api(path, { method = "GET", body } = {}) {
  const tenantId = getTenantId();
  const apiKey = getApiKey();

  if (!tenantId || !apiKey) {
    throw new Error("Tenant ID and API key are required");
  }

  const url = new URL(path, window.location.origin);
  url.searchParams.set("tenantId", tenantId);

  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-app-api-key": apiKey
    },
    body: body ? JSON.stringify(body) : undefined
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed: ${response.status}`);
  }

  return response.json();
}

function buildSelect(selectEl, options, selectedValue) {
  selectEl.innerHTML = "";
  for (const option of options) {
    const el = document.createElement("option");
    el.value = option.value;
    el.textContent = option.label;
    if (selectedValue === option.value) {
      el.selected = true;
    }
    selectEl.appendChild(el);
  }
}

function addMappingRow(row = {}) {
  const fragment = rowTemplate.content.cloneNode(true);
  const tr = fragment.querySelector("tr");

  const wixFieldSelect = tr.querySelector('select[data-key="wixField"]');
  const hubspotPropertySelect = tr.querySelector('select[data-key="hubspotProperty"]');
  const directionSelect = tr.querySelector('select[data-key="direction"]');
  const transformSelect = tr.querySelector('select[data-key="transform"]');

  buildSelect(
    wixFieldSelect,
    wixOptions.map((field) => ({ value: field, label: field })),
    row.wixField
  );
  buildSelect(
    hubspotPropertySelect,
    hubspotOptions.map((field) => ({ value: field.name, label: field.label })),
    row.hubspotProperty
  );

  directionSelect.value = row.direction || "bidirectional";
  transformSelect.value = row.transform || "none";

  tr.querySelector(".delete-row").addEventListener("click", () => {
    tr.remove();
  });

  mappingBody.appendChild(fragment);
}

function readMappingsFromTable() {
  const rows = Array.from(mappingBody.querySelectorAll("tr"));
  const mappings = [];

  rows.forEach((row, index) => {
    const wixField = row.querySelector('select[data-key="wixField"]').value;
    const hubspotProperty = row.querySelector('select[data-key="hubspotProperty"]').value;
    const direction = row.querySelector('select[data-key="direction"]').value;
    const transform = row.querySelector('select[data-key="transform"]').value;

    // Ignore rows that are fully blank.
    if (!wixField && !hubspotProperty) {
      return;
    }

    if (!wixField || !hubspotProperty || !direction) {
      throw new Error(`Row ${index + 1} is incomplete. Choose Wix field, HubSpot property, and direction.`);
    }

    mappings.push({
      wixField,
      hubspotProperty,
      direction,
      transform
    });
  });

  return mappings;
}

async function loadStatus() {
  const status = await api("/api/status");
  const connection = status.hubspotConnected ? "Connected" : "Disconnected";
  setStatus(`HubSpot: ${connection}. Saved mappings: ${status.mappingCount}`);
}

async function loadMappingsAndOptions() {
  const [{ wixFields, hubspotProperties }, { mappings }] = await Promise.all([
    api("/api/mappings/options"),
    api("/api/mappings")
  ]);

  wixOptions = wixFields;
  hubspotOptions = hubspotProperties;

  mappingBody.innerHTML = "";

  if (!mappings.length) {
    addMappingRow();
    return;
  }

  for (const mapping of mappings) {
    addMappingRow(mapping);
  }
}

async function connectHubSpot() {
  const tenantId = getTenantId();
  const apiKey = getApiKey();
  if (!tenantId || !apiKey) {
    throw new Error("Tenant ID and API key are required");
  }

  const url = new URL("/api/oauth/hubspot/start", window.location.origin);
  url.searchParams.set("tenantId", tenantId);
  url.searchParams.set("apiKey", apiKey);

  window.location.href = url.toString();
}

async function disconnectHubSpot() {
  await api("/api/oauth/hubspot/disconnect", { method: "POST" });
  setStatus("HubSpot disconnected");
}

async function saveMappings() {
  const mappings = readMappingsFromTable();
  await api("/api/mappings", {
    method: "PUT",
    body: { mappings }
  });
  setStatus(`Saved ${mappings.length} mapping rows`);
}

async function bootstrapTenantFromQuery() {
  const url = new URL(window.location.href);
  const queryTenantId = url.searchParams.get("tenantId");
  const savedTenantId = localStorage.getItem("tenantId");

  if (queryTenantId) {
    tenantIdEl.value = queryTenantId;
  } else if (savedTenantId) {
    tenantIdEl.value = savedTenantId;
  } else {
    try {
      const response = await fetch("/api/default-tenant");
      if (response.ok) {
        const data = await response.json();
        if (data.tenantId) {
          tenantIdEl.value = data.tenantId;
        }
      }
    } catch (_error) {
      // Keep tenant empty if default lookup fails.
    }
  }

  if (url.searchParams.get("connected") === "1") {
    setStatus("HubSpot connected successfully");
  }
}

tenantIdEl.addEventListener("input", () => {
  const value = tenantIdEl.value.trim();
  if (value) {
    localStorage.setItem("tenantId", value);
  }
});

document.getElementById("loadStatus").addEventListener("click", async () => {
  try {
    await loadStatus();
    await loadMappingsAndOptions();
  } catch (error) {
    setStatus(error.message, true);
  }
});

document.getElementById("addRow").addEventListener("click", () => addMappingRow());

document.getElementById("connectHubspot").addEventListener("click", async () => {
  try {
    await connectHubSpot();
  } catch (error) {
    setStatus(error.message, true);
  }
});

document.getElementById("disconnectHubspot").addEventListener("click", async () => {
  try {
    await disconnectHubSpot();
  } catch (error) {
    setStatus(error.message, true);
  }
});

document.getElementById("saveMappings").addEventListener("click", async () => {
  try {
    await saveMappings();
  } catch (error) {
    setStatus(error.message, true);
  }
});

bootstrapTenantFromQuery();
