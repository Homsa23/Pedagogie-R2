/**
 * Tests d'acceptation CDC v2.0 — scénario de démo imposé sur le kit fourni.
 * Base et uploads temporaires ; horloge de démo pilotée par l'API.
 */
import { before, after, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pui-r2-cdc-"));
process.env.PUI_DATA_DIR = path.join(TMP, "data");
process.env.PUI_UPLOAD_DIR = path.join(TMP, "uploads");
process.env.PUI_NO_LISTEN = "1";
process.env.FIREBASE_PROJECT_ID = "";
process.env.QR_TTL_SECONDS = "2";

const { createApp } = await import("../src/server.js");
const { list } = await import("../src/db.js");
const { teacherLoad } = await import("../src/r2/engine.js");

let server;
let BASE;
const tokens = {};
const ACCOUNTS = {
  student: "202331045891",
  scanner: "202331045892",
  debt: "DEBT-2026-01",
  teacher: "ENS-2026-01",
  teacher2: "ENS-2026-02",
  n1: "DEPT-2026-01",
  n1b: "DEPT-2026-02",
  n2: "FAC-2026-01",
  n3: "REC-2026-01",
  ats: "ATS-2026-01",
};

async function call(method, url, { as, body, form } = {}) {
  const init = { method, headers: {} };
  if (as) init.headers.Authorization = `Bearer ${tokens[as]}`;
  if (form) init.body = form;
  else if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${BASE}${url}`, init);
  const type = response.headers.get("content-type") ?? "";
  const payload = type.includes("json") ? await response.json() : await response.arrayBuffer();
  return { status: response.status, body: payload, type };
}

const setClock = (iso) => call("POST", "/api/r2/clock", { as: "n1", body: { setTo: iso } });
const local = (date, time) => `${date}T${time}:00`;
const addMinutes = (date, time, minutes) => {
  const d = new Date(local(date, time));
  d.setMinutes(d.getMinutes() + minutes);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
};

before(async () => {
  const { app } = await createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  BASE = `http://127.0.0.1:${server.address().port}`;
  for (const [key, matricule] of Object.entries(ACCOUNTS)) {
    const res = await call("POST", "/api/auth/login", { body: { matricule, password: "demo1234" } });
    assert.equal(res.status, 200, `connexion ${matricule}`);
    tokens[key] = res.body.token;
  }
  await setClock("2026-12-05T10:00:00");
});

