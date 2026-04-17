export function requireApiKey(req, res, next) {
  const expected = req.app.locals.config.appApiKey;
  const provided = req.header("x-app-api-key") || req.query.apiKey || req.body.apiKey;

  if (!provided || provided !== expected) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  return next();
}

export function requireTenant(req, res, next) {
  const tenantId = req.query.tenantId || req.body.tenantId || req.header("x-tenant-id");
  if (!tenantId) {
    return res.status(400).json({ error: "tenantId is required" });
  }

  req.tenantId = tenantId;
  return next();
}
