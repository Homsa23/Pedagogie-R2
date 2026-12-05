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
// jamais la base Supabase réelle pendant les tests
process.env.DATABASE_URL = "";
process.env.SUPABASE_URL = "";
process.env.NEXT_PUBLIC_SUPABASE_URL = "";
process.env.SUPABASE_SECRET_KEY = "";
process.env.SUPABASE_SERVICE_ROLE_KEY = "";

const { createApp } = await import("../src/server.js");
const { issueQrToken } = await import("../src/qr.js");
const { insert, list, update } = await import("../src/db.js");
const { ensureSeedExtensions } = await import("../src/seed.js");
const { sameDepartment } = await import("../src/helpers.js");
const { computeAutoAssignments } = await import("../src/wishLogic.js");
const { remindWeeklyReports } = await import("../src/routes/reports.js");
const { setClock } = await import("../src/clock.js");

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
  n1math: "DEPT-2026-02", // Département de Mathématiques
  shared: "ENS-2026-05", // Pr. Yacine Boudjema — Informatique et Mathématiques
  indebted: "202331045912", // Cherif Salima — dette chevauchant son EDT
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
  test("RG-10 : QR renouvelé toutes les 20 s (aligné avec le compte à rebours frontend)", async () => {
    const res = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    assert.equal(res.status, 200);
    assert.equal(res.body.ttlSeconds, 20);
    const remaining = res.body.expiresAt - Date.now();
    assert.ok(remaining > 15_000 && remaining <= 20_000);
    assert.ok(res.body.scanClosesAt, "fin de la fenêtre de scan RG-09 renvoyée");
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
    const current = (await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" })).body.qrPayload;
    const second = await call("POST", "/api/attendance/scan", { as: "studentG1", body: { code: current } });
    assert.equal(second.status, 409, "RG-10 : un second scan est refusé");
    assert.equal(second.body.code, "ALREADY_SCANNED");
    const close = await call("POST", "/api/attendance/sessions/ses-18/close", { as: "teacher" });
    assert.equal(close.status, 200);
    const late = await call("POST", "/api/attendance/scan", {
      as: "studentG1",
      body: { code: current },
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
    // Mme Cherif enseigne l'Algorithmique au Groupe 1 ; 2027-01-07 est un jeudi.
    const base = { module: "Algorithmique", group: "Groupe 1", date: "2027-01-07" };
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
    date: "2027-01-14",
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

/* ------------------------------------------------------------------------ */
describe("8. Rapports hebdomadaires, notifications, EMD, PDF et statistiques", () => {
  const SEEDED_WEEK = "2026-11-22"; // semaine du 22 au 26 novembre 2026
  const notificationsOf = async (alias) => (await call("GET", "/api/notifications", { as: alias })).body;
  const latestAudit = (action) => list("audit").find((entry) => entry.action === action);

  test("GET /api/reports/weekly : RBAC (A2 lui-même, N1 département, N2/N3 lecture) et A1 → 403", async () => {
    assert.equal((await call("GET", "/api/reports/weekly", { as: "studentG1" })).status, 403);
    const own = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "teacher" });
    assert.equal(own.status, 200);
    assert.equal(own.body.week, SEEDED_WEEK);
    assert.equal(own.body.teachers.length, 1);
    assert.equal(own.body.teachers[0].teacherMatricule, ACCOUNTS.teacher);
    for (const alias of ["n1", "n2", "n3"]) {
      const res = await call("GET", `/api/reports/weekly?week=2026-11-25`, { as: alias });
      assert.equal(res.status, 200, alias);
      assert.equal(res.body.week, SEEDED_WEEK, "toute date est ramenée au dimanche");
    }
    const n1 = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1" });
    assert.ok(n1.body.teachers.length >= 7, "N1 : tous les enseignants de son département");
    // N2 / N3 : uniquement ce que les chefs de département ont transmis (rien encore cette semaine).
    const dean = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n2" });
    assert.equal(dean.body.forwardedToDean, false);
    assert.equal(dean.body.teachers.length, 0);
    assert.deepEqual(dean.body.departmentReports.map((item) => item.forwarded), dean.body.departmentReports.map(() => false));
  });

  test("Rapport hebdomadaire : comptes CM / TD / TP, heures pondérées et absences exacts", async () => {
    const res = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1" });
    const byName = Object.fromEntries(res.body.teachers.map((row) => [row.teacherName, row]));
    const benali = byName["Dr. Amine Benali"];
    assert.deepEqual(
      { CM: benali.planned.CM, TD: benali.planned.TD, TP: benali.planned.TP },
      { CM: 3, TD: 2, TP: 1 },
    );
    // ses-18 (TD) déclarée absente le 26/11 : 3 CM + 1 TD + 1 TP assurés.
    assert.deepEqual(
      { CM: benali.taught.CM, TD: benali.taught.TD, TP: benali.taught.TP, sessions: benali.taught.sessions },
      { CM: 3, TD: 1, TP: 1, sessions: 5 },
    );
    assert.equal(benali.taught.rawHours, 7.5);
    assert.equal(benali.taught.weightedHours, 6.4); // (3 + 1×0,75 + 1×0,5) × 1,5 = 6,375
    assert.equal(benali.absences.count, 1);
    assert.equal(benali.absences.hours, 1.5);
    assert.equal(benali.absences.confirmed, 1);
    assert.equal(benali.toMakeUp.length, 1);
    assert.ok(benali.modules.some((entry) => entry.module === "Algorithmique" && entry.groups.includes("Groupe 2")));

    const zerrouki = byName["Mme Lila Zerrouki"];
    assert.equal(zerrouki.absences.presumed, 1);
    // + CM de Structures de données (Licence 2, ses-l2-4).
    assert.deepEqual({ CM: zerrouki.taught.CM, TP: zerrouki.taught.TP }, { CM: 1, TP: 2 });
    const amrani = byName["M. Sofiane Amrani"];
    assert.equal(amrani.absences.count, 0, "absence levée : séance comptée comme assurée");
    assert.equal(amrani.absences.lifted, 1);
    assert.equal(amrani.taught.TP, 1);

    assert.equal(res.body.totals.absences, 2);
    assert.equal(res.body.totals.absenceHours, 3);
    assert.equal(res.body.totals.toMakeUp, 2);
    // 16 séances de Licence 3 + 6 de Licence 2 (même département) ;
    // les séances de Mathématiques de Pr. Boudjema (enseignant partagé) sont exclues.
    assert.equal(res.body.totals.sessions, 22);
  });

  test("Rapport hebdomadaire : le chef de département ne peut ni générer ni s'envoyer un rapport (403)", async () => {
    for (const alias of ["n1", "n2", "n3", "studentG1", "teacher"]) {
      const res = await call("POST", "/api/reports/weekly/send", { as: alias, body: { week: SEEDED_WEEK } });
      assert.equal(res.status, 403, `/send supprimé (${alias})`);
    }
    for (const alias of ["n1", "n2", "n3", "studentG1"]) {
      const res = await call("POST", "/api/reports/weekly/submit", { as: alias, body: { week: SEEDED_WEEK } });
      assert.equal(res.status, 403, `/submit réservé aux enseignants (${alias})`);
    }
  });

  test("A2 → N1 : l'enseignant envoie son rapport, le chef le reçoit et est notifié (sans doublon)", async () => {
    const before = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1" });
    const benaliBefore = before.body.teachers.find((row) => row.teacherMatricule === ACCOUNTS.teacher);
    assert.equal(benaliBefore.submission, null, "en attente de l'enseignant");

    const sent = await call("POST", "/api/reports/weekly/submit", { as: "teacher", body: { week: SEEDED_WEEK, note: "Absence du 26/11 déclarée." } });
    assert.equal(sent.status, 201);
    const record = sent.body.submissions[0];
    assert.equal(record.status, "submitted_to_n1");
    assert.equal(record.department, "Département Informatique");
    assert.deepEqual([record.taught.CM, record.taught.TD, record.taught.TP], [3, 1, 1]);
    assert.equal(record.absences.count, 1);
    assert.equal(record.toMakeUp.length, 1);
    assert.equal(latestAudit("WEEKLY_REPORT_SUBMIT").actorRole, "A2");

    const notif = (await notificationsOf("n1")).find((item) => item.title === "Rapport hebdomadaire reçu" && item.targetId === SEEDED_WEEK);
    assert.ok(notif, "N1 notifié");
    assert.equal(notif.targetTab, "pilotage");
    assert.ok(!(await notificationsOf("n1math")).some((item) => item.title === "Rapport hebdomadaire reçu" && item.targetId === SEEDED_WEEK), "autre département non notifié");

    const view = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1" });
    const benali = view.body.teachers.find((row) => row.teacherMatricule === ACCOUNTS.teacher);
    assert.equal(benali.submission.status, "submitted_to_n1");
    assert.equal(benali.submission.note, "Absence du 26/11 déclarée.");
    assert.equal(view.body.received, 1);
    assert.equal(view.body.forwardedToDean, false);

    const own = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "teacher" });
    assert.equal(own.body.submitted, true);
    assert.ok(own.body.submittedAt);

    const again = await call("POST", "/api/reports/weekly/submit", { as: "teacher", body: { week: SEEDED_WEEK } });
    assert.equal(again.status, 200, "renvoi : même rapport mis à jour");
    assert.equal(list("weeklyReports").filter((item) => item.kind === "teacher_submission" && item.week === SEEDED_WEEK && item.teacherMatricule === ACCOUNTS.teacher).length, 1);
  });

  test("Enseignant partagé : un rapport par département, chacun reçu par son chef uniquement", async () => {
    const sent = await call("POST", "/api/reports/weekly/submit", { as: "shared", body: { week: SEEDED_WEEK } });
    assert.equal(sent.status, 201);
    assert.deepEqual(sent.body.submissions.map((item) => item.department).sort(), ["Département Informatique", "Département Mathématiques"]);
    const math = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1math" });
    const row = math.body.teachers.find((item) => item.teacherMatricule === ACCOUNTS.shared);
    assert.ok(row.submission);
    assert.ok(row.modules.every((entry) => entry.module === "Algèbre linéaire"), "seulement ses séances de Mathématiques");
    const foreign = await call("POST", "/api/reports/weekly/submit", { as: "teacher", body: { week: SEEDED_WEEK, department: "Département Mathématiques" } });
    assert.equal(foreign.status, 403);
  });

  test("N1 → N2 : transmission au doyen (N1 seul, son département), doyen notifié, N1 jamais auto-notifié", async () => {
    for (const alias of ["studentG1", "teacher", "n2", "n3"]) {
      const res = await call("POST", "/api/reports/weekly/forward", { as: alias, body: { week: SEEDED_WEEK } });
      assert.equal(res.status, 403, alias);
    }
    const cross = await call("POST", "/api/reports/weekly/forward", { as: "n1math", body: { week: SEEDED_WEEK, department: "Département Informatique" } });
    assert.equal(cross.status, 403, "autre département");
    const empty = await call("POST", "/api/reports/weekly/forward", { as: "n1", body: { week: "2026-10-04" } });
    assert.equal(empty.status, 409, "aucun rapport reçu cette semaine");

    const n1Before = (await notificationsOf("n1")).length;
    const forwarded = await call("POST", "/api/reports/weekly/forward", { as: "n1", body: { week: SEEDED_WEEK, note: "Une absence à rattraper." } });
    assert.equal(forwarded.status, 201);
    assert.equal(forwarded.body.status, "forwarded_to_n2");
    assert.equal(forwarded.body.id, "wr-dean-informatique-" + SEEDED_WEEK);
    assert.equal(forwarded.body.department, "Département Informatique");
    assert.deepEqual(forwarded.body.teachers.map((row) => row.teacherMatricule).sort(), [ACCOUNTS.teacher, ACCOUNTS.shared].sort());
    assert.equal(latestAudit("WEEKLY_REPORT_FORWARD_DEAN").actorRole, "N1");

    const deanNotif = (await notificationsOf("n2")).find((item) => item.title === "Rapport hebdomadaire transmis — Département Informatique");
    assert.ok(deanNotif, "doyen notifié");
    assert.equal(deanNotif.targetTab, "pilotage");
    assert.equal(deanNotif.targetId, SEEDED_WEEK);
    const n1After = await notificationsOf("n1");
    assert.equal(n1After.length, n1Before, "aucune notification au chef de département lui-même");
    assert.ok(!n1After.some((item) => /transmis/.test(item.title)));

    const dean = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n2" });
    const info = dean.body.departmentReports.find((item) => item.department === "Département Informatique");
    assert.equal(info.forwarded, true);
    assert.equal(info.forwardedBy, "Pr. Karim Mansouri");
    assert.equal(info.teachers.length, 2);
    assert.equal(dean.body.departmentReports.find((item) => item.department === "Département Mathématiques").forwarded, false);
    const n1View = await call("GET", `/api/reports/weekly?week=${SEEDED_WEEK}`, { as: "n1" });
    assert.equal(n1View.body.forwardedToDean, true);
    assert.equal(n1View.body.teachers.find((row) => row.teacherMatricule === ACCOUNTS.teacher).submission.status, "forwarded_to_n2");
    const pdf = await call("GET", `/api/exports/weekly-report.pdf?week=${SEEDED_WEEK}`, { as: "n2" });
    assert.equal(pdf.status, 200);
  });

  test("Démo : rapports d'enseignants déjà reçus par le chef d'Informatique, prêts à transmettre", async () => {
    const res = await call("GET", "/api/reports/weekly", { as: "n1" });
    assert.ok(res.body.received >= 1, "au moins un rapport reçu");
    assert.equal(res.body.forwardedToDean, false);
    assert.ok(res.body.teachers.some((row) => row.submission?.status === "submitted_to_n1"));
    assert.equal(list("weeklyReports").filter((item) => !item.kind).length, 0, "plus d'ancien rapport auto-envoyé");
  });

  test("Rappel de fin de semaine aux enseignants qui n'ont pas envoyé leur rapport (une seule fois)", () => {
    const thursday = new Date("2026-11-26T18:00:00");
    const first = remindWeeklyReports(thursday);
    assert.equal(first.skipped, false);
    assert.ok(first.reminded >= 1);
    assert.equal(remindWeeklyReports(thursday).skipped, true);
    const reminded = list("notifications").filter((item) => item.title === "Rapport hebdomadaire à envoyer");
    assert.ok(!reminded.some((item) => item.targetTeacher === ACCOUNTS.teacher), "Benali a déjà envoyé son rapport");
  });

  test("Notification : publication de l'EDT ciblée sur la promo (lien profond edt)", async () => {
    const notif = list("notifications").find((item) => item.title === "Emploi du temps publié — Master Test Audit");
    assert.ok(notif, "publication W1 notifiée");
    assert.equal(notif.targetTab, "edt");
    assert.equal(notif.targetPromo, "Master Test Audit");
    assert.ok(notif.createdAtIso);
    assert.ok(!(await notificationsOf("studentG1")).some((item) => item.id === notif.id), "autre promo : non visible");
  });

  test("Notification : séance modifiée après publication (motif) → A1 du groupe + enseignant", async () => {
    // Verrou par niveau : publier la Licence 3 avant de la modifier.
    if (list("levels").find((item) => item.id === "lvl-l3")?.status !== "publie") {
      assert.equal((await call("POST", "/api/sessions/publish", { as: "n1", body: { levelId: "lvl-l3" } })).status, 200);
    }
    const noReason = await call("PUT", "/api/sessions/ses-1", { as: "n1", body: { slot: "11:00" } });
    assert.equal(noReason.status, 409);
    const moved = await call("PUT", "/api/sessions/ses-1", {
      as: "n1",
      body: { slot: "11:00", reason: "Amphi réservé pour une conférence." },
    });
    assert.equal(moved.status, 200);
    const title = "Séance modifiée — Algorithmique";
    const g1 = (await notificationsOf("studentG1")).find((item) => item.title === title);
    assert.ok(g1, "Groupe 1 notifié");
    assert.equal(g1.targetTab, "edt");
    assert.match(g1.message, /Amphi réservé/);
    assert.ok(!(await notificationsOf("studentG2")).some((item) => item.title === title), "Groupe 2 non concerné");
    assert.ok((await notificationsOf("teacher")).some((item) => item.title === title), "enseignant notifié");
    assert.ok(!(await notificationsOf("teacher2")).some((item) => item.title === title), "autre enseignant non notifié");
    const back = await call("PUT", "/api/sessions/ses-1", { as: "n1", body: { slot: "08:00", reason: "Retour au créneau initial." } });
    assert.equal(back.status, 200);
  });

  test("Notification : étudiant marqué absent à la clôture de l'appel", async () => {
    const close = await call("POST", "/api/attendance/sessions/ses-16/close", { as: "teacher", body: { records: {} } });
    assert.equal(close.status, 200);
    const notif = (await notificationsOf("studentG2")).find((item) => item.title === "Absence enregistrée (Algorithmique)");
    assert.ok(notif);
    assert.equal(notif.targetTab, "absences");
    assert.ok(!(await notificationsOf("studentG1")).some((item) => item.id === notif.id), "notification individuelle");
    assert.ok(list("rollCalls").some((item) => item.sessionId === "ses-16"), "appel tracé (pas d'absence présumée)");
  });

  test("Absence enseignant : déclaration (N1 + groupe notifiés), RBAC et détection +15 min", async () => {
    const wrongDay = await call("POST", "/api/teacher-absences", {
      as: "teacher",
      body: { sessionId: "ses-18", date: "2026-12-16", reason: "Colloque national." },
    });
    assert.equal(wrongDay.status, 400);
    const notMine = await call("POST", "/api/teacher-absences", {
      as: "teacher2",
      body: { sessionId: "ses-18", date: "2026-12-17", reason: "Colloque national." },
    });
    assert.equal(notMine.status, 403);
    const declared = await call("POST", "/api/teacher-absences", {
      as: "teacher",
      body: { sessionId: "ses-18", date: "2026-12-17", reason: "Colloque national." },
    });
    assert.equal(declared.status, 201);
    assert.equal(declared.body.status, "confirmee");
    assert.equal(declared.body.makeUpStatus, "a_rattraper");
    assert.ok((await notificationsOf("n1")).some((item) => item.title === "Absence enseignant déclarée" && item.targetTab === "pilotage"));
    assert.ok((await notificationsOf("studentG1")).some((item) => item.title === "Séance annulée — Réseaux"));
    assert.ok(!(await notificationsOf("studentG2")).some((item) => item.title === "Séance annulée — Réseaux"));
    const duplicate = await call("POST", "/api/teacher-absences", {
      as: "teacher",
      body: { sessionId: "ses-18", date: "2026-12-17", reason: "Colloque national." },
    });
    assert.equal(duplicate.status, 409);

    // Lundi 14/12 à 10:00 : ses-5 (08:00) et ses-6 (09:30) sans appel → présumées.
    assert.equal((await call("POST", "/api/teacher-absences/detect", { as: "teacher", body: {} })).status, 403);
    const detected = await call("POST", "/api/teacher-absences/detect", { as: "n1", body: { at: "2026-12-14T10:00:00" } });
    assert.equal(detected.status, 200);
    assert.deepEqual(detected.body.items.map((item) => item.sessionId).sort(), ["ses-5", "ses-6"]);
    assert.ok(detected.body.items.every((item) => item.status === "presumee" && item.source === "auto"));
    assert.ok((await notificationsOf("n1")).some((item) => item.title === "Absence enseignant présumée (appel non ouvert)"));
    const rerun = await call("POST", "/api/teacher-absences/detect", { as: "n1", body: { at: "2026-12-14T10:00:00" } });
    assert.equal(rerun.body.created, 0, "aucun doublon");

    const mine = await call("GET", "/api/teacher-absences", { as: "teacher" });
    assert.ok(mine.body.every((item) => item.teacherMatricule === ACCOUNTS.teacher));
    const presumed = detected.body.items[0];
    const lifted = await call("POST", `/api/teacher-absences/${presumed.id}/decision`, { as: "n1", body: { decision: "lift" } });
    assert.equal(lifted.status, 200);
    assert.equal(lifted.body.status, "levee");
  });

  test("Notification : décision sur les vœux (lien profond « wishes »)", async () => {
    const notif = list("notifications").find(
      (item) => item.recipientMatricule === ACCOUNTS.khelifi && item.title === "Module réaffecté par le chef de département",
    );
    assert.ok(notif);
    assert.equal(notif.targetTab, "wishes");
  });

  test("EMD : conflits salle / surveillant / section, publication notifiée", async () => {
    const base = { module: "Réseaux", promo: "Licence 3", group: "Groupe 2", date: "2027-01-10", slot: "08:00", proctors: ["Pr. Nadia Mansouri"] };
    const room = await call("POST", "/api/exams", { as: "n1", body: { ...base, room: "Amphi A" } });
    assert.equal(room.status, 409);
    assert.match(room.body.error, /Conflit salle/);
    const proctor = await call("POST", "/api/exams", { as: "n1", body: { ...base, room: "Amphi B", proctors: ["Dr. Amine Benali"] } });
    assert.match(proctor.body.error, /Conflit surveillant/);
    const section = await call("POST", "/api/exams", { as: "n1", body: { ...base, room: "Amphi B" } });
    assert.match(section.body.error, /Conflit section/);
    const maintenance = await call("POST", "/api/exams", { as: "n1", body: { ...base, date: "2027-01-17", room: "Salle S-10" } });
    assert.equal(maintenance.status, 409);
    const noProctor = await call("POST", "/api/exams", { as: "n1", body: { ...base, date: "2027-01-17", room: "Amphi B", proctors: [] } });
    assert.equal(noProctor.status, 400);
    assert.equal((await call("POST", "/api/exams", { as: "teacher", body: { ...base, room: "Amphi B" } })).status, 403);

    assert.equal((await call("GET", "/api/exams", { as: "studentG1" })).body.length, 0, "brouillons invisibles pour A1");
    const published = await call("POST", "/api/exams/publish", { as: "n1", body: { promo: "Licence 3" } });
    assert.equal(published.status, 200);
    assert.equal(published.body.published, 6);
    assert.equal((await call("GET", "/api/exams", { as: "studentG1" })).body.length, 6);
    assert.equal((await call("GET", "/api/exams", { as: "studentG2" })).body.length, 5, "examen du Groupe 1 exclu");
    const a1 = (await notificationsOf("studentG1")).find((item) => item.title === "Planning des examens (EMD) publié — Licence 3");
    assert.ok(a1);
    assert.equal(a1.targetTab, "emd");
    assert.ok((await notificationsOf("teacher")).some((item) => item.title === "Surveillances d'examens (EMD) publiées"));
    const locked = await call("PUT", "/api/exams/emd-seed-3", { as: "n1", body: { slot: "11:00" } });
    assert.equal(locked.status, 409);
  });

  test("PDF : EDT, EMD, salles, volume horaire, rapport hebdo (200 application/pdf + RBAC)", async () => {
    const pdf = async (url, alias) => {
      const response = await fetch(`${BASE}${url}`, { headers: { Authorization: `Bearer ${tokens[alias]}` } });
      const buffer = Buffer.from(await response.arrayBuffer());
      return { status: response.status, type: response.headers.get("content-type"), head: buffer.subarray(0, 5).toString() };
    };
    const ok = [
      ["/api/exports/edt.pdf?promo=Licence%203&group=Groupe%201", "n1"],
      ["/api/exports/edt.pdf?teacher=Dr.%20Amine%20Benali", "teacher"],
      ["/api/exports/edt.pdf", "studentG1"],
      ["/api/exports/emd.pdf?promo=Licence%203", "n1"],
      ["/api/exports/emd.pdf", "studentG2"],
      ["/api/exports/rooms-occupancy.pdf", "n1"],
      ["/api/exports/rooms-occupancy.pdf", "n3"],
      ["/api/exports/teacher-load.pdf", "n1"],
      ["/api/exports/teacher-load.pdf?teacher=Dr.%20Amine%20Benali", "n2"],
      ["/api/exports/teacher-load.pdf", "teacher"],
      [`/api/exports/weekly-report.pdf?week=${SEEDED_WEEK}`, "n1"],
      ["/api/exports/stats.pdf", "n2"],
    ];
    for (const [url, alias] of ok) {
      const res = await pdf(url, alias);
      assert.equal(res.status, 200, `${alias} ${url}`);
      assert.equal(res.type, "application/pdf", url);
      assert.equal(res.head, "%PDF-", url);
    }
    const denied = [
      ["/api/exports/rooms-occupancy.pdf", "studentG1"],
      ["/api/exports/rooms-occupancy.pdf", "teacher"],
      ["/api/exports/teacher-load.pdf", "studentG1"],
      ["/api/exports/teacher-load.pdf?teacher=Mme%20Salima%20Cherif", "teacher"],
      [`/api/exports/weekly-report.pdf?week=${SEEDED_WEEK}`, "studentG1"],
      ["/api/exports/stats.pdf", "teacher"],
      ["/api/exports/stats.csv", "studentG1"],
    ];
    for (const [url, alias] of denied) {
      assert.equal((await pdf(url, alias)).status, 403, `${alias} ${url}`);
    }
    const csv = await fetch(`${BASE}/api/exports/stats.csv`, { headers: { Authorization: `Bearer ${tokens.n1}` } });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    assert.match(await csv.text(), /Taux global %/);
    assert.ok(latestAudit("EXPORT_ROOMS_PDF") && latestAudit("EXPORT_TEACHER_LOAD_PDF") && latestAudit("EXPORT_EMD_PDF"));
  });

  test("GET /api/stats/overview : absentéisme, répartition CM/TD/TP et taux de réservation exacts", async () => {
    for (const alias of ["studentG1", "teacher"]) {
      assert.equal((await call("GET", "/api/stats/overview", { as: alias })).status, 403, alias);
    }
    const res = await call("GET", "/api/stats/overview?weeks=10", { as: "n1" });
    assert.equal(res.status, 200);
    const stats = res.body;
    assert.equal(stats.scope.level, "department");
    assert.equal(stats.departments, undefined, "N1 : pas de comparaison inter-départements");

    // Génie Logiciel · Groupe 1 : 2 absences non justifiées, 10 étudiants, 15 séances.
    const gl = stats.absence.byModuleGroup.find((row) => row.module === "Génie Logiciel" && row.group === "Groupe 1");
    assert.deepEqual(
      { students: gl.students, totalSessions: gl.totalSessions, unjustified: gl.unjustified, avg: gl.avgPerStudent, rate: gl.rate },
      { students: 10, totalSessions: 15, unjustified: 2, avg: 0.2, rate: 1.3 },
    );
    // Taux global = absences non justifiées / Σ(étudiants × séances).
    const rows = stats.absence.byModuleGroup;
    const expected = Math.round((rows.reduce((t, r) => t + r.unjustified, 0) / rows.reduce((t, r) => t + r.students * r.totalSessions, 0)) * 1000) / 10;
    assert.equal(stats.absence.global.rate, expected);
    assert.equal(stats.absence.teachers.weeks, 10);
    assert.ok(stats.absence.teachers.missedSessions >= 4);
    assert.equal(stats.absence.teachers.missedHours, stats.absence.teachers.missedSessions * 1.5);

    // Semaine type du département Informatique : L3 (6 CM, 7 TD, 5 TP) + L2 (1 CM, 5 TD) = 24 séances × 1,5 h.
    // Les séances du département de Mathématiques ne sont pas comptées.
    const totals = stats.hours.totals;
    assert.deepEqual(
      [totals.CM.hours, totals.TD.hours, totals.TP.hours, totals.rawHours],
      [10.5, 18, 7.5, 36],
    );
    assert.deepEqual([totals.CM.pct, totals.TD.pct, totals.TP.pct], [29.2, 50, 20.8]);
    assert.equal(totals.weightedHours, 27.8); // (7 + 12×0,75 + 5×0,5) × 1,5 = 27,75
    const benali = stats.hours.byTeacher.find((row) => row.label === "Dr. Amine Benali");
    assert.deepEqual([benali.CM.hours, benali.TD.hours, benali.TP.hours, benali.rawHours], [4.5, 3, 1.5, 9]);
    assert.equal(benali.CM.pct, 50);

    // Amphi A (salle de la faculté, partagée) : 3 créneaux de L3 + 1 CM de L2 + 1 CM de Mathématiques
    // = 5 créneaux sur 30 (7,5 h / 45 h) = 16,7 %.
    const amphi = stats.rooms.rooms.find((room) => room.code === "Amphi A");
    assert.deepEqual([amphi.reservedSlots, amphi.totalSlots, amphi.reservedHours, amphi.availableHours, amphi.rate], [5, 30, 7.5, 45, 16.7]);
    const s10 = stats.rooms.rooms.find((room) => room.code === "Salle S-10");
    assert.equal(s10.status, "maintenance");
    const active = stats.rooms.rooms.filter((room) => room.status !== "maintenance");
    const reserved = active.reduce((t, room) => t + room.reservedSlots, 0);
    assert.equal(stats.rooms.global.availableSlots, active.length * 30);
    assert.equal(stats.rooms.global.rate, Math.round((reserved / (active.length * 30)) * 1000) / 10);

    const dean = await call("GET", "/api/stats/overview", { as: "n2" });
    assert.equal(dean.status, 200);
    assert.ok(dean.body.departments.some((dept) => dept.name === "Département Informatique" && dept.rawHours > 0));
  });
});

/* ------------------------------------------------------------------------ */
describe("9. Appel → absences étudiant : une absence par séance ET par semaine", () => {
  const SADAOUI = "202331045891"; // studentG1 — déjà 1 absence seedée en Algorithmique (ses-1)
  const algo = async () =>
    (await call("GET", `/api/absences/stats/${SADAOUI}`, { as: "studentG1" })).body.stats.find((row) => row.name === "Algorithmique");
  const algoAbsences = async () =>
    (await call("GET", "/api/absences", { as: "studentG1" })).body.filter((item) => item.module === "Algorithmique");
  const closeSes1 = (records = {}) => call("POST", "/api/attendance/sessions/ses-1/close", { as: "teacher", body: { records } });

  after(() => setClock(null));

  test("Semaine 1 : l'appel clôturé ajoute l'absence au profil et notifie l'étudiant", async () => {
    const before = await algo();
    assert.equal(before.unjustified, 1);
    setClock("2026-12-06T08:20:00"); // dimanche, ses-1 (Algorithmique G1, 08:00)
    const roster = await call("GET", "/api/attendance/sessions/ses-1", { as: "teacher" });
    assert.equal(roster.body.date, "2026-12-06");
    assert.equal(roster.body.closedAt, null);
    const close = await closeSes1();
    assert.equal(close.status, 200);
    assert.ok(close.body.absences.some((item) => item.studentMatricule === SADAOUI && item.isoDate === "2026-12-06"));
    const after1 = await algo();
    assert.equal(after1.unjustified, 2, "compteur du module incrémenté");
    assert.ok(after1.rate > before.rate, "taux d'absence recalculé");
    assert.equal(after1.overThreshold, false);
    const absences = await algoAbsences();
    assert.ok(absences.some((item) => item.isoDate === "2026-12-06" && item.date === "06 déc. 2026" && item.status === "non_justifiee"));
    const notif = (await call("GET", "/api/notifications", { as: "studentG1" })).body.filter((item) => item.title === "Absence enregistrée (Algorithmique)");
    assert.equal(notif.length, 1);
    // Re-clôture le même jour : idempotent, aucune absence en double.
    const again = await closeSes1();
    assert.equal(again.body.alreadyClosed, true);
    assert.equal((await algo()).unjustified, 2);
  });

  test("Semaine 2 : la même séance hebdomadaire se rouvre, l'absence compte à nouveau et déclenche le seuil", async () => {
    setClock("2026-12-13T08:20:00"); // dimanche suivant
    const roster = await call("GET", "/api/attendance/sessions/ses-1", { as: "teacher" });
    assert.equal(roster.body.closedAt, null, "nouvel appel pour la nouvelle date");
    assert.ok(roster.body.roster.every((student) => student.status === "pending"), "présences de la semaine passée non reprises");
    assert.equal((await call("POST", "/api/attendance/sessions/ses-1/qr", { as: "teacher" })).status, 200, "QR à nouveau disponible");
    const close = await closeSes1();
    assert.equal(close.status, 200);
    assert.ok(!close.body.alerts.some((alert) => alert.studentMatricule === SADAOUI), "3 absences < seuil RG-12 (5) : pas d'alerte");
    const stats = await algo();
    assert.equal(stats.unjustified, 3);
    assert.equal(stats.overThreshold, false);
    assert.deepEqual((await algoAbsences()).map((item) => item.isoDate).sort(), ["2026-12-01", "2026-12-06", "2026-12-13"]);
    const studentNotifs = (await call("GET", "/api/notifications", { as: "studentG1" })).body;
    assert.equal(studentNotifs.filter((item) => item.title === "Absence enregistrée (Algorithmique)").length, 2);
    assert.ok(!studentNotifs.some((item) => /Seuil d'absences dépassé|Préavis/.test(item.title)));
    // Le chef de département voit les 3 absences (justificatifs / exclusion).
    const all = (await call("GET", "/api/absences", { as: "n1" })).body.filter((item) => item.studentMatricule === SADAOUI && item.module === "Algorithmique");
    assert.equal(all.length, 3);
  });

  test("Étudiant présent : aucune absence ajoutée", async () => {
    setClock("2026-12-20T08:20:00");
    const roster = (await call("GET", "/api/attendance/sessions/ses-1", { as: "teacher" })).body.roster;
    const sadaoui = roster.find((student) => student.matricule === SADAOUI);
    await call("POST", "/api/attendance/sessions/ses-1/mark", { as: "teacher", body: { studentId: sadaoui.id, status: "present" } });
    const close = await closeSes1();
    assert.equal(close.status, 200);
    assert.ok(!close.body.absences.some((item) => item.studentMatricule === SADAOUI));
    assert.equal((await algo()).unjustified, 3);
    setClock(null);
  });
});

/* ------------------------------------------------------------------------ */
describe("10. Rattrapage lié à la séance manquée (W3.5 / AE-07) et données héritées", () => {
  const request = (alias, body) => call("POST", "/api/makeups", { as: alias, body });
  const review = (id, body) => call("POST", `/api/makeups/${id}/review`, { as: "n1", body });

  test("Demande liée à une absence « à rattraper » : module, type et groupe repris, jour déduit de la date", async () => {
    const res = await request("teacher", { absenceId: "tabs-seed-1", date: "2027-01-05", slot: "13:00", reason: "Rattrapage du TD." });
    assert.equal(res.status, 201);
    assert.deepEqual(
      { module: res.body.module, type: res.body.type, group: res.body.group, day: res.body.day, missedDate: res.body.missedDate },
      { module: "Réseaux", type: "TD", group: "Groupe 1", day: "mardi", missedDate: "2026-11-26" },
    );
    const dup = await request("teacher", { absenceId: "tabs-seed-1", date: "2027-01-06", slot: "13:00" });
    assert.equal(dup.status, 409, "une seule demande en attente par séance manquée");
    assert.equal((await request("teacher2", { absenceId: "tabs-seed-1", date: "2027-01-05", slot: "13:00" })).status, 403);
  });

  test("Contrôles : ses propres enseignements, jour ouvré, pas de date passée", async () => {
    const notMine = await request("teacher", { module: "Génie Logiciel", group: "Groupe 1", date: "2027-01-05", slot: "13:00" });
    assert.equal(notMine.status, 403);
    const friday = await request("teacher", { module: "Algorithmique", group: "Groupe 1", date: "2027-01-08", slot: "13:00" });
    assert.equal(friday.status, 400);
    const past = await request("teacher", { module: "Algorithmique", group: "Groupe 1", date: "2020-01-05", slot: "13:00" });
    assert.equal(past.status, 400);
  });

  test("Validation N1 : séance datée unique dans l'EDT, séance manquée soldée, aucun conflit les autres semaines", async () => {
    const pending = list("makeups").find((item) => item.absenceId === "tabs-seed-1" && item.status === "pending");
    const approved = await review(pending.id, { decision: "approve", room: "Salle A-12" });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.session.date, "2027-01-05");
    assert.equal(approved.body.session.status, "rattrapage");
    assert.equal(list("teacherAbsences").find((item) => item.id === "tabs-seed-1").makeUpStatus, "rattrapee");

    // Même salle, même créneau, mardi suivant : libre (la séance n'est pas hebdomadaire).
    const nextWeek = await request("teacher", { module: "Algorithmique", group: "Groupe 1", date: "2027-01-12", slot: "13:00" });
    assert.equal(nextWeek.status, 201);
    assert.equal((await review(nextWeek.body.id, { decision: "approve", room: "Salle A-12" })).status, 200);

    // Même jour, même salle : conflit refusé (aucune salle libre).
    const clash = await request("teacher2", { module: "Algorithmique", group: "Groupe 1", date: "2027-01-05", slot: "13:00" });
    assert.equal(clash.status, 201);
    const refused = await review(clash.body.id, { decision: "approve", room: "Salle A-12" });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, "NO_ROOM");

    // Le taux d'occupation (semaine type) ignore les rattrapages datés.
    const stats = await call("GET", "/api/stats/overview", { as: "n1" });
    const a12 = stats.body.rooms.rooms.find((room) => room.code === "Salle A-12");
    assert.ok(!a12.slots.some((slot) => slot.day === "mardi" && slot.slot === "13:00"));
  });

  test("Aucune salle libre : statut « no_room » et enseignant notifié", async () => {
    const req = await request("teacher2", { module: "Algorithmique", group: "Groupe 1", date: "2027-01-19", slot: "08:00", reason: "Séance reportée." });
    assert.equal(req.status, 201);
    const res = await review(req.body.id, { decision: "no_room", note: "Toutes les salles sont prises." });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "no_room");
    assert.equal(res.body.reviewNote, "Toutes les salles sont prises.");
    const notif = (await call("GET", "/api/notifications", { as: "teacher2" })).body.find((item) => item.title === "Aucune salle disponible (Algorithmique)");
    assert.ok(notif);
    assert.equal((await review(req.body.id, { decision: "approve", room: "Salle A-12" })).status, 409, "demande déjà traitée");
  });

  test("Données héritées : fiches de vœux d'un ancien format retirées, intitulés de département tolérés", () => {
    assert.ok(sameDepartment("Département d'Informatique", "Département Informatique"));
    assert.ok(sameDepartment("informatique", "DÉPARTEMENT INFORMATIQUE"));
    assert.ok(!sameDepartment("Département Informatique", "Département Mathématiques"));
    insert("wishes", { id: "wish-camp-legacy", campaignId: "camp-x", teacherId: "t-1", choices: [{ courseId: "c-gl" }], status: "approved" });
    const added = ensureSeedExtensions();
    assert.ok(added.some((line) => /ancien format/.test(line)));
    assert.ok(!list("wishes").some((item) => item.id === "wish-camp-legacy"));
    assert.ok(list("wishes").every((item) => item.teacherMatricule));
  });
});

