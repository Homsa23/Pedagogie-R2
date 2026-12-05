import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  UserRound,
  XCircle,
} from "lucide-react";
import { useAppData } from "./AppData";
import {
  PortalLayout,
  useNotificationNavigation,
  Notice,
  PortalHeader,
  inputClasses,
  labelClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { MessagesTab } from "./Messaging";
import AuditJournal from "./AuditJournal";
import { ModulesByYearSection, WishSupervisionSummary } from "./WishesPanels";
import { SupervisionAnalytics } from "./ReportsPanels";

const DEAN_TABS = [
  { id: "exclusions", label: "Exclusions", icon: ShieldAlert },
  { id: "supervision", label: "Supervision", icon: Eye },
  { id: "messages", label: "Messages", icon: Mail },
  { id: "profil", label: "Profil", icon: UserRound },
];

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

function DeanSupervisionTab() {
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
      <ModulesByYearSection readOnly />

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
  useNotificationNavigation(DEAN_TABS.map((tab) => tab.id), setActiveTab, { pilotage: "supervision", emd: "supervision", edt: "supervision" });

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
            <DeanSupervisionTab />
            <SupervisionAnalytics user={user} />
          </>
        )}
        {activeTab === "messages" && <MessagesTab user={user} />}
        {activeTab === "profil" && (
          <DeanProfileTab user={user} onLogout={onLogout} />
        )}
      </PortalLayout>
    </div>
  );
}
