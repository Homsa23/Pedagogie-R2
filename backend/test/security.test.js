/**
 * Tests de sécurité — PUI R2 Pédagogie.
 * Lancement : `npm test` (node --test). Chaque exécution utilise une base
 * JSON et un dossier d'upload temporaires : db.json réel jamais modifié.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pui-r2-test-"));
process.env.PUI_DATA_DIR = path.join(TMP, "data");
process.env.PUI_UPLOAD_DIR = path.join(TMP, "uploads");
process.env.PUI_NO_LISTEN = "1";
process.env.FIREBASE_PROJECT_ID = "";
process.env.QR_TTL_SECONDS = "60";

const { createApp } = await import("../src/server.js");
const { issueQrToken } = await import("../src/qr.js");
const { list } = await import("../src/db.js");
const { computeAutoAssignments } = await import("../src/wishLogic.js");

let server;
let BASE;
const tokens = {};
const PASSWORD = "demo1234";

const ACCOUNTS = {
  studentG1: "202331045891", // Groupe 1 — absences abs-1..abs-5
  studentG2: "202331045892", // Groupe 2 — absence abs-8
  teacher: "ENS-2026-01", // Dr. Amine Benali (ses-18 Réseaux G1)
  teacher2: "ENS-2026-02", // Mme Salima Cherif (vœux approuvés en démo)
  khelifi: "ENS-2026-09", // Dr. Nadia Khelifi (vœux en attente)
  meziane: "ENS-2026-10", // Pr. Rachid Meziane (vœux en attente)
  n1: "DEPT-2026-01",
  n2: "FAC-2026-01",
  n3: "REC-2026-01",
};

async function call(method, url, { as, body, headers = {}, form } = {}) {
  const init = { method, headers: { ...headers } };
  if (as) init.headers.Authorization = `Bearer ${tokens[as]}`;
  if (form) init.body = form;
  else if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${BASE}${url}`, init);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, body: json, headers: response.headers };
}

function fileForm(field, name, type, content, extra = {}) {
  const form = new FormData();
  Object.entries(extra).forEach(([key, value]) => form.append(key, value));
  form.append(field, new Blob([content], { type }), name);
  return form;
}

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
const MP4_HEAD = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42")]);

function auditActions() {
  return list("audit").map((entry) => entry.action);
}

before(async () => {
  const { app } = await createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  BASE = `http://127.0.0.1:${server.address().port}`;
  for (const [alias, matricule] of Object.entries(ACCOUNTS)) {
    const res = await call("POST", "/api/auth/login", {
      body: { matricule, password: PASSWORD },
    });
    assert.equal(res.status, 200, `login ${alias}`);
    tokens[alias] = res.body.token;
  }
});

after(() => {
  server?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/* ------------------------------------------------------------------------ */
