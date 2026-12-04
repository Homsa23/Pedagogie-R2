import crypto from "node:crypto";
import { find, insert } from "./db.js";

/* -------------------------------------------------------------------------- */
/*  Appels idempotents (PROGRES)                                               */
/*  - L'en-tête Idempotency-Key est obligatoire (400 si absent ou vide).       */
/*  - La clé, l'empreinte de la requête et la réponse sont persistées dans le  */
/*    store (db.json / Firestore).                                             */
/*  - Rejeu identique → réponse d'origine renvoyée (idempotent: true), sans    */
/*    exécuter à nouveau le traitement.                                        */
/*  - Même clé avec une autre portée, un autre acteur ou un autre contenu →    */
/*    409 Conflict.                                                            */
/* -------------------------------------------------------------------------- */

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value ?? null;
}

export function fingerprint({ scope, actor, payload }) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical({ scope, actor, payload })))
    .digest("hex");
}

export function readIdempotencyKey(req) {
  const raw = req.get("Idempotency-Key") ?? req.body?.idempotencyKey ?? "";
  return String(raw).trim();
}

/**
 * Exécute `handler` une seule fois par clé.
 * `handler` renvoie { status, body } ; la réponse est persistée puis envoyée.
 */
export function runIdempotent({ req, res, scope, actor, payload, handler, replayLabel }) {
  const key = readIdempotencyKey(req);
  if (!key) {
    return res.status(400).json({ error: "En-tête Idempotency-Key requis (valeur non vide)." });
  }
  if (!KEY_PATTERN.test(key)) {
    return res.status(400).json({
      error:
        "Idempotency-Key invalide : 8 à 128 caractères alphanumériques ( . _ : - autorisés).",
    });
  }

  const print = fingerprint({ scope, actor, payload });
  const existing = find("idempotency", (item) => item.key === key);

  if (existing) {
    const sameRequest =
      existing.scope === scope &&
      (existing.fingerprint ? existing.fingerprint === print : existing.actor === actor);
    if (!sameRequest) {
      return res.status(409).json({
        error:
          "Conflit d'idempotence : cette Idempotency-Key a déjà été utilisée pour une autre requête.",
      });
    }
    res.set("Idempotent-Replayed", "true");
    return res.status(200).json({
      ...existing.response,
      ...(replayLabel ? { status: replayLabel } : {}),
      idempotent: true,
      replayedFrom: existing.createdAt,
    });
  }

  const { status, body } = handler();
  if (status >= 200 && status < 300) {
    insert("idempotency", {
      key,
      scope,
      actor,
      fingerprint: print,
      statusCode: status,
      response: body,
      createdAt: new Date().toISOString(),
    });
  }
  return res.status(status).json(body);
}