/* ------------------------------------------------------------------------ */
describe("11. Règles du CDC : fenêtre d'appel (RG-09), seuil (RG-12), conflits (RG-06/RG-07), publication (E-05)", () => {
  after(() => setClock(null));

  test("AE-04 : l'étudiant voit les séances annulées de son seul groupe (sans le motif de l'enseignant)", async () => {
    const g1 = await call("GET", "/api/teacher-absences", { as: "studentG1" });
    assert.equal(g1.status, 200);
    assert.ok(g1.body.length > 0);
    assert.ok(g1.body.every((item) => item.group === "Groupe 1" && item.status !== "levee"));
    assert.ok(g1.body.every((item) => item.reason === undefined && item.regularization === undefined));
    const g2 = await call("GET", "/api/teacher-absences", { as: "studentG2" });
    assert.ok(g2.body.every((item) => item.group === "Groupe 2"));
  });

  test("RG-09 : scan refusé après 15 min, plus aucun QR émis ensuite", async () => {
    setClock("2027-02-04T16:02:00"); // jeudi, ses-18 (Réseaux TD G1, 16:00)
    const qr = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    assert.equal(qr.status, 200);
    setClock("2027-02-04T16:18:00");
    const late = await call("POST", "/api/attendance/scan", { as: "studentG1", body: { code: qr.body.qrPayload } });
    assert.equal(late.status, 409);
    assert.equal(late.body.code, "SCAN_WINDOW_CLOSED");
    const reissue = await call("POST", "/api/attendance/sessions/ses-18/qr", { as: "teacher" });
    assert.equal(reissue.status, 409);
    setClock(null);
  });

  test("RG-12 : préavis à la 5e absence (une fois), alerte N1 + étudiant à la 6e, réarmée après justificatif", async () => {
    const SADAOUI = "202331045891";
    const algo = async () =>
      (await call("GET", `/api/absences/stats/${SADAOUI}`, { as: "studentG1" })).body.stats.find((row) => row.name === "Algorithmique");
    const closeOn = async (iso) => {
      setClock(`${iso}T09:50:00`); // ses-2 : Algorithmique TD Groupe 1 (09:30, teacher2)
      return call("POST", "/api/attendance/sessions/ses-2/close", { as: "teacher2", body: { records: {} } });
    };
    const titles = async (alias) =>
      (await call("GET", "/api/notifications", { as: alias })).body.filter((item) => item.targetMatricule === SADAOUI).map((item) => item.title);
    const base = (await algo()).countedUnjustified;
    // Compléter l'historique compté (TD) jusqu'à 4 absences non justifiées.
    for (let i = base; i < 4; i += 1) {
      insert("absences", { studentMatricule: SADAOUI, studentName: "Sadaoui Mohamed Chafik", group: "Groupe 1", promo: "Licence 3", module: "Algorithmique", type: "TD", sessionId: "ses-2", date: "hist", isoDate: `2026-10-0${i + 1}`, status: "non_justifiee" });
    }
    assert.equal((await algo()).countedUnjustified, 4);

    const fifth = await closeOn("2027-01-10");
    assert.ok(fifth.body.warnings.some((item) => item.studentMatricule === SADAOUI && item.count === 5));
    assert.ok(!fifth.body.alerts.some((item) => item.studentMatricule === SADAOUI));
    assert.equal((await titles("studentG1")).filter((t) => t === "Préavis : seuil d'absences atteint (Algorithmique)").length, 1);
    assert.ok(!(await titles("n1")).includes("Seuil d'absences dépassé (Algorithmique)"), "pas d'alerte N1 au seuil");
    let stats = await algo();
    assert.deepEqual([stats.atThreshold, stats.overThreshold], [true, false]);

    const sixth = await closeOn("2027-01-17");
    assert.ok(sixth.body.alerts.some((item) => item.studentMatricule === SADAOUI && item.count === 6));
    assert.ok((await titles("n1")).includes("Seuil d'absences dépassé (Algorithmique)"));
    assert.ok((await titles("studentG1")).includes("Seuil d'absences dépassé (Algorithmique)"));
    assert.equal((await algo()).overThreshold, true);

    const seventh = await closeOn("2027-01-24");
    assert.ok(!seventh.body.alerts.some((item) => item.studentMatricule === SADAOUI), "une seule alerte par dépassement");
    assert.equal((await titles("studentG1")).filter((t) => t === "Préavis : seuil d'absences atteint (Algorithmique)").length, 1, "préavis envoyé une seule fois");

    // Deux justificatifs TD acceptés : 7 → 5 comptées, l'étudiant sort de la liste au-delà du seuil.
    const pending = list("absences")
      .filter((item) => item.studentMatricule === SADAOUI && item.module === "Algorithmique" && item.type !== "CM" && item.status === "non_justifiee")
      .slice(0, 2);
    for (const absence of pending) {
      update("absences", absence.id, { status: "en_attente", justificatif: { name: "certificat.pdf" } });
      assert.equal((await call("POST", `/api/absences/${absence.id}/review`, { as: "n1", body: { decision: "accept" } })).status, 200);
    }
    stats = await algo();
    assert.deepEqual([stats.countedUnjustified, stats.overThreshold], [5, false]);
    // Réarmée : un nouveau dépassement alerte à nouveau le chef de département.
    const again = await closeOn("2027-01-31");
    assert.ok(again.body.alerts.some((item) => item.studentMatricule === SADAOUI && item.count === 6));
    setClock(null);
  });

  test("RG-07 : type de salle et capacité ; RG-06 : un CM bloque tous les groupes de la section", async () => {
    const create = (body) => call("POST", "/api/sessions", { as: "n1", body: { promo: "Licence 3", teacher: "Pr. Nadia Mansouri", reason: "Contrôle RG-06 / RG-07", ...body } });
    const tdInAmphi = await create({ day: "jeudi", slot: "11:00", module: "Réseaux", type: "TD", group: "Groupe 2", room: "Amphi A" });
    assert.equal(tdInAmphi.status, 409);
    assert.match(tdInAmphi.body.error, /RG-07/);
    const crowdedLab = await create({ day: "jeudi", slot: "11:00", module: "Réseaux", type: "TP", group: "Tous les groupes", room: "Labo C-05" });
    assert.equal(crowdedLab.status, 409);
    assert.match(crowdedLab.body.error, /Capacité insuffisante \(RG-07\) : Labo C-05 compte 25 places pour 30 étudiants/);
    // ses-2 : TD Groupe 1 le dimanche à 09:30 → un CM du Groupe 2 au même créneau bloque la section.
    const cm = await create({ day: "dimanche", slot: "09:30", module: "Réseaux", type: "CM", group: "Groupe 2", room: "Amphi A" });
    assert.equal(cm.status, 409);
    assert.match(cm.body.error, /Conflit groupe \(RG-06\).*section Licence 3/);
    assert.match(cm.body.error, /Salle B-04/, "le message nomme la séance déjà en place");
  });

  test("E-05 : rapport de conflits et publication bloquée tant qu'un conflit subsiste", async () => {
    insert("sessions", { id: "l2-a", promo: "Licence 2", day: "lundi", slot: "11:00", module: "Analyse 1", type: "TD", group: "Groupe 1", room: "Salle A-05", teacher: "Pr. Nadia Mansouri", status: "brouillon" });
    insert("sessions", { id: "l2-b", promo: "Licence 2", day: "lundi", slot: "11:00", module: "Algorithmique 1", type: "TD", group: "Groupe 2", room: "Salle A-05", teacher: "Mme Lila Zerrouki", status: "brouillon" });
    const report = await call("GET", "/api/sessions/conflicts?promo=Licence%202", { as: "n1" });
    assert.equal(report.status, 200);
    assert.ok(report.body.blocking >= 2);
    assert.ok(report.body.conflicts.every((item) => item.rule === "RG-05"));
    const blocked = await call("POST", "/api/sessions/publish", { as: "n1", body: { levelId: "lvl-l2" } });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, "BLOCKING_CONFLICTS");
    assert.equal((await call("DELETE", "/api/sessions/l2-b", { as: "n1" })).status, 200);
    assert.equal((await call("GET", "/api/sessions/conflicts?promo=Licence%202", { as: "n1" })).body.blocking, 0);
    assert.equal((await call("POST", "/api/sessions/publish", { as: "n1", body: { levelId: "lvl-l2" } })).status, 200);
  });
});