describe("1. RBAC serveur et propriété", () => {
  test("401 sans jeton sur les routes protégées", async () => {
    for (const url of [
      "/api/sessions",
      "/api/absences",
      "/api/resources",
      "/api/audit",
      "/api/progres/grades",
      "/api/messages",
    ]) {
      const res = await call("GET", url);
      assert.equal(res.status, 401, url);
    }
  });

  test("401 avec un jeton falsifié", async () => {
    const res = await fetch(`${BASE}/api/sessions`, {
      headers: { Authorization: "Bearer abc.def.ghi" },
    });
    assert.equal(res.status, 401);
  });

  test("login et health restent publics", async () => {
    assert.equal((await call("GET", "/api/health")).status, 200);
    const bad = await call("POST", "/api/auth/login", {
      body: { matricule: ACCOUNTS.n1, password: "faux" },
    });
    assert.equal(bad.status, 401);
  });

  test("A1 ne voit que ses propres absences", async () => {
    const res = await call("GET", "/api/absences", { as: "studentG1" });
    assert.equal(res.status, 200);
    assert.ok(res.body.length > 0);
    assert.ok(res.body.every((item) => item.studentMatricule === ACCOUNTS.studentG1));
  });

  test("A1 ne peut pas lire les statistiques d'un autre étudiant", async () => {
    const res = await call("GET", `/api/absences/stats/${ACCOUNTS.studentG2}`, {
      as: "studentG1",
    });
    assert.equal(res.status, 403);
  });

  test("A1 ne voit que ses propres notes PROGRES (lecture seule)", async () => {
    const res = await call("GET", "/api/progres/grades", { as: "studentG1" });
    assert.equal(res.status, 200);
    const rows = Array.isArray(res.body) ? res.body : res.body.grades ?? res.body.items ?? [];
    assert.ok(rows.every((row) => !row.studentMatricule || row.studentMatricule === ACCOUNTS.studentG1));
    const write = await call("POST", "/api/progres/grades", { as: "n1", body: { note: 20 } });
    assert.equal(write.status, 405);
  });

  test("A1 ne peut pas déposer de justificatif pour l'absence d'un autre (403)", async () => {
    const res = await call("POST", "/api/absences/abs-8/justificatif", {
      as: "studentG1",
      form: fileForm("file", "certificat.pdf", "application/pdf", PDF),
    });
    assert.equal(res.status, 403);
  });

  test("A2 ne peut ni approuver un justificatif, ni publier l'EDT, ni trancher W3", async () => {
    const review = await call("POST", "/api/absences/abs-1/review", {
      as: "teacher",
      body: { decision: "accept" },
    });
    assert.equal(review.status, 403);
    const publish = await call("POST", "/api/sessions/publish", {
      as: "teacher",
      body: { levelId: "lvl-1" },
    });
    assert.equal(publish.status, 403);
    const decide = await call("POST", "/api/exclusions/exc-1/decision", {
      as: "teacher",
      body: { decision: "confirm" },
    });
    assert.ok([403, 404].includes(decide.status));
    const propose = await call("POST", "/api/exclusions", {
      as: "teacher",
      body: { studentMatricule: ACCOUNTS.studentG1, module: "Réseaux" },
    });
    assert.equal(propose.status, 403);
  });

  test("A2 : QR, feuille d'appel et clôture uniquement sur ses séances", async () => {
    const qr = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher2" });
    assert.equal(qr.status, 403);
    const roster = await call("GET", "/api/attendance/sessions/ses-18", { as: "teacher2" });
    assert.equal(roster.status, 403);
    const mark = await call("POST", "/api/attendance/sessions/ses-18/mark", {
      as: "teacher2",
      body: { matricule: ACCOUNTS.studentG1, status: "present" },
    });
    assert.equal(mark.status, 403);
    const close = await call("POST", "/api/attendance/sessions/ses-18/close", { as: "teacher2" });
    assert.equal(close.status, 403);
    const own = await call("GET", "/api/attendance/sessions/ses-18", { as: "teacher" });
    assert.equal(own.status, 200);
  });

  test("A2 ne voit que les absences de ses propres séances", async () => {
    const res = await call("GET", "/api/absences", { as: "teacher2" });
    assert.equal(res.status, 200);
    const owned = new Set(
      list("sessions")
        .filter((s) => s.teacher === "Mme Salima Cherif")
        .map((s) => `${s.module}::${s.group}`),
    );
    assert.ok(res.body.every((item) => owned.has(`${item.module}::${item.group}`)));
  });

  test("A2 ne peut pas demander un rattrapage au nom d'un collègue", async () => {
    const res = await call("POST", "/api/makeups", {
      as: "teacher",
      body: {
        module: "Réseaux",
        group: "Groupe 1",
        date: "2026-12-10",
        slot: "13:00",
        day: "jeudi",
        room: "Salle B-06",
        teacher: "Mme Salima Cherif",
      },
    });
    assert.equal(res.status, 403);
  });

  test("Séparation N1 / N2 : N1 ne tranche pas W3, N2 ne propose pas", async () => {
    const n1Decide = await call("POST", "/api/exclusions/exc-1/decision", {
      as: "n1",
      body: { decision: "confirm" },
    });
    assert.ok([403, 404].includes(n1Decide.status));
    const n2Propose = await call("POST", "/api/exclusions", {
      as: "n2",
      body: { studentMatricule: ACCOUNTS.studentG1, module: "Réseaux" },
    });
    assert.equal(n2Propose.status, 403);
    const n2Review = await call("POST", "/api/absences/abs-1/review", {
      as: "n2",
      body: { decision: "accept" },
    });
    assert.equal(n2Review.status, 403);
  });

  test("N3 (Recteur) en lecture seule", async () => {
    const res = await call("POST", "/api/sessions", { as: "n3", body: {} });
    assert.equal(res.status, 403);
    assert.equal((await call("GET", "/api/audit", { as: "n3" })).status, 200);
  });

  test("/mock exige la clé API", async () => {
    assert.equal((await call("GET", "/mock/r13/salles/disponibilite")).status, 401);
    const wrong = await call("GET", "/mock/r13/salles/disponibilite", {
      headers: { "X-Mock-Api-Key": "mauvaise" },
    });
    assert.equal(wrong.status, 403);
  });
});

/* ------------------------------------------------------------------------ */
describe("2. Protection des liens directs (M3)", () => {
  test("uploads/ n'est jamais servi statiquement", async () => {
    fs.writeFileSync(path.join(process.env.PUI_UPLOAD_DIR, "secret.pdf"), PDF);
    for (const url of ["/uploads/secret.pdf", "/api/uploads/secret.pdf"]) {
      const res = await call("GET", url);
      assert.equal(res.status, 404, url);
    }
  });

  test("Groupe 1 → ressource du Groupe 2 : 403 + RESOURCE_DENIED journalisé", async () => {
    const before = auditActions().filter((a) => a === "RESOURCE_DENIED").length;
    const meta = await call("GET", "/api/resources/res-3", { as: "studentG1" });
    assert.equal(meta.status, 403);
    assert.match(meta.body.error, /Accès refusé/);
    const download = await call("GET", "/api/resources/res-3/download", { as: "studentG1" });
    assert.equal(download.status, 403);
    const afterCount = auditActions().filter((a) => a === "RESOURCE_DENIED").length;
    assert.equal(afterCount, before + 2);
    const entry = list("audit").findLast((e) => e.action === "RESOURCE_DENIED");
    assert.equal(entry.actor, ACCOUNTS.studentG1);
    assert.equal(entry.target, "res-3");
  });

  test("La liste A1 n'expose pas les ressources d'autres groupes", async () => {
    const res = await call("GET", "/api/resources", { as: "studentG1" });
    assert.equal(res.status, 200);
    assert.ok(!res.body.some((item) => item.id === "res-3"));
  });

  test("Le bon groupe peut télécharger", async () => {
    const res = await call("GET", "/api/resources/res-3/download", { as: "studentG2" });
    assert.equal(res.status, 200);
  });
});

