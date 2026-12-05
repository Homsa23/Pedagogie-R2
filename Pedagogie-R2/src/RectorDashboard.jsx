import { useState } from "react";
import {
  Building2,
  CalendarCheck,
  DoorOpen,
  Eye,
  Landmark,
  Lock,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { TEACHERS, useAppData } from "./AppData";
import { PortalLayout, PortalHeader, secondaryButtonClasses, useNotificationNavigation } from "./PortalShared";
import { SupervisionAnalytics } from "./ReportsPanels";
import { MessagesTab } from "./Messaging";
import { ProgresSummaryPanel } from "./ProgresGrades";
import { WishSupervisionSummary } from "./WishesPanels";

const RECTOR_TABS = [
  { id: "supervision", label: "Supervision", icon: Eye },
  { id: "messages", label: "Messages", icon: Mail },
  { id: "profil", label: "Profil", icon: UserRound },
];

/** Structure de l'université (référentiel institutionnel, lecture seule). */
const UNIVERSITY = [
  {
    id: "fac-sci",
    name: "Faculté des Sciences",
    dean: "Pr. Samira Boudiaf",
    connected: true,
    departments: [
      { name: "Département Informatique", head: "Pr. Karim Mansouri", live: true },
      { name: "Département Mathématiques", head: "Dr. Yacine Boudjema", edt: "publie" },
    ],
  },
  {
    id: "fac-tech",
    name: "Faculté de Technologie",
    dean: "Pr. Rachid Hamdi",
    connected: false,
    departments: [
      { name: "Département Génie civil", head: "Dr. Lamia Saidi", edt: "publie" },
      { name: "Département Électronique", head: "Dr. Farid Ouchene", edt: "brouillon" },
    ],
  },
  {
    id: "fac-lettres",
    name: "Faculté des Lettres et Langues",
    dean: "Pr. Nadia Ferhat",
    connected: false,
    departments: [
      { name: "Département de Langue anglaise", head: "Dr. Selma Rezki", edt: "publie" },
      { name: "Département de Langue française", head: "Dr. Omar Benyahia", edt: "publie" },
    ],
  },
];

const DEPARTMENT_COUNT = UNIVERSITY.reduce(
  (sum, faculty) => sum + faculty.departments.length,
  0,
);

function ReadOnlyPill() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
      <Lock aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
      Lecture seule
    </span>
  );
}