/* ------------------------------------------------------------------------ */
describe("12. Comptes de démo du CDC et isolement par département", () => {
  const ids = (items) => items.map((item) => item.id);

  test("Comptes exigés : 2 chefs, 1 enseignant dans deux départements, étudiants endettés", () => {
    const users = list("users");
    const n1 = users.filter((item) => item.role === "N1");
    assert.deepEqual(n1.map((item) => item.department).sort(), ["Département Informatique", "Département Mathématiques"]);
    const shared = users.find((item) => item.matricule === ACCOUNTS.shared);
    assert.deepEqual(shared.departments, ["Département Informatique", "Département Mathématiques"]);
    const teachesIn = new Set(list("sessions").filter((item) => item.teacher === shared.name).map((item) => item.promo));
    assert.ok(teachesIn.has("Licence 3") && teachesIn.has("Licence 3 Mathématiques"), "séances dans les deux départements");
    const indebted = users.filter((item) => item.indebted);
    assert.equal(indebted.length, 3);
    // RG-21 : la dette de Cherif Salima (L2 G1, dimanche 09:30) chevauche son TD d'Algorithmique.
    const debt = users.find((item) => item.matricule === ACCOUNTS.indebted).debts[0];
    const debtSession = list("sessions").find((item) => item.id === debt.sessionId);
    const own = list("sessions").filter((item) => item.promo === "Licence 3" && item.group === "Groupe 1" && !item.date);
    assert.ok(own.some((item) => item.day === debtSession.day && item.slot === debtSession.slot));
    assert.equal(users.filter((item) => item.role === "N2").length, 1);
    assert.equal(users.filter((item) => item.role === "N3").length, 1);
  });

  test("Historique d'appels du kit : 4, 5, 6 en TD (Réseaux), 7 en matière non comptée, 6 dont 3 en CM", () => {
    const count = (matricule, module, type) =>
      list("absences").filter((item) => item.studentMatricule === matricule && item.module === module && (!type || item.type === type) && item.id.startsWith("abs-kit")).length;
    assert.equal(count("202331045923", "Réseaux", "TD"), 4);
    assert.equal(count("202331045934", "Réseaux", "TD"), 5);
    assert.equal(count("202331045945", "Réseaux", "TD"), 6);
    assert.equal(count("202331045967", "Communication professionnelle"), 7);
    assert.equal(list("modules").find((item) => item.name === "Communication professionnelle").countsAbsences, false);
    assert.deepEqual([count("202331045978", "Réseaux", "TD"), count("202331045978", "Réseaux", "CM")], [3, 3]);
  });

  test("L'EDT de départ des deux départements ne contient aucun conflit bloquant", async () => {
    for (const [alias, promo] of [["n1", "Licence 2"], ["n1math", "Licence 3 Mathématiques"]]) {
      const report = await call("GET", `/api/sessions/conflicts?promo=${encodeURIComponent(promo)}`, { as: alias });
      assert.equal(report.status, 200);
      assert.equal(report.body.blocking, 0, promo);
    }
  });

  test("Un chef ne voit que son département ; le doyen voit les deux", async () => {
    const math = await call("GET", "/api/sessions", { as: "n1math" });
    assert.ok(math.body.length > 0);
    assert.ok(math.body.every((item) => item.promo === "Licence 3 Mathématiques"));
    const info = await call("GET", "/api/sessions", { as: "n1" });
    assert.ok(!info.body.some((item) => item.promo === "Licence 3 Mathématiques"));
    const dean = await call("GET", "/api/sessions", { as: "n2" });
    assert.ok(dean.body.some((item) => item.promo === "Licence 3 Mathématiques") && dean.body.some((item) => item.promo === "Licence 3"));
    assert.deepEqual((await call("GET", "/api/levels", { as: "n1math" })).body.map((item) => item.name), ["Licence 3 Mathématiques"]);
    assert.ok((await call("GET", "/api/absences", { as: "n1math" })).body.every((item) => item.promo === "Licence 3 Mathématiques"));
    const users = (await call("GET", "/api/auth/users", { as: "n1math" })).body;
    assert.ok(!users.some((item) => item.role === "A1" && item.promo === "Licence 3"), "pas d'étudiants d'Informatique");
    assert.ok(users.some((item) => item.matricule === ACCOUNTS.shared), "l'enseignant partagé figure dans les deux départements");
    const stats = await call("GET", "/api/stats/overview", { as: "n2" });
    assert.deepEqual(stats.body.departments.map((item) => item.name).sort(), ["Département Informatique", "Département Mathématiques"]);
    assert.ok(stats.body.departments.every((item) => item.rawHours > 0), "chaque département a son EDT");
  });

  test("Un chef ne peut rien modifier dans l'autre département (contrôle serveur)", async () => {
    const absence = list("absences").find((item) => item.promo === "Licence 3");
    assert.equal((await call("POST", `/api/absences/${absence.id}/review`, { as: "n1math", body: { decision: "accept" } })).status, 403);
    assert.equal((await call("GET", "/api/sessions/ses-1", { as: "n1math" })).status, 403);
    assert.equal((await call("PUT", "/api/sessions/ses-2", { as: "n1math", body: { slot: "11:00", reason: "Test isolement" } })).status, 403);
    assert.equal((await call("DELETE", "/api/sessions/ses-2", { as: "n1math", body: { reason: "Test isolement" } })).status, 403);
    assert.equal((await call("POST", "/api/sessions/publish", { as: "n1math", body: { levelId: "lvl-l3" } })).status, 403);
    assert.equal((await call("POST", "/api/sessions", { as: "n1math", body: { promo: "Licence 3", day: "jeudi", slot: "11:00", module: "Réseaux", type: "TD", group: "Groupe 3", room: "Salle B-06", teacher: "M. Hakim Ferhat" } })).status, 403);
    assert.equal((await call("GET", "/api/absences/stats/202331045891", { as: "n1math" })).status, 403);
    const teacherAbsence = list("teacherAbsences").find((item) => item.promo === "Licence 3");
    assert.equal((await call("POST", `/api/teacher-absences/${teacherAbsence.id}/decision`, { as: "n1math", body: { decision: "lift" } })).status, 403);
    assert.equal((await call("POST", "/api/sessions", { as: "n1", body: { promo: "Licence 3 Mathématiques", day: "jeudi", slot: "11:00", module: "Algèbre linéaire", type: "TD", group: "Groupe 1", room: "Salle B-06", teacher: "Dr. Karima Saidi" } })).status, 403);
  });

  test("RG-04 entre départements : l'enseignant partagé ne peut pas être placé deux fois sur le même créneau", async () => {
    // Pr. Boudjema a le CM de Réseaux (Informatique) le lundi à 08:00.
    const res = await call("POST", "/api/sessions", {
      as: "n1math",
      body: { promo: "Licence 3 Mathématiques", day: "lundi", slot: "08:00", module: "Algèbre linéaire", type: "TD", group: "Groupe 1", room: "Salle C-03", teacher: "Pr. Yacine Boudjema" },
    });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Conflit enseignant \(RG-04\).*Réseaux/);
  });

  test("Les alertes du chef de département restent dans son département", async () => {
    const title = "Seuil d'absences dépassé (Réseaux)";
    const info = (await call("GET", "/api/notifications", { as: "n1" })).body;
    const math = (await call("GET", "/api/notifications", { as: "n1math" })).body;
    assert.ok(info.some((item) => item.title === title && item.targetMatricule === "202331045945"));
    assert.ok(!math.some((item) => item.title === title), "le chef de Mathématiques ne reçoit pas les alertes d'Informatique");
    assert.ok(!math.some((item) => item.title === "Absence enseignant déclarée" && /Algorithmique|Réseaux|Bases/.test(item.message)));
  });
});