/* ------------------------------------------------------------------------ */
describe("3. QR code de présence", () => {
  test("TTL backend = 60 s (aligné avec le compte à rebours frontend)", async () => {
    const res = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    assert.equal(res.status, 200);
    assert.equal(res.body.ttlSeconds, 60);
    const remaining = res.body.expiresAt - Date.now();
    assert.ok(remaining > 55_000 && remaining <= 60_000);
  });

  test("Un nouveau QR invalide le précédent", async () => {
    const first = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    const second = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    assert.notEqual(first.body.token, second.body.token);
    assert.equal(list("qrSessions").filter((q) => q.sessionId === "ses-18").length, 1);
    const stale = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: first.body.qrPayload },
    });
    assert.equal(stale.status, 400);
  });

  test("QR expiré → 410", async () => {
    const record = issueQrToken("ses-18", -1);
    const res = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: `SES-18-${record.token}` },
    });
    assert.equal(res.status, 410);
    assert.equal(res.body.code, "EXPIRED");
  });

  test("QR falsifié (signature) → 400", async () => {
    const issued = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    const [nonce] = issued.body.token.split(".");
    const res = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: `SES-18-${nonce}.0000000000000000` },
    });
    assert.equal(res.status, 400);
  });

  test("Mauvais groupe → 403", async () => {
    const issued = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    const res = await call("POST", "/api/attendance/scan", {
      as: "studentG2",
      body: { code: issued.body.qrPayload },
    });
    assert.equal(res.status, 403);
  });

  test("Bon groupe → présence enregistrée, puis 409 après clôture", async () => {
    const issued = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    const ok = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: issued.body.qrPayload },
    });
    assert.equal(ok.status, 200);
    const close = await call("POST", "/api/attendance/sessions/ses-18/close", { as: "teacher" });
    assert.equal(close.status, 200);
    const late = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: issued.body.qrPayload },
    });
    assert.equal(late.status, 409);
  });
});

/* ------------------------------------------------------------------------ */
describe("5. Téléversements", () => {
  test("W2 : MIME non autorisé → 400", async () => {
    const res = await call("POST", "/api/absences/abs-1/justificatif", {
      as: "studentG1",
      form: fileForm("file", "script.exe", "application/x-msdownload", Buffer.from("MZ")),
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Format non autorisé/);
  });

  test("W2 : vidéo refusée (format M3 seulement)", async () => {
    const res = await call("POST", "/api/absences/abs-1/justificatif", {
      as: "studentG1",
      form: fileForm("file", "video.mp4", "video/mp4", MP4_HEAD),
    });
    assert.equal(res.status, 400);
  });

  test("W2 : extension .pdf avec contenu non PDF → 400", async () => {
    const res = await call("POST", "/api/absences/abs-1/justificatif", {
      as: "studentG1",
      form: fileForm("file", "faux.pdf", "application/pdf", Buffer.from("<script>alert(1)</script>")),
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /non conforme/);
  });

  test("W2 : fichier vide (0 octet) → 400", async () => {
    const res = await call("POST", "/api/absences/abs-1/justificatif", {
      as: "studentG1",
      form: fileForm("file", "vide.pdf", "application/pdf", Buffer.alloc(0)),
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /vide/);
  });

  test("W2 : plus de 10 Mo → 413", async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024 + 10)]);
    const res = await call("POST", "/api/absences/abs-1/justificatif", {
      as: "studentG1",
      form: fileForm("file", "lourd.pdf", "application/pdf", big),
    });
    assert.equal(res.status, 413);
    assert.match(res.body.error, /10 Mo/);
  });

  test("W2 : PNG et JPG valides acceptés, aucun fichier rejeté ne reste sur disque", async () => {
    const png = await call("POST", "/api/absences/abs-2/justificatif", {
      as: "studentG1",
      form: fileForm("file", "scan.png", "image/png", PNG),
    });
    assert.equal(png.status, 201);
    const jpg = await call("POST", "/api/absences/abs-3/justificatif", {
      as: "studentG1",
      form: fileForm("file", "photo.jpeg", "image/jpeg", JPG),
    });
    assert.equal(jpg.status, 201);
    const stored = fs.readdirSync(process.env.PUI_UPLOAD_DIR).filter((f) => f.startsWith("just-"));
    assert.equal(stored.length, 2);
  });

  test("M3 : JPG refusé, plus de 20 Mo → 413, PDF valide accepté", async () => {
    const extra = { title: "Cours test", module: "Réseaux", group: "Groupe 1" };
    const jpg = await call("POST", "/api/resources", {
      as: "teacher",
      form: fileForm("file", "image.jpg", "image/jpeg", JPG, extra),
    });
    assert.equal(jpg.status, 400);
    const big = Buffer.concat([MP4_HEAD, Buffer.alloc(20 * 1024 * 1024 + 10)]);
    const huge = await call("POST", "/api/resources", {
      as: "teacher",
      form: fileForm("file", "cours.mp4", "video/mp4", big, extra),
    });
    assert.equal(huge.status, 413);
    assert.match(huge.body.error, /20 Mo/);
    const ok = await call("POST", "/api/resources", {
      as: "teacher",
      form: fileForm("file", "cours.pdf", "application/pdf", PDF, extra),
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.author, "Dr. Amine Benali");
  });

  test("M3 : A1 ne peut pas publier de ressource", async () => {
    const res = await call("POST", "/api/resources", {
      as: "studentG1",
      form: fileForm("file", "cours.pdf", "application/pdf", PDF, { title: "x", module: "Réseaux" }),
    });
    assert.equal(res.status, 403);
  });
});