after(() => {
  server?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe("Kit et droits (RG-03, matrice RBAC)", () => {
  test("le kit contient 8 facultés, 2 départements détaillés, 12 salles dont 1 en maintenance", () => {
    assert.equal(list("faculties").length, 8);
    assert.equal(list("specialties").length, 4);
    assert.equal(list("studyGroups").length, 12);
    assert.equal(list("classrooms").length, 12);
    assert.equal(list("classrooms").filter((r) => r.r13Status === "maintenance").length, 1);
    assert.equal(list("teachers").filter((t) => t.type === "permanent").length, 8);
    assert.equal(list("teachers").filter((t) => t.departmentIds.length === 2).length, 1);
    assert.equal(list("debtEnrollments").length, 3);
    assert.equal(list("roomAllocations").length, 0, "attribution à faire par la faculté pendant la démo");
  });

  test("un chef ne voit ni ne modifie le département de l'autre", async () => {
    const tt = await call("GET", "/api/r2/timetable?departmentId=dep-info", { as: "n1b" });
    assert.equal(tt.status, 200);
    assert.equal(tt.body.sessions.length, 0);
    assert.equal((await call("PUT", "/api/r2/settings", { as: "n1b", body: { departmentId: "dep-info", absenceThreshold: 3 } })).status, 403);
    assert.equal((await call("GET", "/api/r2/dashboard/department?departmentId=dep-info", { as: "n1b" })).status, 403);
    assert.equal((await call("GET", "/api/r2/timetable/conflicts?departmentId=dep-info", { as: "n1b" })).status, 403);
  });

  test("N3 saisit le calendrier mais ne modifie rien d'opérationnel ; A3 lit seulement", async () => {
    const cal = (await call("GET", "/api/r2/calendar", { as: "n3" })).body;
    assert.equal((await call("PUT", "/api/r2/calendar", { as: "n3", body: { ...cal, reason: "Vérification" } })).status, 200);
    assert.equal((await call("PUT", "/api/r2/calendar", { as: "n1", body: cal })).status, 403);
    assert.equal((await call("PUT", "/api/r2/settings", { as: "n3", body: { absenceThreshold: 4 } })).status, 403);
    assert.equal((await call("PUT", "/api/r2/rooms/allocations", { as: "n3", body: { departmentId: "dep-info", roomIds: [] } })).status, 403);
    assert.equal((await call("GET", "/api/r2/timetable", { as: "ats" })).status, 200);
    assert.equal((await call("POST", "/api/r2/timetable", { as: "ats", body: {} })).status, 403);
  });
});

describe("Scénario de démo", () => {
  test("1. le doyen attribue les salles ; le rapport montre exactement les 5 conflits du kit", async () => {
    assert.equal((await call("POST", "/api/r2/rooms/allocations/suggested", { as: "n2" })).status, 200);
    const rooms = await call("GET", "/api/r2/rooms", { as: "n1" });
    assert.ok(rooms.body.every((r) => r.departments.includes("dep-info")), "N1 ne voit que ses salles");
    const report = await call("GET", "/api/r2/timetable/conflicts", { as: "n1" });
    assert.equal(report.status, 200);
    assert.equal(report.body.blocking.length, 5);
    assert.deepEqual([...new Set(report.body.blocking.map((c) => c.rule))].sort(), ["RG-04", "RG-05", "RG-06", "RG-07"]);
    assert.deepEqual(report.body.blocking.filter((c) => c.rule === "RG-07").map((c) => c.kind).sort(), ["capacite", "type"]);
    assert.ok(report.body.elapsedMs < 300, `rapport en ${report.body.elapsedMs} ms`);
    assert.ok(report.body.warnings.some((w) => w.rule === "RG-21"), "avertissement étudiant endetté");
  });

  test("2. paramétrage : grilles (chevauchement refusé), pondérations, référence, comptage", async () => {
    const overlap = await call("PUT", "/api/r2/settings/grid/normale", { as: "n1", body: { slots: [{ start: "08:00", end: "09:30" }, { start: "09:00", end: "10:30" }], pause: null } });
    assert.equal(overlap.status, 400);
    const pauseClash = await call("PUT", "/api/r2/settings/grid/normale", { as: "n1", body: { slots: [{ start: "08:00", end: "09:30" }, { start: "12:00", end: "13:30" }], pause: { start: "12:50", duration: 10 } } });
    assert.equal(pauseClash.status, 400);
    const normal = await call("PUT", "/api/r2/settings/grid/normale", {
      as: "n1",
      body: {
        slots: [["08:00", "09:30"], ["09:40", "11:10"], ["11:20", "12:50"], ["13:05", "14:35"], ["14:45", "16:15"], ["16:25", "17:55"]].map(([start, end]) => ({ start, end })),
        pause: { start: "12:50", duration: 15 },
      },
    });
    assert.equal(normal.status, 200);
    const ramadan = await call("PUT", "/api/r2/settings/grid/ramadan", {
      as: "n1",
      body: {
        slots: [["09:00", "10:15"], ["10:25", "11:40"], ["11:50", "13:05"], ["13:20", "14:35"], ["14:45", "16:00"], ["16:10", "17:25"]].map(([start, end]) => ({ start, end })),
        pause: { start: "13:05", duration: 15 },
      },
    });
    assert.equal(ramadan.status, 200);
    const settings = await call("PUT", "/api/r2/settings", {
      as: "n1",
      body: { weightTD: 1, weightTP: 0.75, referenceLoads: { Pr: 6, MCA: 7.5, MCB: 7.5, MAA: 9, MAB: 9 }, countedCourses: { "c-ang": false }, countCM: false, absenceThreshold: 5 },
    });
    assert.equal(settings.status, 200);
    assert.ok(list("audit").some((a) => a.action === "DEPT_SETTINGS" && a.before && a.after), "RG-16 avant/après");
  });

  let campaignId;
  test("3. vœux : < 3 choix refusé, relance ciblée, proposition, vacataire, surcharge, validation", async () => {
    const mine = await call("GET", "/api/r2/wishes/mine", { as: "teacher" });
    campaignId = mine.body.find((w) => w.campaign.departmentId === "dep-info").campaign.id;
    const short = await call("PUT", `/api/r2/wishes/${campaignId}`, { as: "teacher", body: { choices: [{ courseId: "c-gl", type: "TD" }, { courseId: "c-bdd", type: "CM" }] } });
    assert.equal(short.status, 400);
    const tracking = await call("GET", `/api/r2/campaigns/${campaignId}/tracking`, { as: "n1" });
    assert.equal(tracking.body.submitted, 4);
    assert.equal(tracking.body.total, 5);
    assert.deepEqual(tracking.body.late.map((t) => t.id), ["t-5"]);
    const remind = await call("POST", `/api/r2/campaigns/${campaignId}/remind`, { as: "n1" });
    assert.deepEqual(remind.body.reminded.map((t) => t.id), ["t-5"]);
    const relance = list("notifications").find((n) => n.kind === "relance_voeux");
    assert.deepEqual(relance.audience.teacherIds, ["t-5"], "relance aux seuls retardataires");

    assert.equal((await call("POST", `/api/r2/campaigns/${campaignId}/close`, { as: "n1" })).status, 200);
    const locked = await call("PUT", `/api/r2/wishes/${campaignId}`, { as: "teacher", body: { choices: [{ courseId: "c-gl", type: "TD" }, { courseId: "c-bdd", type: "CM" }, { courseId: "c-se", type: "CM" }] } });
    assert.equal(locked.status, 423);

    const proposal = await call("POST", `/api/r2/campaigns/${campaignId}/propose`, { as: "n1" });
    assert.equal(proposal.status, 200);
    const uncovered = proposal.body.units.filter((u) => !u.covered);
    assert.ok(uncovered.length > 0, "au moins un besoin non couvert");
    for (const unit of uncovered) {
      const res = await call("POST", "/api/r2/assignments", { as: "n1", body: { campaignId, courseId: unit.courseId, type: unit.type, targetId: unit.targetId, teacherId: "v-1" } });
      assert.equal(res.status, 200);
    }
    let view = (await call("GET", `/api/r2/campaigns/${campaignId}/assignments`, { as: "n1" })).body;
    assert.equal(view.units.filter((u) => !u.covered).length, 0, "besoins couverts après vacataire");
    assert.ok(view.teachers.find((t) => t.id === "v-1").hours > 0, "volume du vacataire calculé");

    const over = view.teachers.find((t) => t.status === "surcharge");
    assert.ok(over, "une surcharge à traiter");
    const unit = view.units.find((u) => u.assignment?.teacherId === over.id);
    assert.equal((await call("POST", "/api/r2/assignments", { as: "n1", body: { campaignId, courseId: unit.courseId, type: unit.type, targetId: unit.targetId, teacherId: "t-5" } })).status, 200);

    view = (await call("POST", `/api/r2/campaigns/${campaignId}/validate`, { as: "n1" })).body;
    assert.ok(view.campaign.validatedAt);
    for (const t of view.teachers) {
      const items = list("assignments").filter((a) => a.teacherId === t.id && a.departmentId === "dep-info");
      const n = (type) => items.filter((a) => a.type === type).reduce((s, a) => s + a.weekly, 0);
      assert.equal(t.hours, Math.round((n("CM") + n("TD") * 1 + n("TP") * 0.75) * 1.5 * 100) / 100, `RG-15 ${t.name}`);
    }
    const noReason = await call("POST", "/api/r2/assignments", { as: "n1", body: { campaignId, courseId: unit.courseId, type: unit.type, targetId: unit.targetId, teacherId: over.id } });
    assert.equal(noReason.status, 400, "motif obligatoire après validation");
    assert.ok(list("notifications").some((n) => n.kind === "charge_affectee" && n.audience.teacherIds.includes("t-1")));
  });

  test("4. EDT : V-07, résolution par propositions (≥ 3), publication ; le second chef ne voit rien", async () => {
    const unassigned = await call("POST", "/api/r2/timetable", { as: "n1", body: { courseId: "c-gl", type: "TD", groupId: "grp-isil-2", teacherId: "t-3", roomId: "r-td-02", day: "jeudi", slot: 6 } });
    assert.equal(unassigned.status, 422);
    assert.equal(unassigned.body.rule, "V-07");

    const firstReport = (await call("GET", "/api/r2/timetable/conflicts", { as: "n1" })).body;
    const probe = firstReport.blocking.find((c) => c.rule === "RG-05" && c.kind === "salle" && c.existing);
    const probeSession = list("templateSessions").find((s) => s.id === probe.sessionId);
    const rejected = await call("PUT", `/api/r2/timetable/${probeSession.id}`, { as: "n1", body: { day: probeSession.day } });
    assert.equal(rejected.status, 409);
    assert.match(rejected.body.error, /RG-05/);
    assert.ok(rejected.body.existing, "la séance déjà en place est nommée");
    assert.ok(rejected.body.proposals.length >= 3, "au moins 3 propositions");

    for (let i = 0; i < 10; i += 1) {
      const report = (await call("GET", "/api/r2/timetable/conflicts", { as: "n1" })).body;
      if (report.blocking.length === 0) break;
      const conflict = report.blocking[0];
      const check = await call("POST", "/api/r2/timetable/check", { as: "n1", body: { id: conflict.sessionId } });
      assert.ok(check.body.proposals.length > 0, `propositions pour ${conflict.message}`);
      const p = check.body.proposals[0];
      const applied = await call("PUT", `/api/r2/timetable/${conflict.sessionId}`, { as: "n1", body: { day: p.day, slot: p.slot, roomId: p.roomId } });
      assert.equal(applied.status, 200, JSON.stringify(applied.body));
    }
    assert.equal((await call("GET", "/api/r2/timetable/conflicts", { as: "n1" })).body.blocking.length, 0);
    const published = await call("POST", "/api/r2/timetable/publish", { as: "n1" });
    assert.equal(published.status, 200);
    assert.ok(published.body.generated > 0);
    const other = await call("GET", "/api/r2/timetable", { as: "n1b" });
    assert.ok(other.body.sessions.every((s) => s.departmentId === "dep-math"));
  });

  test("5. aucune séance datée un jour férié ; le Ramadan suit la grille Ramadan ; choix de l'endetté", async () => {
    const summary = (await call("GET", "/api/r2/dated-sessions/summary", { as: "n1" })).body;
    assert.ok(summary.holidays.every((h) => h.sessions === 0));
    assert.ok(summary.ramadan.sessions > 0);
    const ramadanStarts = ["09:00", "10:25", "11:50", "13:20", "14:45", "16:10"];
    assert.ok(list("datedSessions").filter((d) => d.grid === "ramadan").every((d) => ramadanStarts.includes(d.start)));
    assert.ok(list("datedSessions").every((d) => !["2026-12-24", "2027-01-01", "2027-01-12"].includes(d.date)));

    const debts = (await call("GET", "/api/r2/debts/mine", { as: "debt" })).body;
    const overlap = debts.flatMap((d) => d.overlaps.map((o) => ({ debt: d, o })))[0];
    assert.ok(overlap, "chevauchement de l'étudiant endetté");
    assert.equal((await call("POST", `/api/r2/debts/${overlap.debt.id}/choice`, { as: "debt", body: { key: overlap.o.key, choice: "dette" } })).status, 200);
    const tt = (await call("GET", "/api/r2/timetable", { as: "debt" })).body.sessions;
    const home = tt.find((s) => s.id === overlap.o.homeSession.id);
    assert.equal(home.followed, false, "la vue EDT reflète le choix");
    const dated = list("datedSessions").find((d) => d.templateId === overlap.o.debtSession.id && !d.historique);
    const roster = (await import("../src/r2/services.js")).rosterOf(dated);
    assert.ok(roster.some((s) => s.matricule === "DEBT-2026-01"), "la liste d'appel reflète le choix");
  });

  test("6. une séance publiée déplacée : motif obligatoire, seuls les concernés sont notifiés", async () => {
    const session = list("templateSessions").find((s) => s.departmentId === "dep-info" && s.teacherId === "t-2" && s.groupId && s.groupId !== "grp-isil-1");
    const check = (await call("POST", "/api/r2/timetable/check", { as: "n1", body: { id: session.id, slot: 6, day: "jeudi" } })).body;
    const target = check.blocking.length === 0 ? { day: "jeudi", slot: 6 } : check.proposals[0];
    assert.equal((await call("PUT", `/api/r2/timetable/${session.id}`, { as: "n1", body: target })).status, 400);
    const moved = await call("PUT", `/api/r2/timetable/${session.id}`, { as: "n1", body: { ...target, motif: "Indisponibilité de salle" } });
    assert.equal(moved.status, 200);
    const seenBy = async (who) => (await call("GET", "/api/notifications", { as: who })).body.some((n) => n.kind === "seance_deplacee");
    assert.equal(await seenBy("teacher2"), true);
    assert.equal(await seenBy("student"), false, "un étudiant non concerné n'est pas notifié");
    assert.ok(list("audit").some((a) => a.action === "EDT_PUBLISHED_MOVE" && a.reason === "Indisponibilité de salle"));
  });

  let rollCallId;
  test("7. appel QR : scan valide, second scan, non-inscrit et code expiré refusés ; préavis et alerte", async () => {
    const dated = list("datedSessions")
      .filter((d) => !d.historique && d.courseId === "c-gl" && d.type === "TD" && d.groupId === "grp-isil-1" && d.status === "prevue")
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    rollCallId = dated.id;
    await setClock(addMinutes(dated.date, dated.start, -5));
    assert.equal((await call("POST", `/api/r2/rollcall/${dated.id}/open`, { as: "teacher" })).status, 409, "pas avant le début");
    await setClock(addMinutes(dated.date, dated.start, 2));
    assert.equal((await call("POST", `/api/r2/rollcall/${dated.id}/open`, { as: "teacher" })).status, 200);
    const expired = (await call("GET", `/api/r2/rollcall/${dated.id}/qr`, { as: "teacher" })).body;
    assert.equal(expired.ttlSeconds, 2);
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal((await call("POST", "/api/r2/rollcall/scan", { as: "scanner", body: { code: expired.code } })).status, 410);
    const qr = (await call("GET", `/api/r2/rollcall/${dated.id}/qr`, { as: "teacher" })).body;
    assert.equal((await call("POST", "/api/r2/rollcall/scan", { as: "scanner", body: { code: qr.code } })).status, 201);
    assert.equal((await call("POST", "/api/r2/rollcall/scan", { as: "scanner", body: { code: qr.code } })).status, 409);
    assert.equal((await call("POST", "/api/r2/rollcall/scan", { as: "debt", body: { code: qr.code } })).status, 403);
    const closed = await call("POST", `/api/r2/rollcall/${dated.id}/close`, { as: "teacher" });
    assert.equal(closed.status, 200);
    const kinds = closed.body.alerts.map((a) => `${a.studentId}:${a.kind}`);
    assert.ok(kinds.includes("stu-202331050104:preavis"), "4 → 5 : préavis");
    assert.ok(kinds.includes("stu-202331045891:depassement"), "5 → 6 : alerte");
    assert.ok(!kinds.some((k) => k.startsWith("stu-202331050108") || k.startsWith("stu-202331050107")), "CM et matière non comptée : rien");
    const n1Alerts = (await call("GET", "/api/notifications", { as: "n1" })).body.filter((n) => n.kind === "seuil_depasse");
    assert.ok(n1Alerts.some((n) => n.message.includes("Sadaoui")));
    const counters = (await call("GET", "/api/r2/absences/mine", { as: "student" })).body.counters.find((c) => c.courseId === "c-gl");
    assert.equal(counters.counted, 6);
    assert.equal((await call("POST", "/api/r2/rollcall/scan", { as: "scanner", body: { code: qr.code } })).status, 409, "pas de scan après clôture");
  });

  test("8. justificatif accepté : le compteur baisse et l'étudiant sort de la liste ; loi 18-07", async () => {
    const mine = (await call("GET", "/api/r2/absences/mine", { as: "student" })).body;
    const absence = mine.absences.find((a) => a.datedSessionId === rollCallId);
    assert.ok(absence.canJustify);
    const form = new FormData();
    form.append("absenceIds", absence.id);
    form.append("note", "Certificat médical");
    form.append("file", new Blob([Buffer.from("%PDF-1.4\n%%EOF\n")], { type: "application/pdf" }), "certificat.pdf");
    const submitted = await call("POST", "/api/r2/justifications", { as: "student", form });
    assert.equal(submitted.status, 201);
    const id = submitted.body.id;
    assert.equal((await call("GET", "/api/r2/justifications", { as: "n2" })).status, 403);
    assert.equal((await call("GET", `/api/r2/justifications/${id}/file`, { as: "n2" })).status, 403);
    assert.equal((await call("GET", `/api/r2/justifications/${id}/file`, { as: "n3" })).status, 403);
    assert.equal((await call("GET", `/api/r2/justifications/${id}/file`, { as: "scanner" })).status, 403);
    assert.equal((await call("GET", `/api/r2/justifications/${id}/file`, { as: "n1b" })).status, 403);
    assert.equal((await call("GET", `/api/r2/justifications/${id}/file`, { as: "n1" })).status, 200);
    const before = (await call("GET", "/api/r2/absences/department", { as: "n1" })).body.beyond;
    assert.ok(before.some((b) => b.matricule === "202331045891"));
    assert.equal((await call("POST", `/api/r2/justifications/${id}/decide`, { as: "n1", body: { decision: "acceptee" } })).status, 200);
    const afterList = (await call("GET", "/api/r2/absences/department", { as: "n1" })).body.beyond;
    assert.ok(!afterList.some((b) => b.matricule === "202331045891"));
    const n2View = (await call("GET", "/api/r2/absences/department?departmentId=dep-info", { as: "n2" })).body;
    assert.equal(n2View.students.length, 0, "N2 : indicateurs sans détail nominatif");
  });

  test("9. appel non ouvert à +15 min : enseignant absent présumé, chef notifié, absence confirmée", async () => {
    const dated = list("datedSessions")
      .filter((d) => !d.historique && d.status === "prevue" && d.departmentId === "dep-info" && d.teacherId === "t-3")
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0];
    await setClock(addMinutes(dated.date, dated.start, 16));
    const flagged = list("datedSessions").find((d) => d.id === dated.id);
    assert.equal(flagged.status, "absent_presume");
    const notes = (await call("GET", "/api/notifications", { as: "n1" })).body;
    assert.ok(notes.some((n) => n.kind === "absence_enseignant" && n.title === "Enseignant absent présumé"));
    const absence = list("teacherAbsences").find((a) => a.datedSessionId === dated.id);
    const replacements = await call("GET", `/api/r2/teacher-absences/${absence.id}/replacements`, { as: "n1" });
    assert.equal(replacements.status, 200);
    const decided = await call("POST", `/api/r2/teacher-absences/${absence.id}/decide`, { as: "n1", body: { decision: "confirmee", reason: "Absence non justifiée" } });
    assert.equal(decided.status, 200);
    assert.equal(decided.body.status, "confirmee");
    assert.equal(decided.body.decidedBy, "DEPT-2026-01");
    const dash = (await call("GET", "/api/r2/dashboard/department", { as: "n1" })).body;
    assert.ok(dash.teacherAbsences.toMakeUp.some((x) => x.id === absence.id), "séance à rattraper au tableau de bord");
  });

  test("10. EMD : un second EMD de la même section sur le même créneau est refusé ; publication ; éditions", async () => {
    const period = (await call("GET", "/api/r2/exams", { as: "n1" })).body.period;
    const date = period.start;
    const ok = await call("POST", "/api/r2/exams", { as: "n1", body: { courseId: "c-gl", sectionId: "sec-isil", date, slot: 1, roomIds: ["r-amphi-a"], proctorIds: ["t-1", "t-3"] } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const clash = await call("POST", "/api/r2/exams", { as: "n1", body: { courseId: "c-bdd", sectionId: "sec-isil", date, slot: 1, roomIds: ["r-td-01", "r-td-02", "r-td-03"], proctorIds: ["t-2"] } });
    assert.equal(clash.status, 409);
    assert.ok(clash.body.conflicts.some((c) => c.rule === "RG-06"));
    assert.ok(clash.body.proposals.length > 0);
    assert.equal((await call("POST", "/api/r2/exams/publish", { as: "n1" })).status, 200);

    const editions = [
      "/api/r2/editions/specialty/spec-isil/timetable.pdf",
      "/api/r2/editions/specialty/spec-isil/exams.pdf",
      "/api/r2/editions/teacher/t-1/timetable.pdf",
      "/api/r2/editions/room/r-amphi-a/occupation.pdf",
      "/api/r2/editions/teacher/t-1/load.pdf",
      "/api/r2/editions/workload.pdf",
    ];
    for (const url of editions) {
      const res = await call("GET", url, { as: "n1" });
      assert.equal(res.status, 200, url);
      assert.match(res.type, /application\/pdf/);
    }
    assert.equal((await call("GET", "/api/r2/editions/room/r-amphi-b/occupation.pdf", { as: "n1" })).status, 403, "salle non attribuée");
  });

  test("11. tableaux de bord : le doyen compare les deux départements ; TB-04 = D-04 ; TB-03 = M0", async () => {
    const faculty = await call("GET", "/api/r2/dashboard/faculty", { as: "n2" });
    assert.equal(faculty.status, 200);
    assert.equal(faculty.body.comparison.length, 2);
    assert.equal((await call("GET", "/api/r2/dashboard/faculty", { as: "n1" })).status, 403);
    const dash = (await call("GET", "/api/r2/dashboard/department", { as: "n1" })).body;
    const { roomOccupation } = await import("../src/r2/stats.js");
    const amphi = dash.rooms.rooms.find((r) => r.roomId === "r-amphi-a");
    assert.equal(amphi.rate, roomOccupation("r-amphi-a", "dep-info").rate);
    const campaign = (await call("GET", `/api/r2/campaigns/${campaignId}`, { as: "n1" })).body;
    assert.equal(dash.workload.coverage.covered, campaign.coverageStats.covered);
    assert.equal(dash.workload.submission.rate, campaign.tracking.rate);
    for (const t of dash.workload.teachers) assert.equal(t.hours, teacherLoad(t.id, "dep-info").hours);
    const university = await call("GET", "/api/r2/dashboard/university", { as: "n3" });
    assert.equal(university.body.faculties.length, 8);
    const fac1 = university.body.faculties.find((f) => f.id === "fac-1");
    assert.equal(fac1.students, faculty.body.comparison.reduce((s, d) => s + d.students, 0));
  });

  test("PROGRES reste en lecture seule", async () => {
    assert.equal((await call("POST", "/api/progres/grades", { as: "n1", body: {} })).status, 405);
  });
});