/* ------------------------------------------------------------------------ */
describe("12. Paramètres P-00 côté serveur (RG-11, RG-12, RG-15, isolement)", () => {
  test("RBAC et isolement par département sur /api/settings", async () => {
    for (const alias of ["studentG1", "teacher", "n2", "n3"]) {
      assert.equal(
        (await call("PUT", "/api/settings", { as: alias, body: { absenceThreshold: 4 } })).status,
        403,
        alias,
      );
    }
    assert.equal(
      (await call("GET", "/api/settings?department=D%C3%A9partement%20Informatique", { as: "n1math" })).status,
      403,
    );
    assert.equal(
      (await call("PUT", "/api/settings", { as: "n1math", body: { department: "Département Informatique", absenceThreshold: 4 } })).status,
      403,
    );
    assert.equal(
      (await call("PUT", "/api/settings", { as: "n1math", body: { modules: { "mod-1": false } } })).status,
      403,
    );
    assert.equal(
      (await call("PUT", "/api/settings", { as: "n1", body: { absenceThreshold: 0 } })).status,
      400,
    );
  });

  test("RG-11 / RG-12 : case CM et matière non comptée recalculent compteurs, alertes et audit", async () => {
    // Boudjema Yacine (7 absences en Communication professionnelle, non comptée) : pas au-delà du seuil.
    const yacine = (await call("GET", "/api/absences/stats/202331045967", { as: "n1" })).body.stats.find(
      (row) => row.name === "Communication professionnelle",
    );
    assert.deepEqual([yacine.countsAbsences, yacine.unjustified, yacine.countedUnjustified, yacine.overThreshold], [false, 7, 0, false]);

    // Ouali Sarah (4 TD dont ses-18 clôturé en suite 3 + 3 CM en Réseaux) : 4 comptées avec countCmAbsences=false → pas d'alerte.
    const sarahBefore = () =>
      call("GET", "/api/absences/stats/202331045978", { as: "n1" }).then((r) =>
        r.body.stats.find((row) => row.name === "Réseaux"),
      );
    const s1 = await sarahBefore();
    assert.deepEqual([s1.unjustified, s1.countedUnjustified, s1.overThreshold], [7, 4, false]);

    // N1 coche « compter les absences en CM » : Ouali Sarah passe à 7 > 5 et déclenche l'alerte.
    const enableCm = await call("PUT", "/api/settings", {
      as: "n1",
      body: { countCmAbsences: true },
    });
    assert.equal(enableCm.status, 200);
    assert.equal(enableCm.body.countCmAbsences, true);
    assert.ok(enableCm.body.reconciled.newAlerts.some((a) => a.matricule === "202331045978" && a.count === 7));
    assert.equal((await sarahBefore()).overThreshold, true);

    // Décocher « compter les absences en CM » retire l'alerte et rétablit 3 comptées.
    const disableCm = await call("PUT", "/api/settings", {
      as: "n1",
      body: { countCmAbsences: false },
    });
    assert.equal(disableCm.status, 200);
    assert.equal((await sarahBefore()).overThreshold, false);

    // Audit RG-16 enregistré avec avant / après.
    const auditRes = await call("GET", "/api/audit?limit=10", { as: "n1" });
    assert.ok(auditRes.body.some((entry) => entry.action === "SETTINGS_UPDATE"));
  });

  test("RG-15 : les pondérations TD/TP du département recalculent les heures pondérées", async () => {
    const mathUpdate = await call("PUT", "/api/settings", {
      as: "n1math",
      body: { absenceThreshold: 4, pondTD: 1, pondTP: 0.75, referenceLoad: 12 },
    });
    assert.equal(mathUpdate.status, 200);
    assert.equal(mathUpdate.body.absenceThreshold, 4);

    // Le département Informatique conserve son propre seuil (5).
    const info = await call("GET", "/api/settings", { as: "n1" });
    assert.equal(info.body.absenceThreshold, 5);

    const beforeStats = (await call("GET", "/api/stats/overview?weeks=1", { as: "n1" })).body.hours.totals.weightedHours;
    await call("PUT", "/api/settings", { as: "n1", body: { pondTD: 1 } });
    const afterStats = (await call("GET", "/api/stats/overview?weeks=1", { as: "n1" })).body.hours.totals.weightedHours;
    assert.ok(afterStats > beforeStats, "l'augmentation de pondTD augmente les heures pondérées");
  });
});