/* ------------------------------------------------------------------------ */
describe("6. Idempotence PROGRES", () => {
  test("Idempotency-Key absente ou vide → 400", async () => {
    const missing = await call("POST", "/api/progres/transmissions", { as: "n1", body: {} });
    assert.equal(missing.status, 400);
    const blank = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: {},
      headers: { "Idempotency-Key": "   " },
    });
    assert.equal(blank.status, 400);
  });

  test("Rejeu : même réponse, idempotent: true, aucune double transmission", async () => {
    const key = `TEST-PROGRES-${Date.now()}`;
    const first = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: {},
      headers: { "Idempotency-Key": key },
    });
    assert.equal(first.status, 201);
    assert.equal(first.body.idempotent, false);
    const countAfterFirst = list("transmissions").length;

    const replay = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: {},
      headers: { "Idempotency-Key": key },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotent, true);
    assert.equal(replay.body.status, "Transmis — Idempotent");
    assert.equal(replay.body.transmissionId, first.body.transmissionId);
    assert.equal(replay.body.count, first.body.count);
    assert.equal(list("transmissions").length, countAfterFirst);
    assert.equal(list("idempotency").filter((i) => i.key === key).length, 1);
  });

  test("Même clé, contenu différent → 409", async () => {
    const key = `TEST-CONFLICT-${Date.now()}`;
    const first = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: { lot: "A" },
      headers: { "Idempotency-Key": key },
    });
    assert.equal(first.status, 201);
    const conflict = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: { lot: "B" },
      headers: { "Idempotency-Key": key },
    });
    assert.equal(conflict.status, 409);
  });

  test("Même clé, autre portée (absences PROGRES) → 409", async () => {
    const key = `TEST-SCOPE-${Date.now()}`;
    const first = await call("POST", "/api/progres/transmissions", {
      as: "n1",
      body: {},
      headers: { "Idempotency-Key": key },
    });
    assert.equal(first.status, 201);
    const other = await call("POST", "/mock/progres/absences", {
      body: { matricule: ACCOUNTS.studentG1, module: "Réseaux", date: "2026-12-01" },
      headers: { "Idempotency-Key": key, "X-Mock-Api-Key": "pui-r2-mock-key" },
    });
    assert.equal(other.status, 409);
  });

  test("Absence finalisée : clé requise et rejeu idempotent", async () => {
    const body = { matricule: ACCOUNTS.studentG1, module: "Réseaux", date: "2026-12-01" };
    const headers = { "X-Mock-Api-Key": "pui-r2-mock-key" };
    const noKey = await call("POST", "/mock/progres/absences", { body, headers });
    assert.equal(noKey.status, 400);
    const key = `TEST-ABS-${Date.now()}`;
    const first = await call("POST", "/mock/progres/absences", {
      body,
      headers: { ...headers, "Idempotency-Key": key },
    });
    assert.equal(first.status, 201);
    const replay = await call("POST", "/mock/progres/absences", {
      body,
      headers: { ...headers, "Idempotency-Key": key },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotent, true);
    assert.equal(replay.body.reference, first.body.reference);
  });

  test("Seul N1 transmet à PROGRES", async () => {
    const res = await call("POST", "/api/progres/transmissions", {
      as: "n2",
      body: {},
      headers: { "Idempotency-Key": `TEST-N2-${Date.now()}` },
    });
    assert.equal(res.status, 403);
  });
});

