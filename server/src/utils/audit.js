import AuditLog from "../models/AuditLog.js";
import { logEvent } from "./logger.js";

export function recordAudit({
  level = "info",
  category = "system",
  action,
  actor = null,
  target = null,
  ip = null,
  meta = {}
}) {
  logEvent(level, action, { category, target, ...meta });
  AuditLog.create({
    level,
    category,
    action,
    actor: actor || null,
    target: target ? String(target) : null,
    ip: ip ? String(ip) : null,
    meta
  }).catch(() => {});
}
