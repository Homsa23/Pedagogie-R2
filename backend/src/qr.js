import crypto from "node:crypto";
import { find, insert, list, replaceCollection } from "./db.js";
import { jwtSecret } from "./auth.js";

/**
 * Durée de validité d'un QR de présence (RG-10 : code renouvelé toutes les
 * 20 s). Doit rester alignée avec QR_TTL_MS côté frontend (AppData.jsx).
 */
export const QR_TTL_SECONDS = Number(process.env.QR_TTL_SECONDS || 20);

/** RG-09 : fenêtre de scan de 15 min à partir de l'ouverture de l'appel. */
export const SCAN_WINDOW_MINUTES = Number(process.env.SCAN_WINDOW_MINUTES || 15);

function signature(sessionId, expiresAt, nonce) {
  return crypto
    .createHmac("sha256", process.env.QR_SECRET || jwtSecret)
    .update(`${sessionId}:${expiresAt}:${nonce}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
}

/**
 * Émet un nouveau jeton signé pour la séance et RÉVOQUE tous les jetons
 * précédents de cette séance : un QR ayant tourné est refusé immédiatement,
 * même avant la fin de son TTL.
 */
export function issueQrToken(sessionId, ttlSeconds = QR_TTL_SECONDS) {
  const now = Date.now();
  // Purge : jetons précédents de la séance + jetons expirés de toutes les séances.
  replaceCollection(
    "qrSessions",
    list("qrSessions").filter(
      (item) => item.sessionId !== sessionId && item.expiresAt > now,
    ),
  );

  const nonce = crypto.randomBytes(6).toString("hex").toUpperCase();
  const expiresAt = now + ttlSeconds * 1000;
  const sig = signature(sessionId, expiresAt, nonce);
  const token = `${nonce}.${sig}`;
  const record = {
    id: `qr-${sessionId}-${nonce}`,
    token,
    sessionId,
    expiresAt,
    ttlSeconds,
    createdAt: new Date(now).toISOString(),
  };
  insert("qrSessions", record);
  return record;
}

/**
 * Vérifie un jeton. `code` permet à la route de choisir le statut HTTP :
 * INVALID (400), EXPIRED (410), BAD_SIGNATURE (400).
 */
export function verifyQrToken(token) {
  if (!token || typeof token !== "string") {
    return { ok: false, code: "INVALID", error: "Code QR invalide." };
  }
  const clean = token.trim().toUpperCase();
  if (!/^[A-F0-9]{12}\.[A-F0-9]{16}$/.test(clean)) {
    return { ok: false, code: "INVALID", error: "Code QR invalide." };
  }
  const record = find("qrSessions", (item) => item.token === clean);
  if (!record) {
    return {
      ok: false,
      code: "INVALID",
      error: "Code QR invalide ou remplacé. Scannez le code actuellement affiché par l'enseignant.",
    };
  }
  const [nonce] = clean.split(".");
  const expected = signature(record.sessionId, record.expiresAt, nonce);
  const a = Buffer.from(`${nonce}.${expected}`);
  const b = Buffer.from(clean);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, code: "BAD_SIGNATURE", error: "Signature du QR code invalide." };
  }
  if (Date.now() > record.expiresAt) {
    return {
      ok: false,
      code: "EXPIRED",
      error: `Code QR expiré (validité ${record.ttlSeconds ?? QR_TTL_SECONDS} s dépassée). Scannez le nouveau code.`,
    };
  }
  return { ok: true, record };
}
