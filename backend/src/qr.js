import crypto from "node:crypto";
import { find, insert } from "./db.js";

const QR_TTL_SECONDS = Number(process.env.QR_TTL_SECONDS || 60);

function signature(sessionId, expiresAt, nonce) {
  return crypto
    .createHmac("sha256", process.env.JWT_SECRET || "pui-r2-demo-secret-change-me")
    .update(`${sessionId}:${expiresAt}:${nonce}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
}

export function issueQrToken(sessionId, ttlSeconds = QR_TTL_SECONDS) {
  const nonce = crypto.randomBytes(6).toString("hex").toUpperCase();
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const sig = signature(sessionId, expiresAt, nonce);
  const token = `${nonce}.${sig}`;
  const record = {
    id: `qr-${sessionId}`,
    token,
    sessionId,
    expiresAt,
    ttlSeconds,
    createdAt: new Date().toISOString(),
  };
  insert("qrSessions", record);
  return record;
}

export function verifyQrToken(token) {
  if (!token || typeof token !== "string") {
    return { ok: false, error: "Code QR invalide." };
  }
  const clean = token.trim().toUpperCase();
  const record = find("qrSessions", (item) => item.token === clean);
  if (!record) {
    return {
      ok: false,
      error: "Code QR invalide ou expiré. Demandez le code actif à l'enseignant.",
    };
  }
  if (Date.now() > record.expiresAt) {
    return {
      ok: false,
      error: `Code QR expiré (validité ${record.ttlSeconds ?? QR_TTL_SECONDS} s dépassée). Scannez le nouveau code.`,
    };
  }
  const [nonce] = clean.split(".");
  const expected = signature(record.sessionId, record.expiresAt, nonce);
  if (`${nonce}.${expected}` !== clean) {
    return { ok: false, error: "Signature du QR code invalide." };
  }
  return { ok: true, record };
}

export { QR_TTL_SECONDS };
