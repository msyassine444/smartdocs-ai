/**
 * Strip keys starting with "$" or containing "." from incoming objects to prevent NoSQL injection.
 */
export function sanitizeObject(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObject(item));
  }
  if (!value || typeof value !== "object" || Buffer.isBuffer(value) || value instanceof Date) {
    return value;
  }

  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    if (key.startsWith("$") || key.includes(".") || ["__proto__", "prototype", "constructor"].includes(key)) continue;
    clean[key] = sanitizeObject(val);
  }
  return clean;
}

export function sanitizeInputs(req, _res, next) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    req.body = sanitizeObject(req.body);
  }
  if (req.query && typeof req.query === "object") {
    req.query = sanitizeObject(req.query);
  }
  if (req.params && typeof req.params === "object") {
    req.params = sanitizeObject(req.params);
  }
  next();
}
