import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  LogOut,
  Mail,
  Plus,
  ShieldAlert,
  ShieldCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import { roomDepartmentsOf, useAppData } from "./AppData";
import {
  PortalLayout,
  useNotificationNavigation,
  Notice,
  PortalHeader,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { MessagesTab } from "./Messaging";
import AuditJournal from "./AuditJournal";
import { WishSupervisionSummary } from "./WishesPanels";
import { SupervisionAnalytics } from "./ReportsPanels";

const DEAN_TABS = [
  { id: "exclusions", label: "Exclusions", icon: ShieldAlert },
  { id: "supervision", label: "Supervision", icon: Eye },
  { id: "salles", label: "Salles & Attribution", shortLabel: "Salles", icon: Building2 },
  { id: "messages", label: "Messages", icon: Mail },
  { id: "profil", label: "Profil", icon: UserRound },
];

/* C-02 / RG-05 : le doyen gère le parc de salles et leur attribution aux départements. */
const shortDepartment = (name) => name.replace(/^Département (d')?/, "");
const EMPTY_ROOM = { code: "", type: "TD", building: "", capacity: 40, status: "available", departments: [] };

function DeanRoomsTab() {
  const { rooms, academicLevels, createRoom, setRoomDepartments } = useAppData();
  const departments = [
    ...new Set([
      "Département Informatique",
      "Département Mathématiques",
      ...academicLevels.map((lvl) => lvl.department).filter(Boolean),
      ...rooms.flatMap((room) => roomDepartmentsOf(room)),
    ]),
  ];
  const [form, setForm] = useState(EMPTY_ROOM);
  const [busy, setBusy] = useState(null);
  const [feedback, setFeedback] = useState(null);

  async function handleCreate(event) {
    event.preventDefault();
    setBusy("create");
    const res = await createRoom({ ...form, capacity: Number(form.capacity) });
    setBusy(null);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setFeedback({ tone: "success", text: `Salle ${res.data.code} ajoutée — chefs de département notifiés.` });
    setForm(EMPTY_ROOM);
  }

  async function toggleDepartment(room, department) {
    const current = roomDepartmentsOf(room);
    const next = current.includes(department) ? current.filter((dep) => dep !== department) : [...current, department];
    setBusy(room.code);
    const res = await setRoomDepartments(room.code, next);
    setBusy(null);
    setFeedback(
      res.ok
        ? { tone: "success", text: `Attribution de ${room.code} mise à jour — chefs de département notifiés.` }
        : { tone: "error", text: res.error },
    );
  }

  const toggleFormDepartment = (department) =>
    setForm((current) => ({
      ...current,
      departments: current.departments.includes(department)
        ? current.departments.filter((dep) => dep !== department)
        : [...current.departments, department],
    }));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Parc de salles R13 · C-02</p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">Salles & Attribution</h1>
        <p className="mt-1 text-xs text-slate-500">
          Ajoutez des salles et choisissez les départements qui peuvent les programmer. Une salle cochée pour plusieurs départements est partagée : les conflits restent contrôlés sur toute la faculté (RG-05).
        </p>
      </div>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <form onSubmit={handleCreate} aria-labelledby="dean-room-form-title" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 id="dean-room-form-title" className="text-sm font-semibold text-night">
          Ajouter une salle
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="room-code" className={labelClasses}>
              Code
            </label>
            <input id="room-code" required maxLength={40} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Salle D-01" className={inputClasses} />
          </div>
          <div>
            <label htmlFor="room-type" className={labelClasses}>
              Type
            </label>
            <select id="room-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={inputClasses}>
              <option value="Amphi">Amphi</option>
              <option value="TD">TD</option>
              <option value="TP">TP</option>
            </select>
          </div>
          <div>
            <label htmlFor="room-building" className={labelClasses}>
              Bâtiment
            </label>
            <input id="room-building" required maxLength={40} value={form.building} onChange={(e) => setForm({ ...form, building: e.target.value })} placeholder="Bloc D" className={inputClasses} />
          </div>
          <div>
            <label htmlFor="room-capacity" className={labelClasses}>
              Capacité (places)
            </label>
            <input id="room-capacity" type="number" min={1} max={1000} required value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className={inputClasses} />
          </div>
          <div>
            <label htmlFor="room-status" className={labelClasses}>
              Statut initial
            </label>
            <select id="room-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClasses}>
              <option value="available">Disponible</option>
              <option value="maintenance">Maintenance R13</option>
            </select>
          </div>
        </div>
        <fieldset className="mt-4">
          <legend className={labelClasses}>Départements autorisés</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {departments.map((department) => (
              <label key={department} className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={form.departments.includes(department)}
                  onChange={() => toggleFormDepartment(department)}
                  className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-focus"
                />
                {shortDepartment(department)}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" disabled={busy === "create"} className={`${primaryButtonClasses} mt-4`}>
          <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Ajouter la salle
        </button>
      </form>

      <section aria-labelledby="dean-rooms-title">
        <h2 id="dean-rooms-title" className="text-base font-semibold text-night">
          {`Parc de salles (${rooms.length})`}
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => {
            const assigned = roomDepartmentsOf(room);
            const isMaint = room.status === "maintenance";
            return (
              <article key={room.code} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-night">{room.code}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{`${room.type} · ${room.capacity} places · ${room.building}`}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${isMaint ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#DCFCE7] text-[#166534]"}`}>
                    {isMaint ? "Maintenance R13" : "Disponible"}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  {assigned.length === 0 ? "Aucun département" : assigned.length > 1 ? `Partagée (${assigned.map(shortDepartment).join(", ")})` : shortDepartment(assigned[0])}
                </p>
                <fieldset className="mt-3 border-t border-slate-200 pt-3" disabled={busy === room.code}>
                  <legend className="sr-only">{`Départements autorisés pour ${room.code}`}</legend>
                  <div className="flex flex-wrap gap-3">
                    {departments.map((department) => (
                      <label key={department} className="inline-flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={assigned.includes(department)}
                          onChange={() => toggleDepartment(room, department)}
                          className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-focus"
                        />
                        {shortDepartment(department)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function DeanInfoStrip({ user, pendingExclusions }) {
  return (
    <section
      aria-label="Informations faculté"
      className="border-b border-slate-200 bg-white"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white"
            >
              N2
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-night sm:text-sm">
                Doyen — Faculté de Technologie / Sciences
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {user?.name ?? "Pr. Samira Boudiaf"} · N2
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              {pendingExclusions} proposition{pendingExclusions > 1 ? "s" : ""} W3
              en attente
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function DeanExclusionsTab() {
  const { exclusions, decideExclusion } = useAppData();
  const [notes, setNotes] = useState({});
  const [feedback, setFeedback] = useState(null);

  function handleDecision(exc, decision) {    const note = notes[exc.id] ?? "";
    decideExclusion({
      exclusionId: exc.id,
      decision,
      note:
        note ||
        (decision === "confirm"
          ? "Exclusion confirmée par le Doyen (N2)."
          : "Proposition refusée par le Doyen (N2)."),
    });
    setFeedback({
      tone: "success",
      text:
        decision === "confirm"
          ? `Exclusion confirmée (${exc.verificationCode}) — décision officielle générée et synchronisée avec PROGRES.`
          : `Proposition refusée pour ${exc.studentName}.`,
    });
  }

  async function handleDownloadPdf(exc) {
    try {
      await api.exclusions.downloadPdf(exc.id, exc);
      setFeedback({
        tone: "success",
        text: `PV d'exclusion PDF téléchargé (${exc.verificationCode}).`,
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        text: `Téléchargement impossible : ${error.message}`,
      });
    }
  }

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Workflow W3 · Décision N2
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Exclusions pour absentéisme
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Confirmez ou refusez les propositions d'exclusion transmises par les
          chefs de département (N1).
        </p>
      </div>

      {feedback && (
        <div className="mt-4">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      {exclusions.length > 0 ? (
        <div className="mt-6 space-y-4">
          {exclusions.map((exc) => {
            const isPending = exc.status === "proposed_n2";

            return (
              <article
                key={exc.id}
                className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold text-night">
                      {exc.studentName} ·{" "}
                      <span className="font-mono text-xs text-slate-500">
                        {exc.studentMatricule}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {exc.group} · {exc.module} · {exc.absenceCount} abs.
                      {typeof exc.absenceRate === "number"
                        ? ` (${exc.absenceRate}%)`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      exc.status === "confirmed"
                        ? "bg-[#FEE2E2] text-[#991B1B]"
                        : exc.status === "rejected"
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {exc.status === "confirmed"
                      ? "Exclusion confirmée"
                      : exc.status === "rejected"
                        ? "Refusée"
                        : "En attente N2"}
                  </span>
                </div>

                {/* Timeline horodatée W3 */}
                <ol className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  <li>
                    1. <span className="font-medium text-night">Seuil dépassé</span>{" "}
                    — {exc.absenceCount} absences non justifiées en {exc.module}
                  </li>
                  <li>
                    2.{" "}
                    <span className="font-medium text-night">
                      Proposé par N1
                    </span>{" "}
                    ({exc.proposedAt}) — {exc.reason}
                  </li>
                  <li>
                    3.{" "}
                    <span className="font-medium text-night">Décision N2</span> —{" "}
                    {exc.decidedAt
                      ? `${exc.status === "confirmed" ? "Confirmée" : "Refusée"} le ${exc.decidedAt}${
                          exc.decisionNote ? ` (${exc.decisionNote})` : ""
                        }`
                      : "En attente de décision"}
                  </li>
                </ol>

                {isPending ? (
                  <div className="mt-4 space-y-3">
                    <div>
                      <label htmlFor={`n2-note-${exc.id}`} className={labelClasses}>
                        Motif (optionnel)
                      </label>
                      <input
                        id={`n2-note-${exc.id}`}
                        type="text"
                        value={notes[exc.id] ?? ""}
                        onChange={(e) =>
                          setNotes((curr) => ({
                            ...curr,
                            [exc.id]: e.target.value,
                          }))
                        }
                        placeholder="Ex. : Motif validé par la commission de faculté."
                        className={inputClasses}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleDecision(exc, "confirm")}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#991B1B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:opacity-90"
                      >
                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.8} />
                        Confirmer l'exclusion
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(exc, "reject")}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#DCFCE7] px-3.5 py-2 text-xs font-semibold text-[#166534] transition-colors hover:opacity-90"
                      >
                        <XCircle className="h-4 w-4" strokeWidth={1.8} />
                        Refuser
                      </button>
                    </div>
                  </div>
                ) : (
                  exc.status === "confirmed" && (
                    <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-white p-3">
                      <QRCodeSVG
                        value={`PUI-W3|${exc.verificationCode}|${exc.studentMatricule}`}
                        size={72}
                        level="M"
                        bgColor="#FFFFFF"
                        fgColor="#0F172A"
                      />
                      <div className="text-xs">
                        <p className="inline-flex items-center gap-1.5 font-semibold text-night">
                          <FileCheck2 className="h-4 w-4 text-accent" strokeWidth={1.8} />
                          Décision officielle générée
                        </p>
                        <p className="mt-1 font-mono text-slate-600">
                          Réf. : {exc.verificationCode}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#166534]">
                          PROGRES API : absence finalisée synchronisée
                        </p>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(exc)}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-night"
                        >
                          <Download
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                            strokeWidth={1.8}
                          />
                          PV PDF avec QR
                        </button>
                      </div>
                    </div>
                  )
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500">
          Aucune proposition d'exclusion transmise par N1 pour le moment.
        </div>
      )}
    </>
  );
}

/* Doyen (N2) : départements → promos → modules, enseignants manquants (lecture seule). */
const RED_PILL = "bg-[#FEE2E2] text-[#991B1B]";
const GREEN_PILL = "bg-[#DCFCE7] text-[#166534]";
const coveragePill = "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold";

function FacultyCoverageSection({ onContactHead }) {
  const { loadFacultyCoverage, sessions, moduleAssignments } = useAppData();
  const [coverage, setCoverage] = useState(null);
  const [error, setError] = useState(null);
  const [department, setDepartment] = useState("all");
  const [onlyMissing, setOnlyMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    loadFacultyCoverage().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setCoverage(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions.length, moduleAssignments.length]);

  const departments = coverage?.departments ?? [];
  const shown = departments.filter((dep) => department === "all" || dep.department === department);

  return (
    <section aria-labelledby="coverage-title" className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Couverture par département et promo</p>
      <h2 id="coverage-title" className="mt-1 text-base font-semibold text-night">
        Départements · Promos · Modules & Enseignants manquants
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Un module est couvert s'il a un enseignant attribué (M0) ou programmé à l'emploi du temps. Vue en lecture seule.
      </p>

      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {coverage && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Départements", coverage.totals.departments],
              ["Modules", coverage.totals.totalModules],
              ["Modules couverts", coverage.totals.coveredCount],
              ["Modules sans enseignant", coverage.totals.missingCount],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">{label}</p>
                <p className={`mt-0.5 text-lg font-semibold ${label === "Modules sans enseignant" && value > 0 ? "text-[#991B1B]" : "text-night"}`}>{value}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label="Filtrer par département" className="flex flex-wrap gap-1.5">
              {[{ department: "all", label: "Tous les départements" }, ...departments.map((dep) => ({ department: dep.department, label: dep.department }))].map((item) => (
                <button
                  key={item.department}
                  type="button"
                  aria-pressed={department === item.department}
                  onClick={() => setDepartment(item.department)}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                    department === item.department ? "border-brand bg-brand text-white" : "border-slate-200 bg-white text-slate-600 hover:border-brand hover:text-brand"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(event) => setOnlyMissing(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-focus"
              />
              Afficher uniquement les modules sans enseignant
            </label>
          </div>

          <div className="mt-4 space-y-4">
            {shown.map((dep) => {
              const promos = dep.promos
                .map((promo) => ({ ...promo, visible: onlyMissing ? promo.modules.filter((mod) => mod.missingTeacher) : promo.modules }))
                .filter((promo) => !onlyMissing || promo.visible.length > 0);
              return (
                <article key={dep.department} className="rounded-lg border border-slate-200 p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-night">{dep.department}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {dep.head?.name ? `Chef de département : ${dep.head.name}` : "Chef de département non renseigné"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`${coveragePill} bg-slate-100 text-slate-700`}>{`${dep.coveredCount} / ${dep.totalModules} modules couverts`}</span>
                      {dep.missingCount > 0 ? (
                        <span className={`${coveragePill} ${RED_PILL}`}>{`${dep.missingCount} enseignant(s) manquant(s)`}</span>
                      ) : (
                        <span className={`${coveragePill} ${GREEN_PILL}`}>Complet</span>
                      )}
                    </div>
                  </div>
                  {dep.missingCount > 0 && dep.head?.matricule && onContactHead && (
                    <button
                      type="button"
                      onClick={() => onContactHead(dep)}
                      className={`${secondaryButtonClasses} mt-3`}
                    >
                      <Mail aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                      Contacter le chef de département
                    </button>
                  )}

                  <div className="mt-3 space-y-2">
                    {promos.length === 0 && <p className="text-xs text-slate-500">Aucun module sans enseignant dans ce département.</p>}
                    {promos.map((promo) => (
                      <details key={promo.promo} open={promo.missingCount > 0 || onlyMissing} className="rounded-lg border border-slate-200 bg-slate-50">
                        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <span className="text-[13px] font-semibold text-night">{promo.promo}</span>
                          <span className={`${coveragePill} ${promo.missingCount > 0 ? RED_PILL : GREEN_PILL}`}>
                            {`${promo.coveredCount} / ${promo.totalModules}`}
                          </span>
                        </summary>
                        <ul className="space-y-1.5 border-t border-slate-200 bg-white p-2">
                          {promo.visible.map((mod) => {
                            const teachers = [...new Set([mod.assignedTeacher, ...mod.scheduledTeachers].filter(Boolean))];
                            return (
                              <li key={mod.name} className="flex flex-col gap-1.5 rounded-md border border-slate-200 px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                  <p className="text-[12px] font-semibold text-night">
                                    {mod.code ? <span className="me-1.5 font-mono text-[11px] text-slate-500">{mod.code}</span> : null}
                                    {mod.name}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-1">
                                    {mod.types.map((type) => (
                                      <span key={type} className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                                        {type}
                                      </span>
                                    ))}
                                    {mod.assignedTeacher && <span className="text-[10px] text-slate-500">{`Attribué (M0) : ${mod.assignedTeacher}`}</span>}
                                    {mod.scheduledTeachers.length > 0 && (
                                      <span className="text-[10px] text-slate-500">{`À l'EDT : ${mod.scheduledTeachers.join(", ")}`}</span>
                                    )}
                                  </div>
                                </div>
                                {mod.missingTeacher ? (
                                  <span className={`${coveragePill} ${RED_PILL} shrink-0 self-start sm:self-center`}>Enseignant manquant</span>
                                ) : (
                                  <span className={`${coveragePill} ${GREEN_PILL} shrink-0 self-start sm:self-center`}>{`Assuré par ${teachers.join(", ")}`}</span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function DeanSupervisionTab({ onContactHead }) {
  const { rooms, academicLevels, sessions, edtStatus, edtLevelStatus, flaggedStudents } =
    useAppData();
  const availableCount = rooms.filter((r) => r.status === "available").length;
  // Un bloc par département de la faculté (niveaux → département), chiffres de SES séances.
  const departmentOf = (promo) =>
    academicLevels.find((lvl) => lvl.name === promo)?.department ?? "Département Informatique";
  const departmentRows = [...new Set(["Département Informatique", ...academicLevels.map((lvl) => lvl.department ?? "Département Informatique")])].map((name) => {
    const levels = academicLevels.filter((lvl) => (lvl.department ?? "Département Informatique") === name);
    return {
      name,
      sessions: sessions.filter((item) => departmentOf(item.promo) === name).length,
      alerts: flaggedStudents.filter((entry) => departmentOf(entry.promo) === name).length,
      published: levels.some((lvl) => edtLevelStatus[lvl.id] === "publie"),
    };
  });
  const maintenanceCount = rooms.length - availableCount;

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Supervision Faculté (Lecture seule)
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Supervision globale
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Indicateurs consolidés sur les départements, les salles R13, les
          années académiques et le statut de publication des emplois du temps.
        </p>
      </div>

      {/* Cartes de synthèse */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Départements
          </p>
          <p className="mt-2 text-2xl font-semibold text-night">{departmentRows.length}</p>
          <p className="mt-1 text-xs text-slate-600">
            {departmentRows.map((dept) => dept.name.replace(/^Département (d')?/, "")).join(" · ")}
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Salles R13
          </p>
          <p className="mt-2 text-2xl font-semibold text-night">
            {availableCount} / {rooms.length}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {availableCount} disponibles · {maintenanceCount} en maintenance
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Années académiques
          </p>
          <p className="mt-2 text-2xl font-semibold text-night">
            {academicLevels.length}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {academicLevels.reduce((acc, l) => acc + l.groups.length, 0)} groupes
            actifs
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Statut EDT
          </p>
          <p className="mt-2 text-lg font-semibold text-night">
            {edtStatus === "publie" ? "Publié & Verrouillé" : "Brouillon"}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {sessions.length} séances · {flaggedStudents.length} alerte(s)
          </p>
        </section>
      </div>

      {/* Détails Départements & Salles R13 */}
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-night">Départements</h2>
          <div className="mt-3 space-y-2.5">
            {departmentRows.map((dept) => (
              <div key={dept.name} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="text-sm font-semibold text-night">{dept.name}</p>
                  <p className="text-xs text-slate-500">
                    {dept.sessions} séances · {dept.alerts} alerte(s) seuil
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                    dept.published ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEF3C7] text-[#92400E]"
                  }`}
                >
                  {dept.published ? "Publié" : "Brouillon"}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-night">
            Années & Groupes supervisés
          </h2>
          <ul className="mt-3 space-y-2">
            {academicLevels.map((lvl) => (
              <li
                key={lvl.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-night">{lvl.name}</span>
                <span className="text-slate-600">
                  {lvl.groups.join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <WishSupervisionSummary />
      <FacultyCoverageSection onContactHead={onContactHead} />

      <AuditJournal />
    </>
  );
}

function DeanProfileTab({ user, onLogout }) {
  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Compte Doyen (N2)
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Profil
        </h1>
      </div>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Nom complet
            </dt>
            <dd className="mt-1 text-sm font-medium text-night">
              {user?.name ?? "Pr. Samira Boudiaf"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Matricule
            </dt>
            <dd className="mt-1 font-mono text-sm text-night">
              {user?.matricule ?? "FAC-2026-01"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Faculté
            </dt>
            <dd className="mt-1 text-sm text-night">
              {user?.faculty ?? "Faculté de Technologie / Sciences"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Droits RBAC
            </dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-sm text-night">
              <ShieldCheck className="h-4 w-4 text-accent" strokeWidth={1.8} />
              Décision exclusions W3 · Supervision lecture seule
            </dd>
          </div>
        </dl>
      </section>

      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <p className="inline-flex items-center gap-2 text-xs text-slate-600">
          <Building2 className="h-4 w-4 text-slate-500" strokeWidth={1.8} />
          Les notes restent saisies exclusivement sur PROGRES (aucune édition
          dans R2).
        </p>
        <button
          type="button"
          onClick={onLogout}
          className={secondaryButtonClasses}
        >
          <LogOut aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Déconnexion
        </button>
      </div>
    </>
  );
}

export default function DeanDashboard({ user, onLogout }) {
  const { exclusions } = useAppData();
  const [activeTab, setActiveTab] = useState("exclusions");
  const [contact, setContact] = useState(null);
  // Les rapports hebdomadaires transmis (targetTab « pilotage » / « rapports ») s'ouvrent dans Supervision.
  useNotificationNavigation(DEAN_TABS.map((tab) => tab.id), setActiveTab, {
    pilotage: "supervision",
    rapports: "supervision",
    emd: "supervision",
    edt: "supervision",
  });

  /** Module sans enseignant : écrire directement au chef du département concerné. */
  function contactHead(dep) {
    setContact({ matricule: dep.head.matricule, subject: `Modules sans enseignant — ${dep.department}`, key: Date.now() });
    setActiveTab("messages");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const pendingExclusions = exclusions.filter(
    (item) => item.status === "proposed_n2",
  ).length;

  function goDefault() {
    setActiveTab("exclusions");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Faculté (N2)"
        roleLabel="Doyen • N2"
        mobileMeta="Faculté"
        onGoHome={goDefault}
        onLogout={onLogout}
        nav={{ tabs: DEAN_TABS, activeTab: activeTab, onSelect: setActiveTab }}
      />

      <PortalLayout
        tabs={DEAN_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        strip={
          <>
              <DeanInfoStrip user={user} pendingExclusions={pendingExclusions} />
          </>
        }
      >
        {activeTab === "exclusions" && <DeanExclusionsTab />}
        {activeTab === "supervision" && (
          <>
            <DeanSupervisionTab onContactHead={contactHead} />
            <SupervisionAnalytics user={user} />
          </>
        )}
        {activeTab === "salles" && <DeanRoomsTab />}
        {activeTab === "messages" && (
          <MessagesTab key={contact?.key ?? "messages"} user={user} initialRecipient={contact?.matricule ?? null} initialSubject={contact?.subject ?? ""} />
        )}
        {activeTab === "profil" && (
          <DeanProfileTab user={user} onLogout={onLogout} />
        )}
      </PortalLayout>
    </div>
  );
}