/* ------------------------------------------------------------------------ */
describe("13. Données connectées : listes d'appel, EDT suggérés, étudiants de test", () => {
  const rosterOf = async (sessionId) => {
    const res = await call("GET", `/api/attendance/sessions/${sessionId}`, { as: "n1" });
    assert.equal(res.status, 200, sessionId);
    return res.body.roster.map((entry) => entry.matricule);
  };

  test("Liste d'appel : même promotion uniquement (Groupe 1 existe aussi en Licence 2 et en Mathématiques)", async () => {
    const roster = await rosterOf("ses-2");
    assert.ok(roster.includes("202331045891"));
    assert.ok(!roster.some((matricule) => /^2024310480|^2023310470/.test(matricule)), "aucun étudiant d'une autre promotion");
  });

  test("Liste d'appel d'un CM « Tous les groupes » : toute la section + étudiants endettés (RG-21)", async () => {
    const roster = await rosterOf("ses-l2-4");
    assert.equal(roster.filter((matricule) => matricule.startsWith("2024310480")).length, 16);
    assert.ok(roster.includes("202331045912"), "dette de Structures de données (Licence 2)");
    const td = await rosterOf("ses-l2-1");
    assert.equal(td.filter((matricule) => matricule.startsWith("2024310480")).length, 8);
    assert.ok(td.includes("202331045912"), "étudiante endettée inscrite au TD de sa dette");
  });

  test("EDT suggéré : stocké côté serveur, visible par le chef du département uniquement", async () => {
    const created = await call("POST", "/api/suggested-edts", {
      as: "teacher",
      body: { id: "sedt-test-1", note: "Test", slots: [{ promo: "Licence 3", group: "Groupe 1", module: "Algorithmique", type: "TD", day: "jeudi", slot: "16:00" }] },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.id, "sedt-test-1");
    assert.ok((await call("GET", "/api/suggested-edts", { as: "n1" })).body.some((item) => item.id === "sedt-test-1"));
    assert.ok(!(await call("GET", "/api/suggested-edts", { as: "n1math" })).body.some((item) => item.id === "sedt-test-1"));
    assert.equal((await call("PATCH", "/api/suggested-edts/sedt-test-1", { as: "n1math", body: { status: "received" } })).status, 403);
    assert.equal((await call("POST", "/api/suggested-edts", { as: "n1", body: { slots: [] } })).status, 403);
    const received = await call("PATCH", "/api/suggested-edts/sedt-test-1", { as: "n1", body: { status: "received" } });
    assert.equal(received.body.status, "received");
    const notes = (await call("GET", "/api/notifications", { as: "teacher" })).body;
    assert.ok(notes.some((item) => item.title === "Réception d'EDT suggéré confirmée"));
  });

  test("Étudiants de test : 16 en Licence 2, relevés PROGRES avec les modules de leur promotion", () => {
    const l2 = list("users").filter((item) => item.role === "A1" && item.promo === "Licence 2");
    assert.equal(l2.length, 16);
    const mathGrades = list("grades").filter((item) => item.studentMatricule === "202331047001").map((item) => item.module).sort();
    assert.deepEqual(mathGrades, ["Algèbre linéaire", "Analyse numérique", "Probabilités et statistiques"]);
    const l2Grades = list("grades").filter((item) => item.studentMatricule === "202431048001").map((item) => item.module).sort();
    assert.deepEqual(l2Grades, ["Logique mathématique", "Structures de données", "Systèmes d'information"]);
  });
});

describe("14. Salles attribuées par le doyen, disponibilité en direct, grille horaire et Ramadan (C-02, RG-05, RG-02)", () => {
  const notificationsOf = async (alias) => (await call("GET", "/api/notifications", { as: alias })).body;
  const latestAudit = (action) => list("audit").find((entry) => entry.action === action);
  const INFO = "Département Informatique";
  const MATH = "Département Mathématiques";
  const newRoom = { code: "Salle D-01", type: "TD", building: "Bloc D", capacity: 40, departments: [MATH], status: "available" };

  test("POST /api/rooms : le doyen (N2) seul crée une salle ; doublon 409, saisie invalide 400", async () => {
    for (const alias of ["n1", "teacher", "studentG1", "n3"]) {
      assert.equal((await call("POST", "/api/rooms", { as: alias, body: newRoom })).status, 403, alias);
    }
    assert.equal((await call("POST", "/api/rooms", { as: "n2", body: { ...newRoom, type: "Cuisine" } })).status, 400);
    assert.equal((await call("POST", "/api/rooms", { as: "n2", body: { ...newRoom, capacity: 0 } })).status, 400);
    assert.equal((await call("POST", "/api/rooms", { as: "n2", body: { ...newRoom, departments: ["Département Inconnu"] } })).status, 400);
    const created = await call("POST", "/api/rooms", { as: "n2", body: newRoom });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.departments, [MATH]);
    assert.equal(created.body.shared, false);
    assert.equal(latestAudit("ROOM_CREATE").target, "Salle D-01");
    assert.equal((await call("POST", "/api/rooms", { as: "n2", body: { ...newRoom, code: "salle d-01" } })).status, 409);
    assert.ok((await notificationsOf("n1math")).some((item) => item.title === "Nouvelle salle attribuée — Salle D-01"));
    assert.ok(!(await notificationsOf("n1")).some((item) => item.title === "Nouvelle salle attribuée — Salle D-01"));
  });

  test("PATCH /api/rooms/:code/departments : salle partagée entre départements, chefs notifiés, audit RG-16", async () => {
    for (const alias of ["n1", "n1math", "teacher", "studentG1"]) {
      assert.equal((await call("PATCH", "/api/rooms/Salle%20D-01/departments", { as: alias, body: { departments: [INFO, MATH] } })).status, 403, alias);
    }
    assert.equal((await call("PATCH", "/api/rooms/Salle%20D-01/departments", { as: "n2", body: { departments: "tous" } })).status, 400);
    assert.equal((await call("PATCH", "/api/rooms/Salle%20Z-99/departments", { as: "n2", body: { departments: [INFO] } })).status, 404);
    const shared = await call("PATCH", "/api/rooms/Salle%20D-01/departments", { as: "n2", body: { departments: [INFO, MATH] } });
    assert.equal(shared.status, 200);
    assert.deepEqual(shared.body.departments, [INFO, MATH]);
    assert.equal(shared.body.shared, true);
    const audit = latestAudit("ROOM_ALLOCATION_UPDATE");
    assert.equal(audit.actorRole, "N2");
    assert.deepEqual(audit.meta.added, [INFO]);
    assert.ok((await notificationsOf("n1")).some((item) => item.title === "Salle attribuée — Salle D-01" && item.targetTab === "salles"));
    // Retrait : le département concerné est prévenu.
    await call("PATCH", "/api/rooms/Salle%20D-01/departments", { as: "n2", body: { departments: [MATH] } });
    assert.ok((await notificationsOf("n1")).some((item) => item.title === "Salle retirée — Salle D-01"));
  });

  test("GET /api/rooms : N1 ne voit que les salles de son département (avec partage) ; N2 / A2 tout le parc", async () => {
    const math = (await call("GET", "/api/rooms", { as: "n1math" })).body;
    assert.ok(math.every((room) => room.departments.includes(MATH)), "isolement strict");
    assert.ok(!math.some((room) => room.code === "Salle B-04"), "salle réservée à l'Informatique invisible");
    const amphi = math.find((room) => room.code === "Amphi A");
    assert.equal(amphi.shared, true);
    assert.deepEqual(amphi.departments, [INFO, MATH]);
    const info = (await call("GET", "/api/rooms", { as: "n1" })).body;
    assert.ok(info.some((room) => room.code === "Salle S-10" && room.status === "maintenance"));
    assert.ok(!info.some((room) => room.code === "Salle D-01"));
    const all = list("rooms").length;
    for (const alias of ["n2", "n3", "teacher", "studentG1"]) {
      assert.equal((await call("GET", "/api/rooms", { as: alias })).body.length, all, alias);
    }
  });

  test("EDT / EMD : salle non attribuée → 403 ; salle partagée déjà prise par l'autre département → 409 RG-05", async () => {
    const base = { promo: "Licence 3 Mathématiques", day: "jeudi", slot: "16:00", module: "Algèbre linéaire", type: "TD", group: "Groupe 1", teacher: "Dr. Karima Saidi" };
    const refused = await call("POST", "/api/sessions", { as: "n1math", body: { ...base, room: "Salle B-04" } });
    assert.equal(refused.status, 403);
    assert.match(refused.body.error, /Salle non attribuée à votre département par le Doyen/);
    const exam = await call("POST", "/api/exams", {
      as: "n1math",
      body: { module: "Algèbre linéaire", promo: "Licence 3 Mathématiques", date: "2027-01-19", slot: "08:00", room: "Labo C-07", proctors: ["Dr. Karima Saidi"] },
    });
    assert.equal(exam.status, 403);
    // Conflit RG-05 évalué sur toute la faculté : séance d'Informatique dans une salle partagée.
    const infoSession = list("sessions").find((item) => !item.date && item.promo === "Licence 3" && item.room === "Salle B-06");
    const clash = await call("POST", "/api/sessions", { as: "n1math", body: { ...base, day: infoSession.day, slot: infoSession.slot, room: "Salle B-06" } });
    assert.equal(clash.status, 409);
    assert.match(clash.body.error, /Conflit salle \(RG-05\)/);
    // Salle partagée libre : acceptée.
    const ok = await call("POST", "/api/sessions", { as: "n1math", body: { ...base, room: "Salle D-01" } });
    assert.equal(ok.status, 201);
    assert.equal((await call("DELETE", `/api/sessions/${ok.body.id}`, { as: "n1math" })).status, 200);
  });

  test("GET /api/rooms/availability : occupée (par quel département), maintenance ou disponible", async () => {
    const infoSession = list("sessions").find((item) => !item.date && item.promo === "Licence 3" && item.room === "Salle B-06");
    const res = await call("GET", `/api/rooms/availability?day=${infoSession.day}&slot=${infoSession.slot}`, { as: "n1math" });
    assert.equal(res.status, 200);
    assert.ok(res.body.every((room) => room.departments.includes(MATH)));
    const b06 = res.body.find((room) => room.code === "Salle B-06");
    assert.equal(b06.status, "occupied");
    assert.equal(b06.occupiedBy.department, INFO);
    assert.equal(b06.occupiedBy.module, infoSession.module);
    const free = res.body.find((room) => room.code === "Salle D-01");
    assert.equal(free.status, "available");
    const editing = await call("GET", `/api/rooms/availability?day=${infoSession.day}&slot=${infoSession.slot}&exclude=${infoSession.id}`, { as: "n1" });
    assert.equal(editing.body.find((room) => room.code === "Salle B-06").status, "available", "séance modifiée exclue");
    assert.equal(editing.body.find((room) => room.code === "Salle S-10").status, "maintenance");
    assert.equal((await call("GET", "/api/rooms/availability?day=vendredi&slot=08:00", { as: "n1" })).status, 400);
    assert.equal((await call("GET", "/api/rooms/availability?day=lundi&slot=07:10", { as: "n1" })).status, 400);
  });

  test("P-00 grille horaire : 08:00–17:30 en 1h30 avec pause, Ramadan 1h15 sans pause, saisies invalides 400", async () => {
    const initial = (await call("GET", "/api/settings", { as: "n1" })).body;
    assert.equal(initial.timeGrid.mode, "normal");
    assert.deepEqual(
      initial.activeSlots.map((slot) => `${slot.start}-${slot.end}${slot.isBreak ? "P" : ""}`),
      ["08:00-09:30", "09:30-11:00", "11:00-12:30", "12:30-13:00P", "13:00-14:30", "14:30-16:00", "16:00-17:30"],
    );
    const normal = await call("PUT", "/api/settings", {
      as: "n1",
      body: { timeGrid: { mode: "normal", dayStart: "08:00", dayEnd: "17:30", normalDurationMinutes: 90, lunchBreak: { enabled: true, start: "12:30", durationMinutes: 30 } } },
    });
    assert.equal(normal.status, 200);
    assert.equal(normal.body.activeSlots.filter((slot) => slot.isBreak).length, 1);

    const ramadan = await call("PUT", "/api/settings", { as: "n1", body: { timeGrid: { mode: "ramadan", ramadanDurationMinutes: 75 } } });
    assert.equal(ramadan.status, 200);
    assert.equal(ramadan.body.timeGrid.mode, "ramadan");
    assert.equal(ramadan.body.activeSlots.filter((slot) => slot.isBreak).length, 0, "pas de pause déjeuner en Ramadan");
    assert.deepEqual(
      ramadan.body.activeSlots.map((slot) => `${slot.start}-${slot.end}`),
      ["08:00-09:15", "09:15-10:30", "10:30-11:45", "11:45-13:00", "13:00-14:15", "14:15-15:30", "15:30-16:45"],
    );
    assert.match(latestAudit("SETTINGS_UPDATE").detail, /Ramadan 75 min/);
    // Étudiants et enseignants du département reçoivent la grille Ramadan.
    assert.equal((await call("GET", "/api/settings", { as: "studentG1" })).body.timeGrid.mode, "ramadan");
    assert.equal((await call("GET", "/api/settings", { as: "n1math" })).body.timeGrid.mode, "normal", "grille propre à chaque département");

    // Les heures de la grille Ramadan sont acceptées et ramenées à la position du créneau.
    const ramadanOnly = await call("POST", "/api/sessions", {
      as: "n1",
      body: { promo: "Master 2", day: "jeudi", slot: "15:30", module: "Cloud Computing", type: "TD", group: "Groupe 1", room: "Salle B-04", teacher: "M. Sofiane Amrani" },
    });
    assert.equal(ramadanOnly.status, 201);
    assert.equal(ramadanOnly.body.slot, "15:30");
    const viaStart = await call("GET", "/api/rooms/availability?day=dimanche&slot=09:15", { as: "n1" });
    const viaId = await call("GET", "/api/rooms/availability?day=dimanche&slot=09:30", { as: "n1" });
    assert.equal(viaStart.status, 200);
    assert.deepEqual(viaStart.body.map((room) => room.status), viaId.body.map((room) => room.status));
    // Une grille plus courte qui laisserait des séances hors créneau est refusée.
    assert.equal((await call("PUT", "/api/settings", { as: "n1", body: { timeGrid: { mode: "normal" } } })).status, 409, "séance de 15:30 hors grille normale");
    await call("DELETE", `/api/sessions/${ramadanOnly.body.id}`, { as: "n1" });

    for (const timeGrid of [
      { dayStart: "18:00" },
      { dayStart: "8h" },
      { normalDurationMinutes: 20 },
      { ramadanDurationMinutes: 200 },
      { mode: "nuit" },
      { mode: "normal", lunchBreak: { enabled: true, start: "07:00", durationMinutes: 30 } },
    ]) {
      assert.equal((await call("PUT", "/api/settings", { as: "n1", body: { timeGrid } })).status, 400, JSON.stringify(timeGrid));
    }
    assert.equal((await call("PUT", "/api/settings", { as: "n1", body: { timeGrid: { mode: "normal", dayEnd: "15:00" } } })).status, 409, "séances de 14:30 et 16:00 hors grille");
    const restored = await call("PUT", "/api/settings", { as: "n1", body: { timeGrid: { mode: "normal" } } });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.activeSlots.length, 7);
    assert.equal((await call("PUT", "/api/settings", { as: "teacher", body: { timeGrid: { mode: "ramadan" } } })).status, 403);
  });
});

