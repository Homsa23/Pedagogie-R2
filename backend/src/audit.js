import { insert, list } from "./db.js";

export function recordAudit({ req, action, target, detail, meta }) {
  const entry = {
    id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    action,
    actor: req?.user?.matricule ?? "SYSTEM",
    actorName: req?.user?.name ?? "Système",
    actorRole: req?.user?.role ?? "SYSTEM",
    target: target ?? null,
    detail: detail ?? "",
    meta: meta ?? null,
    createdAt: new Date().toISOString(),
  };
  insert("audit", entry);
  return entry;
}

export function recentAudit(limit = 50) {
  return [...list("audit")]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
}