/* ------------------------------------------------------------------------ */
describe("4. Journal d'audit W1–W4", () => {
  function lastAudit(action) {
    return list("audit").findLast((entry) => entry.action === action);
  }

  function assertShape(entry, role) {
    assert.ok(entry, "entrée d'audit présente");
    assert.ok(entry.actor && entry.actorName);
    assert.equal(entry.actorRole, role);
    assert.ok(entry.target);
    assert.ok(entry.detail);
    assert.ok(!Number.isNaN(Date.parse(entry.createdAt)));
    assert.match(entry.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  }

  test("W1 : création, modification, suppression, validation, publication", async () => {
    const levels = await call("GET", "/api/levels", { as: "n1" });
    const level = await call("POST", "/api/levels", {
      as: "n1",
      body: { name: "Master Test Audit", group: "Groupe 1" },
    });
    assert.equal(level.status, 201);
    assert.ok(levels.body.length > 0);
    const created = await call("POST", "/api/sessions", {
      as: "n1",
      body: {
        day: "samedi",
        slot: "08:00",
        module: "Réseaux",
        group: "Groupe 1",
        room: "Amphi A",
        teacher: "Pr. Nadia Mansouri",
        promo: "Master Test Audit",
      },
    });
    assert.equal(created.status, 201);
    assertShape(lastAudit("EDT_CREATE"), "N1");

    const updated = await call("PUT", `/api/sessions/${created.body.id}`, {
      as: "n1",
      body: { slot: "09:30" },
    });
    assert.equal(updated.status, 200);
    assertShape(lastAudit("EDT_UPDATE"), "N1");

    const validated = await call("POST", "/api/sessions/validate", {
      as: "n1",
      body: { promo: "Master Test Audit", sessions: [updated.body] },
    });
    assert.equal(validated.status, 200);
    assertShape(lastAudit("EDT_VALIDATE"), "N1");

    const extra = await call("POST", "/api/sessions", {
      as: "n1",
      body: {
        day: "samedi",
        slot: "13:00",
        module: "Réseaux",
        group: "Groupe 1",
        room: "Amphi A",
        teacher: "Pr. Nadia Mansouri",
        promo: "Master Test Audit",
      },
    });
    const removed = await call("DELETE", `/api/sessions/${extra.body.id}`, { as: "n1" });
    assert.equal(removed.status, 200);
    assertShape(lastAudit("EDT_DELETE"), "N1");

    const published = await call("POST", "/api/sessions/publish", {
      as: "n1",
      body: { levelId: level.body.id, levelName: level.body.name },
    });
    assert.equal(published.status, 200);
    assertShape(lastAudit("EDT_PUBLISH"), "N1");

    const locked = await call("PUT", `/api/sessions/${created.body.id}`, {
      as: "n1",
      body: { slot: "11:00" },
    });
    assert.equal(locked.status, 409);
  });

  test("W2 : dépôt puis refus avec motif obligatoire", async () => {
    const submit = await call("POST", "/api/absences/abs-4/justificatif", {
      as: "studentG1",
      form: fileForm("file", "certificat.pdf", "application/pdf", PDF),
    });
    assert.equal(submit.status, 201);
    assertShape(lastAudit("JUSTIFICATIF_SUBMIT"), "A1");

    const again = await call("POST", "/api/absences/abs-4/justificatif", {
      as: "studentG1",
      form: fileForm("file", "certificat.pdf", "application/pdf", PDF),
    });
    assert.equal(again.status, 409);

    const noMotif = await call("POST", "/api/absences/abs-4/review", {
      as: "n1",
      body: { decision: "reject", reason: "" },
    });
    assert.equal(noMotif.status, 400);

    const reject = await call("POST", "/api/absences/abs-4/review", {
      as: "n1",
      body: { decision: "reject", reason: "Document illisible" },
    });
    assert.equal(reject.status, 200);
    const entry = lastAudit("JUSTIFICATIF_REVIEW");
    assertShape(entry, "N1");
    assert.match(entry.detail, /Document illisible/);

    const accept = await call("POST", "/api/absences/abs-2/review", {
      as: "n1",
      body: { decision: "accept" },
    });
    assert.equal(accept.status, 200);
  });

  test("W3 : proposition N1 puis décision N2 (une seule fois)", async () => {
    const propose = await call("POST", "/api/exclusions", {
      as: "n1",
      body: {
        studentMatricule: ACCOUNTS.studentG1,
        module: "Génie Logiciel",
        reason: "Seuil d'absences dépassé.",
      },
    });
    assert.equal(propose.status, 201);
    assertShape(lastAudit("EXCLUSION_PROPOSE"), "N1");

    const duplicate = await call("POST", "/api/exclusions", {
      as: "n1",
      body: { studentMatricule: ACCOUNTS.studentG1, module: "Génie Logiciel" },
    });
    assert.equal(duplicate.status, 409);

    const n1Decide = await call("POST", `/api/exclusions/${propose.body.id}/decision`, {
      as: "n1",
      body: { decision: "confirm" },
    });
    assert.equal(n1Decide.status, 403);

    const decide = await call("POST", `/api/exclusions/${propose.body.id}/decision`, {
      as: "n2",
      body: { decision: "reject", note: "Absences en cours de justification." },
    });
    assert.equal(decide.status, 200);
    assertShape(lastAudit("EXCLUSION_REJECT"), "N2");

    const twice = await call("POST", `/api/exclusions/${propose.body.id}/decision`, {
      as: "n2",
      body: { decision: "confirm" },
    });
    assert.equal(twice.status, 409);
  });

  test("W4 : demande, absence de salle, affectation, refus", async () => {
    const base = { module: "Réseaux", group: "Groupe 1", date: "2026-12-10" };
    const noRoomReq = await call("POST", "/api/makeups", {
      as: "teacher2",
      body: { ...base, day: "jeudi", slot: "09:30", room: "Salle B-04" },
    });
    assert.equal(noRoomReq.status, 201);
    assertShape(lastAudit("MAKEUP_REQUEST"), "A2");

    const noRoom = await call("POST", `/api/makeups/${noRoomReq.body.id}/review`, {
      as: "n1",
      body: { decision: "approve" },
    });
    assert.equal(noRoom.status, 409);
    assert.equal(noRoom.body.code, "NO_ROOM");
    assertShape(lastAudit("MAKEUP_NO_ROOM"), "N1");

    const assigned = await call("POST", `/api/makeups/${noRoomReq.body.id}/review`, {
      as: "n1",
      body: { decision: "approve", room: "Salle A-05" },
    });
    assert.equal(assigned.status, 200);
    const approval = lastAudit("MAKEUP_APPROVE");
    assertShape(approval, "N1");
    assert.equal(approval.meta.room, "Salle A-05");

    const rejectReq = await call("POST", "/api/makeups", {
      as: "teacher2",
      body: { ...base, day: "samedi", slot: "14:30", room: "Salle B-06" },
    });
    const rejected = await call("POST", `/api/makeups/${rejectReq.body.id}/review`, {
      as: "n1",
      body: { decision: "reject", note: "Hors calendrier." },
    });
    assert.equal(rejected.status, 200);
    assertShape(lastAudit("MAKEUP_REJECT"), "N1");

    const again = await call("POST", `/api/makeups/${rejectReq.body.id}/review`, {
      as: "n1",
      body: { decision: "approve" },
    });
    assert.equal(again.status, 409);
  });

  test("Transmissions PROGRES et refus M3 sont journalisés", () => {
    assertShape(lastAudit("PROGRES_TRANSMISSION"), "N1");
    assertShape(lastAudit("RESOURCE_DENIED"), "A1");
  });

  test("GET /api/audit : N1, N2, N3 uniquement", async () => {
    for (const alias of ["n1", "n2", "n3"]) {
      const res = await call("GET", "/api/audit?limit=500", { as: alias });
      assert.equal(res.status, 200, alias);
      const rows = Array.isArray(res.body) ? res.body : res.body.items;
      assert.ok(rows.length > 0 && rows.length <= 200);
    }
    for (const alias of ["studentG1", "teacher"]) {
      const res = await call("GET", "/api/audit", { as: alias });
      assert.equal(res.status, 403, alias);
    }
  });
});

/* ------------------------------------------------------------------------ */
describe("7. Vœux enseignants et attribution des modules (M0)", () => {
  // insert() ajoute en tête : la première occurrence est la plus récente.
  const lastAudit = (action) => list("audit").find((entry) => entry.action === action);
  const assertShape = (entry, role) => {
    assert.ok(entry, "entrée d'audit présente");
    assert.equal(entry.actorRole, role);
    assert.ok(entry.actor && entry.target && entry.detail);
  };
  const SLOTS = [{ day: "dimanche", slot: "11:00" }, { day: "mardi", slot: "13:00" }];
  const BENALI_CHOICES = [
    { moduleName: "Réseaux", year: "Licence 3", type: "CM", rank: 1 },
    { moduleName: "Génie Logiciel", year: "Licence 3", type: "TD", rank: 2 },
    { moduleName: "Architecture des ordinateurs", year: "Licence 1", type: "TP", rank: 3 },
  ];
  const makeup = {
    module: "Réseaux",
    group: "Groupe 1",
    date: "2026-12-17",
    slot: "11:00",
    day: "jeudi",
    room: "Salle C-03",
    reason: "Séance reportée.",
  };

  test("GET /api/wishes : A1 → 403, A2 ne voit que ses vœux, N1/N2/N3 voient tout", async () => {
    assert.equal((await call("GET", "/api/wishes", { as: "studentG1" })).status, 403);
    const own = await call("GET", "/api/wishes", { as: "khelifi" });
    assert.equal(own.status, 200);
    assert.ok(own.body.length === 1 && own.body[0].teacherMatricule === ACCOUNTS.khelifi);
    for (const alias of ["n1", "n2", "n3"]) {
      const res = await call("GET", "/api/wishes", { as: alias });
      assert.equal(res.status, 200, alias);
      assert.ok(res.body.length >= 3, alias);
    }
  });

  test("POST /api/wishes : rôles non A2 → 403", async () => {
    for (const alias of ["studentG1", "n1", "n2", "n3"]) {
      const res = await call("POST", "/api/wishes", {
        as: alias,
        body: { choices: BENALI_CHOICES, preferredSlots: SLOTS },
      });
      assert.equal(res.status, 403, alias);
    }
  });

  test("POST /api/wishes : moins de 3 modules ou aucun créneau → 400", async () => {
    const few = await call("POST", "/api/wishes", {
      as: "teacher",
      body: { choices: BENALI_CHOICES.slice(0, 2), preferredSlots: SLOTS },
    });
    assert.equal(few.status, 400);
    assert.equal(few.body.error, "Vous devez sélectionner au moins 3 modules.");

    const duplicated = await call("POST", "/api/wishes", {
      as: "teacher",
      body: {
        choices: [BENALI_CHOICES[0], { ...BENALI_CHOICES[0], type: "TD", rank: 2 }, BENALI_CHOICES[1]],
        preferredSlots: SLOTS,
      },
    });
    assert.equal(duplicated.status, 400, "3 lignes mais 2 modules distincts");

    const noSlot = await call("POST", "/api/wishes", {
      as: "teacher",
      body: { choices: BENALI_CHOICES, preferredSlots: [] },
    });
    assert.equal(noSlot.status, 400);
    assert.equal(noSlot.body.error, "Veuillez choisir au moins un créneau horaire qui vous convient.");
  });

  test("POST /api/makeups : 409 tant que les vœux ne sont pas soumis, puis 201", async () => {
    const blocked = await call("POST", "/api/makeups", { as: "teacher", body: makeup });
    assert.equal(blocked.status, 409);
    assert.equal(
      blocked.body.error,
      "Veuillez d'abord soumettre votre proposition d'au moins 3 modules et créneaux au chef de département.",
    );

    const wish = await call("POST", "/api/wishes", {
      as: "teacher",
      body: { choices: BENALI_CHOICES, preferredSlots: SLOTS, note: "Préférence L3." },
    });
    assert.equal(wish.status, 201);
    assert.equal(wish.body.status, "pending");
    assert.equal(wish.body.teacherMatricule, ACCOUNTS.teacher);
    assert.deepEqual(wish.body.choices.map((item) => item.rank), [1, 2, 3]);
    assertShape(lastAudit("WISH_SUBMIT"), "A2");
    assert.ok(
      list("notifications").some(
        (item) => item.targetRoles.includes("N1") && item.title.includes("proposition de modules"),
      ),
    );

    const allowed = await call("POST", "/api/makeups", { as: "teacher", body: makeup });
    assert.equal(allowed.status, 201);
  });

  test("POST /api/wishes/:id/decision : N1 uniquement", async () => {
    const target = list("wishes").find((item) => item.teacherMatricule === ACCOUNTS.meziane);
    for (const alias of ["teacher", "studentG1", "n2", "n3"]) {
      const res = await call("POST", `/api/wishes/${target.id}/decision`, {
        as: alias,
        body: { decision: "approve" },
      });
      assert.equal(res.status, 403, alias);
    }
    const missing = await call("POST", "/api/wishes/inconnu/decision", {
      as: "n1",
      body: { decision: "approve" },
    });
    assert.equal(missing.status, 404);
  });

  test("Décision N1 : approve, puis reassign (motif obligatoire) et reject", async () => {
    const meziane = list("wishes").find((item) => item.teacherMatricule === ACCOUNTS.meziane);
    const approved = await call("POST", `/api/wishes/${meziane.id}/decision`, {
      as: "n1",
      body: { decision: "approve" },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.status, "approved");
    assert.equal(approved.body.approvedModules.length, 4);
    assertShape(lastAudit("WISH_APPROVE"), "N1");
    assert.ok(
      list("notifications").some(
        (item) => item.recipientMatricule === ACCOUNTS.meziane && item.title.includes("approuvée"),
      ),
    );

    const khelifi = list("wishes").find((item) => item.teacherMatricule === ACCOUNTS.khelifi);
    const reassignment = { moduleName: "Projet de fin d'études", year: "Master 2", type: "TD" };
    const noReason = await call("POST", `/api/wishes/${khelifi.id}/decision`, {
      as: "n1",
      body: { decision: "reassign", assignedModules: [reassignment], reason: "" },
    });
    assert.equal(noReason.status, 400);
    const noModule = await call("POST", `/api/wishes/${khelifi.id}/decision`, {
      as: "n1",
      body: { decision: "reassign", assignedModules: [], reason: "Besoin en M2." },
    });
    assert.equal(noModule.status, 400);

    const reassigned = await call("POST", `/api/wishes/${khelifi.id}/decision`, {
      as: "n1",
      body: { decision: "modify", assignedModules: [reassignment], reason: "Besoin d'encadrement en M2." },
    });
    assert.equal(reassigned.status, 200);
    assert.equal(reassigned.body.status, "reassigned");
    assert.equal(reassigned.body.assignedModules[0].moduleName, "Projet de fin d'études");
    const audit = lastAudit("WISH_REASSIGN");
    assertShape(audit, "N1");
    assert.deepEqual(audit.meta.assignedModules, ["Projet de fin d'études"]);
    const pfe = list("moduleAssignments").find((item) => item.moduleName === "Projet de fin d'études");
    assert.equal(pfe.teacherMatricule, ACCOUNTS.khelifi);
    assert.equal(pfe.assignedBy, "manual");
    assert.ok(
      list("notifications").some(
        (item) =>
          item.recipientMatricule === ACCOUNTS.khelifi &&
          item.message.includes("Projet de fin d'études") &&
          item.message.includes("Besoin d'encadrement en M2."),
      ),
    );

    const benali = list("wishes").find((item) => item.teacherMatricule === ACCOUNTS.teacher);
    const rejectNoReason = await call("POST", `/api/wishes/${benali.id}/decision`, {
      as: "n1",
      body: { decision: "reject" },
    });
    assert.equal(rejectNoReason.status, 400);
  });

  test("GET /api/wishes/modules-by-year : années L1 → M2, candidats classés", async () => {
    assert.equal((await call("GET", "/api/wishes/modules-by-year", { as: "studentG1" })).status, 403);
    const res = await call("GET", "/api/wishes/modules-by-year", { as: "n1" });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.years.map((item) => item.code), ["L1", "L2", "L3", "M1", "M2"]);
    const l1 = res.body.years.find((item) => item.code === "L1");
    const algo1 = l1.modules.find((item) => item.name === "Algorithmique 1");
    assert.equal(algo1.candidates[0].teacherMatricule, ACCOUNTS.meziane);
    assert.equal(algo1.candidates[0].rank, 1);
    assert.ok(algo1.candidates[0].preferredSlots.length > 0);

    const teacherView = await call("GET", "/api/wishes/modules-by-year?year=L3", { as: "teacher" });
    assert.equal(teacherView.status, 200);
    assert.equal(teacherView.body.years.length, 1);
    assert.ok(teacherView.body.years[0].modules.every((item) => item.candidates.length === 0));
  });

  test("Auto-assign : meilleur vœu par module, année par année, audit journalisé", async () => {
    for (const alias of ["teacher", "n2", "studentG1"]) {
      const res = await call("POST", "/api/wishes/auto-assign", { as: alias, body: {} });
      assert.equal(res.status, 403, alias);
    }
    const before = auditActions().filter((action) => action === "MODULE_AUTO_ASSIGN").length;
    const l1 = await call("POST", "/api/wishes/auto-assign", { as: "n1", body: { year: "L1" } });
    assert.equal(l1.status, 200);
    const byModule = Object.fromEntries(l1.body.assigned.map((item) => [item.moduleName, item]));
    assert.equal(byModule["Algorithmique 1"].teacherMatricule, ACCOUNTS.meziane);
    assert.equal(byModule["Algorithmique 1"].sourceRank, 1);
    assert.equal(byModule["Algorithmique 1"].assignedBy, "auto");
    assert.ok(byModule["Algorithmique 1"].matchedSlots.length > 0);
    assert.equal(byModule["Analyse 1"].teacherMatricule, ACCOUNTS.teacher2);
    assert.equal(byModule["Architecture des ordinateurs"].teacherMatricule, ACCOUNTS.teacher);
    assert.ok(l1.body.assigned.every((item) => item.year === "Licence 1"));
    const after = auditActions().filter((action) => action === "MODULE_AUTO_ASSIGN").length;
    assert.equal(after - before, l1.body.count);
    assertShape(lastAudit("MODULE_AUTO_ASSIGN"), "N1");
    assert.ok(
      list("notifications").some(
        (item) => item.recipientMatricule === ACCOUNTS.meziane && item.title.includes("automatique"),
      ),
    );

    const all = await call("POST", "/api/wishes/auto-assign", { as: "n1", body: {} });
    assert.equal(all.status, 200);
    const assignments = list("moduleAssignments");
    const pfe = assignments.find((item) => item.moduleName === "Projet de fin d'études");
    assert.equal(pfe.assignedBy, "manual", "une attribution manuelle n'est jamais écrasée");
    // Module disputé : Cherif (choix #1) l'emporte sur Meziane (choix #3).
    const algo = assignments.find((item) => item.moduleName === "Algorithmique");
    assert.equal(algo.teacherMatricule, ACCOUNTS.teacher2);
    assert.equal(algo.sourceRank, 1);
    // Chaque attribution automatique correspond à un vœu de l'enseignant retenu.
    const wishes = list("wishes");
    for (const item of assignments.filter((entry) => entry.assignedBy === "auto")) {
      const wish = wishes.find((entry) => entry.teacherMatricule === item.teacherMatricule);
      assert.ok(wish.choices.some((choice) => choice.moduleName === item.moduleName), item.moduleName);
    }
    assert.equal(new Set(assignments.map((item) => item.teacherMatricule)).size, 4);
  });

  test("Algorithme : à rang égal, la charge est équilibrée", () => {
    const modules = [
      { id: "a", name: "Module A", promo: "Licence 1" },
      { id: "b", name: "Module B", promo: "Licence 1" },
    ];
    const wish = (matricule, first, second) => ({
      id: `w-${matricule}`,
      teacherMatricule: matricule,
      teacherName: matricule,
      status: "approved",
      preferredSlots: [{ day: "lundi", slot: "08:00" }],
      choices: [
        { moduleId: first, moduleName: `Module ${first.toUpperCase()}`, type: "CM", rank: 1 },
        { moduleId: second, moduleName: `Module ${second.toUpperCase()}`, type: "CM", rank: 2 },
      ],
    });
    const result = computeAutoAssignments(modules, [wish("T1", "a", "b"), wish("T2", "a", "b")], []);
    assert.equal(result.length, 2);
    assert.notEqual(result[0].teacherMatricule, result[1].teacherMatricule);

    const rejected = computeAutoAssignments(
      modules,
      [{ ...wish("T3", "a", "b"), status: "rejected" }],
      [],
    );
    assert.equal(rejected.length, 0, "les vœux refusés sont ignorés");
  });

  test("POST /api/wishes/assign : attribution manuelle N1, journalisée", async () => {
    const denied = await call("POST", "/api/wishes/assign", {
      as: "teacher",
      body: { moduleName: "Systèmes distribués", teacherMatricule: ACCOUNTS.teacher },
    });
    assert.equal(denied.status, 403);
    const res = await call("POST", "/api/wishes/assign", {
      as: "n1",
      body: { moduleName: "Systèmes distribués", teacherMatricule: ACCOUNTS.khelifi, type: "CM" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.assignedBy, "manual");
    assert.equal(res.body.year, "Master 1");
    assertShape(lastAudit("MODULE_MANUAL_ASSIGN"), "N1");
    const unknown = await call("POST", "/api/wishes/assign", {
      as: "n1",
      body: { moduleName: "Inexistant", teacherMatricule: ACCOUNTS.khelifi },
    });
    assert.equal(unknown.status, 400);
  });
});