describe("15. Doyen : rapports transmis par département et couverture départements → promos → modules", () => {
  const INFO = "Département Informatique";
  const MATH = "Département Mathématiques";
  const coverage = async (alias = "n2") => (await call("GET", "/api/faculty/coverage", { as: alias })).body;
  const findModule = (data, department, promo, name) =>
    data.departments.find((dep) => dep.department === department)?.promos.find((item) => item.promo === promo)?.modules.find((mod) => mod.name === name);

  test("GET /api/faculty/coverage : N2 / N3 seulement", async () => {
    for (const alias of ["n2", "n3"]) assert.equal((await call("GET", "/api/faculty/coverage", { as: alias })).status, 200, alias);
    for (const alias of ["studentG1", "teacher", "n1", "n1math"]) assert.equal((await call("GET", "/api/faculty/coverage", { as: alias })).status, 403, alias);
  });

  test("Couverture : chaque département, chaque promo, chaque module, enseignant manquant repéré", async () => {
    const data = await coverage();
    const info = data.departments.find((dep) => dep.department === INFO);
    const math = data.departments.find((dep) => dep.department === MATH);
    assert.deepEqual(info.promos.map((item) => item.promo).slice(0, 5), ["Licence 1", "Licence 2", "Licence 3", "Master 1", "Master 2"], "promos dans l'ordre L1 → M2");
    assert.deepEqual(math.promos.map((item) => item.promo), ["Licence 3 Mathématiques"]);
    assert.equal(info.head.matricule, ACCOUNTS.n1);
    assert.equal(math.head.matricule, ACCOUNTS.n1math);
    // Module programmé à l'EDT → couvert.
    const reseaux = findModule(data, INFO, "Licence 3", "Réseaux");
    assert.equal(reseaux.missingTeacher, false);
    assert.equal(reseaux.status, "assigned");
    assert.ok(reseaux.scheduledTeachers.includes("Dr. Amine Benali"));
    // « Enseignant manquant » ⇔ ni attribution M0 ni séance EDT pour (promo, module).
    let missingSeen = 0;
    for (const dep of data.departments) {
      for (const promo of dep.promos) {
        for (const mod of promo.modules) {
          const assigned = list("moduleAssignments").some((item) => item.moduleName === mod.name && item.teacherName);
          const scheduled = list("sessions").some((item) => item.promo === promo.promo && item.module === mod.name && !item.date && item.status !== "rattrapage");
          assert.equal(mod.missingTeacher, !assigned && !scheduled, `${promo.promo} · ${mod.name}`);
          assert.equal(mod.status, mod.missingTeacher ? "missing" : "assigned");
          if (mod.missingTeacher) {
            missingSeen += 1;
            assert.equal(mod.assignedTeacher, null);
            assert.deepEqual(mod.scheduledTeachers, []);
          }
        }
      }
    }
    assert.ok(missingSeen > 0, "des modules sans enseignant");
    // Attribution M0 seule (auto-sélection des vœux) : couvert par l'enseignant attribué.
    const algo1 = findModule(data, INFO, "Licence 1", "Algorithmique 1");
    assert.equal(algo1.missingTeacher, false);
    assert.equal(algo1.assignedTeacher, "Pr. Rachid Meziane");
    // Totaux cohérents par promo, département et faculté.
    for (const dep of data.departments) {
      assert.equal(dep.totalPromos, dep.promos.length);
      assert.equal(dep.totalModules, dep.promos.reduce((sum, item) => sum + item.totalModules, 0));
      assert.equal(dep.missingCount, dep.promos.reduce((sum, item) => sum + item.missingCount, 0));
      assert.equal(dep.coveredCount + dep.missingCount, dep.totalModules);
      for (const promo of dep.promos) assert.equal(promo.missingCount, promo.modules.filter((mod) => mod.missingTeacher).length);
    }
    assert.ok(info.missingCount > 0);
    assert.equal(data.totals.missingCount, data.departments.reduce((sum, dep) => sum + dep.missingCount, 0));
  });

  test("Couverture : un module devient couvert après programmation EDT ou attribution M0", async () => {
    const before = (await coverage()).departments.find((dep) => dep.department === INFO);
    const target = before.promos.flatMap((promo) => promo.modules.filter((mod) => mod.missingTeacher).map((mod) => ({ promo: promo.promo, name: mod.name })))[0];
    const level = list("levels").find((item) => item.name === target.promo);
    const free = (await call("GET", "/api/rooms/availability?day=jeudi&slot=16:00", { as: "n1" })).body.find((room) => room.status === "available" && room.type === "TD");
    const created = await call("POST", "/api/sessions", {
      as: "n1",
      body: { promo: target.promo, day: "jeudi", slot: "16:00", module: target.name, type: "TD", group: level.groups[0], room: free.code, teacher: "Dr. Nadia Khelifi", reason: "Test couverture" },
    });
    assert.equal(created.status, 201, created.body.error);
    const afterEdt = await coverage();
    const algo = findModule(afterEdt, INFO, target.promo, target.name);
    assert.equal(algo.missingTeacher, false);
    assert.deepEqual(algo.scheduledTeachers, ["Dr. Nadia Khelifi"]);
    assert.equal(afterEdt.departments.find((dep) => dep.department === INFO).missingCount, before.missingCount - 1);
    await call("DELETE", `/api/sessions/${created.body.id}`, { as: "n1", body: { reason: "Test couverture" } });

    // M0 : module du catalogue sans séance, attribué par le chef de département.
    insert("modules", { id: "mod-cov-1", code: "MAT 309", name: "Statistique inférentielle", promo: "Licence 3 Mathématiques", types: ["CM", "TD"], hours: 45, totalSessions: 14 });
    const missing = findModule(await coverage(), MATH, "Licence 3 Mathématiques", "Statistique inférentielle");
    assert.equal(missing.missingTeacher, true);
    assert.deepEqual(missing.types, ["CM", "TD"]);
    const assigned = await call("POST", "/api/wishes/assign", { as: "n1math", body: { moduleName: "Statistique inférentielle", teacherMatricule: "ENS-2026-11", type: "CM" } });
    assert.equal(assigned.status, 200);
    const covered = findModule(await coverage("n3"), MATH, "Licence 3 Mathématiques", "Statistique inférentielle");
    assert.equal(covered.missingTeacher, false);
    assert.equal(covered.assignedTeacher, "Dr. Karima Saidi");
  });

  test("Rapports hebdomadaires : une section par département pour le doyen, mise à jour après transmission N1 → N2", async () => {
    const week = "2026-11-29";
    const fields = ["department", "head", "forwarded", "forwardedAt", "forwardedBy", "note", "teachers", "totals"];
    const before = (await call("GET", `/api/reports/weekly?week=${week}`, { as: "n2" })).body;
    assert.deepEqual(before.departmentReports.map((dep) => dep.department).sort(), [INFO, MATH]);
    for (const dep of before.departmentReports) for (const key of fields) assert.ok(key in dep, key);
    const infoBefore = before.departmentReports.find((dep) => dep.department === INFO);
    assert.equal(infoBefore.forwarded, false, "rapports reçus par le chef mais pas encore transmis");
    assert.equal(infoBefore.head, "Pr. Karim Mansouri");

    const forwarded = await call("POST", "/api/reports/weekly/forward", { as: "n1", body: { week, note: "Deux rapports reçus, RAS." } });
    assert.equal(forwarded.status, 201);
    const after = (await call("GET", `/api/reports/weekly?week=${week}`, { as: "n2" })).body;
    const info = after.departmentReports.find((dep) => dep.department === INFO);
    assert.equal(info.forwarded, true);
    assert.equal(info.forwardedBy, "Pr. Karim Mansouri");
    assert.equal(info.note, "Deux rapports reçus, RAS.");
    assert.ok(info.teachers.length >= 2);
    assert.ok(info.teachers.every((row) => ["CM", "TD", "TP", "rawHours", "weightedHours"].every((key) => key in row.taught)));
    assert.equal(info.totals.teachers, info.teachers.length);
    assert.equal(after.departmentReports.find((dep) => dep.department === MATH).forwarded, false);
    const notif = (await call("GET", "/api/notifications", { as: "n2" })).body.find((item) => item.title === `Rapport hebdomadaire transmis — ${INFO}` && item.targetId === week);
    assert.ok(notif);
    assert.equal(notif.targetTab, "pilotage", "ouvert dans Supervision par l'alias pilotage → supervision du doyen");
    const pdf = await call("GET", `/api/exports/weekly-report.pdf?week=${week}&department=${encodeURIComponent(INFO)}`, { as: "n2" });
    assert.equal(pdf.status, 200);
  });
});