function EdtPill({ status }) {
  const published = status === "publie";
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
        published ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEF3C7] text-[#92400E]"
      }`}
    >
      {published ? "EDT publié" : "EDT brouillon"}
    </span>
  );
}

function RectorInfoStrip({ user, counters }) {
  return (
    <section aria-label="Supervision rectorat" className="border-b border-slate-200 bg-white">
      <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white"
            >
              N3
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-night sm:text-sm">
                Recteur — Supervision globale (N3)
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {user?.name ?? "Pr. Abdelkader Belkacem"} ·{" "}
                {user?.institution ?? "Rectorat de l'Université"}
              </p>
            </div>
          </div>

          <ul className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
            {counters.map((item) => (
              <li
                key={item.label}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600"
              >
                <span className="font-mono font-semibold text-night">{item.value}</span>
                {item.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function KpiTile({ icon: Icon, label, value, hint }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-night">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </section>
  );
}

function RectorSupervisionTab({ user }) {
  const { rooms, sessions, edtStatus, exclusions, absenceRecords, flaggedStudents } =
    useAppData();

  const availableRooms = rooms.filter((room) => room.status === "available");
  const maintenanceRooms = rooms.filter((room) => room.status !== "available");
  const unjustified = absenceRecords.filter(
    (item) => item.status === "non_justifiee" || item.status === "refusee",
  ).length;
  const pendingJustifs = absenceRecords.filter((item) => item.status === "en_attente").length;
  const justified = absenceRecords.filter((item) => item.status === "justifiee").length;
  const confirmedW3 = exclusions.filter((item) => item.status === "confirmed").length;
  const pendingW3 = exclusions.filter((item) => item.status === "proposed_n2").length;
  const rejectedW3 = exclusions.filter((item) => item.status === "rejected").length;
  const publishedDepartments = UNIVERSITY.flatMap((faculty) => faculty.departments).filter(
    (dept) => (dept.live ? edtStatus : dept.edt) === "publie",
  ).length;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Rectorat · Supervision N3
          </p>
          <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
            Supervision globale
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            Vue consolidée de l'université : facultés, départements, emplois du
            temps, salles R13, assiduité, exclusions W3 et résultats PROGRES.
            Aucune action de modification n'est disponible à ce niveau.
          </p>
        </div>
        <ReadOnlyPill />
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          icon={Landmark}
          label="Facultés"
          value={UNIVERSITY.length}
          hint={`${DEPARTMENT_COUNT} départements`}
        />
        <KpiTile
          icon={CalendarCheck}
          label="EDT publiés"
          value={`${publishedDepartments} / ${DEPARTMENT_COUNT}`}
          hint={`Informatique : ${edtStatus === "publie" ? "publié & verrouillé" : "brouillon"} · ${sessions.length} séances`}
        />
        <KpiTile
          icon={DoorOpen}
          label="Salles R13"
          value={`${availableRooms.length} / ${rooms.length}`}
          hint={`${maintenanceRooms.length} en maintenance`}
        />
        <KpiTile
          icon={ShieldAlert}
          label="Exclusions W3"
          value={confirmedW3}
          hint={`${pendingW3} en attente N2 · ${rejectedW3} refusée${rejectedW3 > 1 ? "s" : ""}`}
        />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="inline-flex items-center gap-2 text-base font-semibold text-night">
            <Building2 aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
            Facultés & départements
          </h2>
          <div className="mt-3 space-y-3">
            {UNIVERSITY.map((faculty) => (
              <div key={faculty.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-night">{faculty.name}</p>
                    <p className="text-[11px] text-slate-500">Doyen : {faculty.dean}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      faculty.connected
                        ? "border-brand-200 bg-brand-50 text-accent"
                        : "border-slate-200 bg-slate-50 text-slate-500"
                    }`}
                  >
                    {faculty.connected ? "Connectée à R2" : "Référentiel"}
                  </span>
                </div>
                <ul className="mt-2.5 space-y-1.5">
                  {faculty.departments.map((dept) => (
                    <li
                      key={dept.name}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-xs"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-night">
                          {dept.name}
                        </span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {dept.head}
                          {dept.live
                            ? ` · ${sessions.length} séances · ${flaggedStudents.length} alerte(s)`
                            : ""}
                        </span>
                      </span>
                      <EdtPill status={dept.live ? edtStatus : dept.edt} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-night">
              <Users aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
              Assiduité & exclusions (W3)
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "Non justifiées", value: unjustified, tone: "text-[#991B1B]" },
                { label: "En attente", value: pendingJustifs, tone: "text-[#92400E]" },
                { label: "Justifiées", value: justified, tone: "text-[#166534]" },
                { label: "Alertes seuil", value: flaggedStudents.length, tone: "text-night" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-center"
                >
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-slate-500">
                    {item.label}
                  </dt>
                  <dd className={`mt-1 font-mono text-lg font-semibold ${item.tone}`}>
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="mt-3 space-y-1.5">
              {exclusions.length > 0 ? (
                exclusions.slice(0, 4).map((exc) => (
                  <li
                    key={exc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-2.5 py-2 text-xs"
                  >
                    <span className="min-w-0 truncate text-night">
                      {exc.studentName} · {exc.module} · {exc.group}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        exc.status === "confirmed"
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : exc.status === "rejected"
                            ? "bg-[#DCFCE7] text-[#166534]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      {exc.status === "confirmed"
                        ? "Confirmée"
                        : exc.status === "rejected"
                          ? "Refusée"
                          : "En attente N2"}
                    </span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">Aucune procédure W3 en cours.</li>
              )}
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-night">
              <DoorOpen aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
              Disponibilité des salles R13
            </h2>
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {rooms.map((room) => (
                <li
                  key={room.code}
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <span className="min-w-0 truncate text-night">
                    {room.code}{" "}
                    <span className="text-[10px] text-slate-500">· {room.capacity} pl.</span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      room.status === "available"
                        ? "bg-[#DCFCE7] text-[#166534]"
                        : "bg-[#FEE2E2] text-[#991B1B]"
                    }`}
                  >
                    {room.status === "available" ? "Disponible" : "Maintenance"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <div className="mt-4">
        <ProgresSummaryPanel user={user} />
      </div>

      <WishSupervisionSummary />
    </>
  );
}

function RectorProfileTab({ user, onLogout }) {
  const fields = [
    { label: "Nom complet", value: user?.name ?? "Pr. Abdelkader Belkacem" },
    { label: "Matricule", value: user?.matricule ?? "REC-2026-01", mono: true },
    { label: "Institution", value: user?.institution ?? "Rectorat de l'Université" },
    { label: "Profil", value: `${user?.profile ?? "Recteur"} (N3)` },
  ];

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Compte Recteur (N3)
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Profil
        </h1>
      </div>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => (
            <div key={field.label}>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                {field.label}
              </dt>
              <dd
                className={`mt-1 text-sm text-night ${field.mono ? "font-mono" : "font-medium"}`}
              >
                {field.value}
              </dd>
            </div>
          ))}
          <div className="sm:col-span-2">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Droits RBAC
            </dt>
            <dd className="mt-1 inline-flex items-start gap-1.5 text-sm text-night">
              <ShieldCheck
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                strokeWidth={1.8}
              />
              Supervision globale en lecture seule · Messagerie avec le Doyen (N2).
              Aucune modification de l'EDT, des justificatifs, des notes PROGRES
              ou des décisions W3.
            </dd>
          </div>
        </dl>
      </section>

      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <p className="inline-flex items-center gap-2 text-xs text-slate-600">
          <Building2 aria-hidden="true" className="h-4 w-4 text-slate-500" strokeWidth={1.8} />
          Les notes restent saisies exclusivement sur PROGRES (aucune édition dans R2).
        </p>
        <button type="button" onClick={onLogout} className={secondaryButtonClasses}>
          <LogOut aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Déconnexion
        </button>
      </div>
    </>
  );
}

export default function RectorDashboard({ user, onLogout }) {
  const { allStudents, exclusions, flaggedStudents } = useAppData();
  const [activeTab, setActiveTab] = useState("supervision");
  useNotificationNavigation(RECTOR_TABS.map((tab) => tab.id), setActiveTab, { pilotage: "supervision" });

  const counters = [
    { label: "facultés", value: UNIVERSITY.length },
    { label: "départements", value: DEPARTMENT_COUNT },
    { label: "étudiants R2", value: allStudents.length },
    { label: "enseignants", value: TEACHERS.length },
    {
      label: "alertes",
      value:
        flaggedStudents.length +
        exclusions.filter((item) => item.status === "proposed_n2").length,
    },
  ];

  function goDefault() {
    setActiveTab("supervision");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Rectorat (N3)"
        roleLabel="Recteur • N3"
        mobileMeta="Supervision"
        onGoHome={goDefault}
        onLogout={onLogout}
        nav={{ tabs: RECTOR_TABS, activeTab: activeTab, onSelect: setActiveTab }}
      />

      <PortalLayout
        tabs={RECTOR_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        strip={
          <>
              <RectorInfoStrip user={user} counters={counters} />
          </>
        }
      >
        {activeTab === "supervision" && (
          <>
            <RectorSupervisionTab user={user} />
            <SupervisionAnalytics user={user} />
          </>
        )}
        {activeTab === "messages" && <MessagesTab user={user} />}
        {activeTab === "profil" && <RectorProfileTab user={user} onLogout={onLogout} />}
      </PortalLayout>
    </div>
  );
}
