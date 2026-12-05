import { useEffect, useMemo, useState } from "react";
import { GraduationCap, Lock, RefreshCw } from "lucide-react";
import { useAppData } from "./AppData";
import { PROGRES_MODULES } from "./progresGradeData";
import { Notice, inputClasses, labelClasses } from "./PortalShared";
import { api, isBackendConnected } from "./services/api";

/* -------------------------------------------------------------------------- */
/*  Notes PROGRES — STRICTEMENT EN LECTURE SEULE                              */
/*  Aucun champ de saisie, aucun bouton d'édition, aucun appel d'écriture :   */
/*  les notes sont gérées exclusivement dans PROGRES.                         */
/* -------------------------------------------------------------------------- */

const formatNote = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(2).replace(".", ",")
    : "—";

const formatPercent = (value) =>
  Number.isFinite(value) ? `${Math.round(value)} %` : "—";

function scopeLocally(grades, user, sessions) {
  switch (user?.role) {
    case "A1":
      return grades.filter((item) => item.studentMatricule === user.matricule);
    case "A2": {
      const pairs = new Set(
        sessions
          .filter((session) => session.teacher === user.name)
          .map((session) => `${session.module}::${session.group}`),
      );
      return grades.filter((item) => pairs.has(`${item.module}::${item.group}`));
    }
    case "N1":
    case "N2":
    case "N3":
      return grades;
    default:
      return [];
  }
}

/** Charge les notes du périmètre de l'utilisateur (API, sinon données locales). */
export function useProgresGrades(user) {
  const { localGrades, sessions } = useAppData();
  const [state, setState] = useState({
    grades: null,
    source: null,
    loading: true,
    error: "",
  });
  const [reloadKey, setReloadKey] = useState(0);

  const localScoped = useMemo(
    () => scopeLocally(localGrades, user, sessions),
    [localGrades, user, sessions],
  );

  useEffect(() => {
    let active = true;
    if (!isBackendConnected()) {
      setState({ grades: null, source: "local", loading: false, error: "" });
      return undefined;
    }
    setState((current) => ({ ...current, loading: true, error: "" }));
    api.progres
      .grades()
      .then((data) => {
        if (!active) return;
        setState({
          grades: Array.isArray(data?.grades) ? data.grades : [],
          source: "api",
          loading: false,
          error: "",
        });
      })
      .catch((error) => {
        if (!active) return;
        setState({
          grades: null,
          source: "local",
          loading: false,
          error:
            error?.status === 0
              ? ""
              : error?.message ?? "Lecture PROGRES impossible.",
        });
      });
    return () => {
      active = false;
    };
  }, [user?.matricule, user?.role, reloadKey]);

  return {
    grades: state.source === "api" && state.grades ? state.grades : localScoped,
    source: state.source,
    loading: state.loading,
    error: state.error,
    reload: () => setReloadKey((value) => value + 1),
  };
}

export function summarizeGrades(grades) {
  const count = grades.length;
  const admis = grades.filter((item) => item.statut === "Admis").length;
  const rattrapage = grades.filter((item) => item.session === "Rattrapage").length;
  const moyenne =
    count > 0 ? grades.reduce((sum, item) => sum + item.moyenne, 0) / count : NaN;
  return {
    count,
    students: new Set(grades.map((item) => item.studentMatricule)).size,
    admis,
    ajournes: count - admis,
    rattrapage,
    moyenne,
    passRate: count > 0 ? (admis / count) * 100 : NaN,
  };
}

/** Moyenne générale pondérée par les coefficients + crédits acquis. */
export function overallForStudent(grades) {
  const totalCoef = grades.reduce((sum, item) => sum + (item.coefficient ?? 1), 0);
  const weighted = grades.reduce(
    (sum, item) => sum + item.moyenne * (item.coefficient ?? 1),
    0,
  );
  return {
    moyenne: totalCoef > 0 ? weighted / totalCoef : NaN,
    credits: grades.reduce((sum, item) => sum + (item.credits ?? 0), 0),
    creditsMax: grades.reduce((sum, item) => sum + (item.creditsMax ?? 0), 0),
  };
}

/* -------------------------------------------------------------------------- */
/*  Éléments visuels partagés                                                 */
/* -------------------------------------------------------------------------- */

export function ProgresLockPill() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
      <Lock aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
      PROGRES — Lecture seule
    </span>
  );
}

function StatutPill({ statut }) {
  const admitted = statut === "Admis";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        admitted ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEE2E2] text-[#991B1B]"
      }`}
    >
      {statut}
    </span>
  );
}

function SessionTag({ session }) {
  if (session !== "Rattrapage") {
    return <span className="text-[11px] text-slate-500">Normale</span>;
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#92400E]">
      Rattrapage
    </span>
  );
}

function SectionHeading({ id, eyebrow, title, description }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          {eyebrow}
        </p>
        <h1
          id={id}
          className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]"
        >
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            {description}
          </p>
        )}
      </div>
      <ProgresLockPill />
    </div>
  );
}

function StatTile({ label, value, hint, tone = "neutral" }) {
  const valueColor =
    tone === "good"
      ? "text-[#166534]"
      : tone === "bad"
        ? "text-[#991B1B]"
        : "text-night";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </p>
      <p className={`mt-2 font-mono text-2xl font-semibold ${valueColor}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

function PassRateMeter({ value }) {
  const width = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  return (
    <div className="flex items-center gap-2">
      <div
        className="h-1.5 w-full min-w-[60px] overflow-hidden rounded-full bg-slate-100"
        role="img"
        aria-label={`Taux de réussite ${formatPercent(value)}`}
      >
        <div
          className={`h-full rounded-full ${width >= 50 ? "bg-accent" : "bg-[#C8102E]"}`}
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="w-10 shrink-0 text-end font-mono text-[11px] text-slate-700">
        {formatPercent(value)}
      </span>
    </div>
  );
}

function SourceFooter({ source, error, onReload, semester = "S5" }) {
  return (
    <div className="mt-4 space-y-2">
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Source :{" "}
          {source === "api"
            ? "API PROGRES (synchronisée, lecture seule)"
            : "Données PROGRES simulées (mode hors ligne)"}{" "}
          · Année 2025-2026 · Semestre {semester}
        </span>
        {source === "api" && (
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
            Actualiser
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        Les notes sont saisies et modifiées exclusivement dans PROGRES. Aucune
        modification n'est possible depuis R2.
      </p>
    </div>
  );
}

function groupBy(items, keyFn) {
  const map = new Map();
  items.forEach((item) => {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  });
  return map;
}

const MODULE_ORDER = new Map(PROGRES_MODULES.map((item, index) => [item.name, index]));
const byModuleOrder = (a, b) =>
  (MODULE_ORDER.get(a.module) ?? 99) - (MODULE_ORDER.get(b.module) ?? 99);

/* -------------------------------------------------------------------------- */
/*  Étudiant (A1)                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Profil étudiant : résumé du relevé PROGRES (même source que l'onglet
 * « Mes notes » — API, sinon copie hors ligne). Lecture seule.
 */
export function StudentProgresSummary({ user, onOpenGrades }) {
  const { grades, loading } = useProgresGrades(user);
  const rows = [...grades].sort(byModuleOrder);
  const overall = overallForStudent(rows);

  if (loading && rows.length === 0) {
    return <p className="mt-3 text-xs text-slate-500">Chargement du relevé PROGRES…</p>;
  }
  if (rows.length === 0) {
    return <p className="mt-3 text-xs text-slate-500">Aucune note publiée dans PROGRES pour le moment.</p>;
  }
  return (
    <>
      <ul className="mt-3 space-y-2 text-xs">
        {rows.map((grade) => (
          <li
            key={grade.id ?? grade.module}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
          >
            <span className="min-w-0 truncate font-medium text-night">{grade.module}</span>
            <span className="flex shrink-0 items-center gap-2">
              <StatutPill statut={grade.statut} />
              <span className="font-mono font-semibold text-night">{formatNote(grade.moyenne)} / 20</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          Moyenne générale : <span className="font-mono font-semibold text-night">{formatNote(overall.moyenne)} / 20</span>
          {` · ${overall.credits} / ${overall.creditsMax} crédits`}
        </span>
        {onOpenGrades ? (
          <button type="button" onClick={onOpenGrades} className="font-medium text-accent hover:underline">
            Voir le relevé complet →
          </button>
        ) : null}
      </p>
    </>
  );
}

export function StudentGradesView({ user }) {
  const { grades, source, loading, error, reload } = useProgresGrades(user);
  const rows = [...grades].sort(byModuleOrder);
  const overall = overallForStudent(rows);
  const admittedCount = rows.filter((item) => item.statut === "Admis").length;
  const semester = rows[0]?.semestre ?? "S5";

  return (
    <section aria-labelledby="student-grades-title">
      <SectionHeading
        id="student-grades-title"
        eyebrow="Relevé de notes · PROGRES"
        title="Mes notes"
        description="Consultez vos notes TD/TP, examens et moyennes par module, telles qu'enregistrées dans PROGRES."
      />

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <StatTile
          label="Moyenne générale"
          value={formatNote(overall.moyenne)}
          hint="Pondérée par les coefficients"
          tone={overall.moyenne >= 10 ? "good" : "bad"}
        />
        <StatTile
          label="Crédits acquis"
          value={`${overall.credits} / ${overall.creditsMax}`}
          hint={`Semestre ${semester}`}
        />
        <StatTile
          label="Modules validés"
          value={`${admittedCount} / ${rows.length}`}
          hint={
            overall.moyenne >= 10
              ? "Semestre validé"
              : "Semestre non validé à ce jour"
          }
        />
      </div>

      {loading && rows.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Chargement des notes PROGRES…
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Aucune note publiée dans PROGRES pour le moment.
        </p>
      ) : (
        <>
          {/* Mobile : cartes */}
          <ul className="mt-4 space-y-3 sm:hidden">
            {rows.map((grade) => (
              <li
                key={grade.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-night">
                      {grade.module}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {grade.moduleCode} · coef. {grade.coefficient}
                    </p>
                  </div>
                  <StatutPill statut={grade.statut} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200 pt-3 text-center">
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">
                      TD/TP
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm text-night">
                      {formatNote(grade.noteTd)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">
                      Examen
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm text-night">
                      {formatNote(grade.noteExamen)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">
                      Moyenne
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold text-night">
                      {formatNote(grade.moyenne)}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-600">
                  <SessionTag session={grade.session} />
                  <span>
                    Crédits :{" "}
                    <span className="font-mono text-night">
                      {grade.credits} / {grade.creditsMax}
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>

          {/* Tablette & bureau : tableau */}
          <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 bg-white sm:block">
            <table className="w-full min-w-[640px] text-start text-[13px]">
              <caption className="sr-only">
                Relevé de notes PROGRES en lecture seule
              </caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-[0.08em] text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Module</th>
                  <th scope="col" className="px-3 py-2.5 text-end font-semibold">TD/TP</th>
                  <th scope="col" className="px-3 py-2.5 text-end font-semibold">Examen</th>
                  <th scope="col" className="px-3 py-2.5 text-end font-semibold">Moyenne</th>
                  <th scope="col" className="px-3 py-2.5 text-end font-semibold">Crédits</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Session</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((grade) => (
                  <tr key={grade.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-night">{grade.module}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {grade.moduleCode} · coef. {grade.coefficient}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-end font-mono">{formatNote(grade.noteTd)}</td>
                    <td className="px-3 py-3 text-end font-mono">{formatNote(grade.noteExamen)}</td>
                    <td className="px-3 py-3 text-end font-mono font-semibold text-night">
                      {formatNote(grade.moyenne)}
                    </td>
                    <td className="px-3 py-3 text-end font-mono">
                      {grade.credits} / {grade.creditsMax}
                    </td>
                    <td className="px-3 py-3">
                      <SessionTag session={grade.session} />
                    </td>
                    <td className="px-4 py-3">
                      <StatutPill statut={grade.statut} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 text-[13px]">
                <tr>
                  <th scope="row" className="px-4 py-3 text-start font-semibold text-night">
                    Moyenne générale
                  </th>
                  <td colSpan={2} />
                  <td className="px-3 py-3 text-end font-mono font-semibold text-night">
                    {formatNote(overall.moyenne)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono font-semibold text-night">
                    {overall.credits} / {overall.creditsMax}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      <SourceFooter source={source} error={error} onReload={reload} semester={semester} />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Tableau des étudiants (enseignant / chef de département)                  */
/* -------------------------------------------------------------------------- */

function StudentMarksTable({ rows, showModule = false }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-start text-[12px]">
        <thead className="border-b border-slate-200 text-[10px] uppercase tracking-[0.08em] text-slate-500">
          <tr>
            <th scope="col" className="py-2 pe-3 font-semibold">Étudiant</th>
            {showModule && (
              <th scope="col" className="px-3 py-2 font-semibold">Module</th>
            )}
            <th scope="col" className="px-3 py-2 text-end font-semibold">TD/TP</th>
            <th scope="col" className="px-3 py-2 text-end font-semibold">Examen</th>
            <th scope="col" className="px-3 py-2 text-end font-semibold">Moyenne</th>
            <th scope="col" className="px-3 py-2 font-semibold">Session</th>
            <th scope="col" className="py-2 ps-3 font-semibold">Statut</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.map((grade) => (
            <tr key={grade.id}>
              <td className="py-2.5 pe-3">
                <p className="font-medium text-night">{grade.studentName}</p>
                <p className="font-mono text-[10px] text-slate-500">
                  {grade.studentMatricule} · {grade.group}
                </p>
              </td>
              {showModule && (
                <td className="px-3 py-2.5 text-slate-700">{grade.module}</td>
              )}
              <td className="px-3 py-2.5 text-end font-mono">{formatNote(grade.noteTd)}</td>
              <td className="px-3 py-2.5 text-end font-mono">{formatNote(grade.noteExamen)}</td>
              <td className="px-3 py-2.5 text-end font-mono font-semibold text-night">
                {formatNote(grade.moyenne)}
              </td>
              <td className="px-3 py-2.5">
                <SessionTag session={grade.session} />
              </td>
              <td className="py-2.5 ps-3">
                <StatutPill statut={grade.statut} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Enseignant (A2)                                                           */
/* -------------------------------------------------------------------------- */

export function TeacherGradesView({ user }) {
  const { grades, source, loading, error, reload } = useProgresGrades(user);
  const classes = [...groupBy(grades, (item) => `${item.module}::${item.group}`)]
    .map(([key, rows]) => ({
      key,
      module: rows[0].module,
      moduleCode: rows[0].moduleCode,
      group: rows[0].group,
      rows: [...rows].sort((a, b) => a.studentName.localeCompare(b.studentName)),
      stats: summarizeGrades(rows),
    }))
    .sort((a, b) => byModuleOrder(a, b) || a.group.localeCompare(b.group));
  const overall = summarizeGrades(grades);

  return (
    <section aria-labelledby="teacher-grades-title">
      <SectionHeading
        id="teacher-grades-title"
        eyebrow="Suivi pédagogique · PROGRES"
        title="Notes PROGRES"
        description="Notes de vos étudiants pour les modules et groupes que vous encadrez. Consultation uniquement : la saisie s'effectue dans PROGRES."
      />

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <StatTile
          label="Moyenne de vos classes"
          value={formatNote(overall.moyenne)}
          hint={`${classes.length} classe${classes.length > 1 ? "s" : ""} · ${overall.students} étudiant${overall.students > 1 ? "s" : ""}`}
        />
        <StatTile
          label="Taux de réussite"
          value={formatPercent(overall.passRate)}
          hint={`${overall.admis} admis · ${overall.ajournes} ajourné${overall.ajournes > 1 ? "s" : ""}`}
          tone={overall.passRate >= 50 ? "good" : "bad"}
        />
        <StatTile
          label="Rattrapages"
          value={overall.rattrapage}
          hint="Session de rattrapage PROGRES"
        />
      </div>

      {loading && grades.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Chargement des notes PROGRES…
        </p>
      ) : classes.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Aucune note PROGRES pour vos modules et groupes.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {classes.map((item, index) => (
            <details
              key={item.key}
              open={index === 0}
              className="group rounded-xl border border-slate-200 bg-white"
            >
              <summary className="flex cursor-pointer list-none flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-night">
                    {item.module} · {item.group}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {item.moduleCode} · {item.stats.count} étudiant
                    {item.stats.count > 1 ? "s" : ""}
                  </p>
                </div>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 sm:w-[300px]">
                  <span>Moyenne</span>
                  <span className="text-end font-mono font-semibold text-night">
                    {formatNote(item.stats.moyenne)}
                  </span>
                  <span>Réussite</span>
                  <PassRateMeter value={item.stats.passRate} />
                </div>
              </summary>
              <div className="border-t border-slate-200 px-4 pb-4 pt-2">
                <StudentMarksTable rows={item.rows} />
              </div>
            </details>
          ))}
        </div>
      )}

      <SourceFooter source={source} error={error} onReload={reload} />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Chef de département (N1)                                                  */
/* -------------------------------------------------------------------------- */

const STUDENT_PAGE = 25;

export function DepartmentGradesView({ user }) {
  const { grades, source, loading, error, reload } = useProgresGrades(user);
  const [moduleFilter, setModuleFilter] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [visibleCount, setVisibleCount] = useState(STUDENT_PAGE);

  const modules = [...new Set(grades.map((item) => item.module))].sort(
    (a, b) => (MODULE_ORDER.get(a) ?? 99) - (MODULE_ORDER.get(b) ?? 99),
  );
  const groups = [...new Set(grades.map((item) => item.group))].sort();

  const filtered = grades.filter(
    (item) =>
      (!moduleFilter || item.module === moduleFilter) &&
      (!groupFilter || item.group === groupFilter),
  );
  const stats = summarizeGrades(filtered);
  const breakdown = [...groupBy(filtered, (item) => `${item.module}::${item.group}`)]
    .map(([key, rows]) => ({
      key,
      module: rows[0].module,
      group: rows[0].group,
      stats: summarizeGrades(rows),
    }))
    .sort((a, b) => byModuleOrder(a, b) || a.group.localeCompare(b.group));
  const studentRows = [...filtered].sort(
    (a, b) =>
      a.group.localeCompare(b.group) ||
      a.studentName.localeCompare(b.studentName) ||
      byModuleOrder(a, b),
  );

  function changeModule(event) {
    setModuleFilter(event.target.value);
    setVisibleCount(STUDENT_PAGE);
  }

  function changeGroup(event) {
    setGroupFilter(event.target.value);
    setVisibleCount(STUDENT_PAGE);
  }

  return (
    <section aria-labelledby="dept-grades-title">
      <SectionHeading
        id="dept-grades-title"
        eyebrow="Supervision · PROGRES"
        title="Notes PROGRES"
        description="Moyennes et taux de réussite du département par module et par groupe. Consultation uniquement : aucune note ne peut être modifiée dans R2."
      />

      <div className="mt-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div>
          <label htmlFor="grades-module-filter" className={labelClasses}>
            Module
          </label>
          <select
            id="grades-module-filter"
            value={moduleFilter}
            onChange={changeModule}
            className={inputClasses}
          >
            <option value="">Tous les modules</option>
            {modules.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="grades-group-filter" className={labelClasses}>
            Groupe
          </label>
          <select
            id="grades-group-filter"
            value={groupFilter}
            onChange={changeGroup}
            className={inputClasses}
          >
            <option value="">Tous les groupes</option>
            {groups.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Moyenne"
          value={formatNote(stats.moyenne)}
          hint={`${stats.students} étudiant${stats.students > 1 ? "s" : ""}`}
        />
        <StatTile
          label="Taux de réussite"
          value={formatPercent(stats.passRate)}
          tone={stats.passRate >= 50 ? "good" : "bad"}
          hint={`${stats.admis} admis sur ${stats.count}`}
        />
        <StatTile
          label="Ajournés"
          value={stats.ajournes}
          tone={stats.ajournes > 0 ? "bad" : "neutral"}
          hint="Modules non validés"
        />
        <StatTile
          label="Rattrapages"
          value={stats.rattrapage}
          hint="Session de rattrapage"
        />
      </div>

      {loading && grades.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Chargement des notes PROGRES…
        </p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          Aucune note pour ce filtre.
        </p>
      ) : (
        <>
          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-night">
              Synthèse par module et groupe
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-start text-[12px]">
                <thead className="border-b border-slate-200 text-[10px] uppercase tracking-[0.08em] text-slate-500">
                  <tr>
                    <th scope="col" className="py-2 pe-3 font-semibold">Module</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Groupe</th>
                    <th scope="col" className="px-3 py-2 text-end font-semibold">Moyenne</th>
                    <th scope="col" className="px-3 py-2 text-end font-semibold">Admis</th>
                    <th scope="col" className="py-2 ps-3 font-semibold">Réussite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {breakdown.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2.5 pe-3 font-medium text-night">{row.module}</td>
                      <td className="px-3 py-2.5 text-slate-700">{row.group}</td>
                      <td className="px-3 py-2.5 text-end font-mono font-semibold text-night">
                        {formatNote(row.stats.moyenne)}
                      </td>
                      <td className="px-3 py-2.5 text-end font-mono">
                        {row.stats.admis}/{row.stats.count}
                      </td>
                      <td className="py-2.5 ps-3">
                        <PassRateMeter value={row.stats.passRate} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-night">
                <GraduationCap
                  aria-hidden="true"
                  className="h-4 w-4 text-accent"
                  strokeWidth={1.8}
                />
                Détail des notes
              </h2>
              <span className="text-[11px] text-slate-500">
                {Math.min(visibleCount, studentRows.length)} sur {studentRows.length}
              </span>
            </div>
            <div className="mt-2">
              <StudentMarksTable
                rows={studentRows.slice(0, visibleCount)}
                showModule={!moduleFilter}
              />
            </div>
            {visibleCount < studentRows.length && (
              <button
                type="button"
                onClick={() => setVisibleCount((value) => value + STUDENT_PAGE)}
                className="mt-3 text-[12px] font-medium text-accent hover:underline"
              >
                Afficher plus
              </button>
            )}
          </section>
        </>
      )}

      <SourceFooter source={source} error={error} onReload={reload} />
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Synthèse globale (Recteur N3)                                              */
/* -------------------------------------------------------------------------- */

export function ProgresSummaryPanel({ user }) {
  const { grades, source } = useProgresGrades(user);
  const stats = summarizeGrades(grades);
  const perModule = [...groupBy(grades, (item) => item.module)]
    .map(([module, rows]) => ({ module, stats: summarizeGrades(rows) }))
    .sort((a, b) => byModuleOrder(a, b));

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-night">Synthèse PROGRES</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {stats.students} étudiants · {stats.count} notes · S5 2025-2026
          </p>
        </div>
        <ProgresLockPill />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Moyenne</dt>
          <dd className="mt-1 font-mono text-lg font-semibold text-night">
            {formatNote(stats.moyenne)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Réussite</dt>
          <dd className="mt-1 font-mono text-lg font-semibold text-[#166534]">
            {formatPercent(stats.passRate)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-[10px] uppercase tracking-[0.1em] text-slate-500">Rattrap.</dt>
          <dd className="mt-1 font-mono text-lg font-semibold text-night">
            {stats.rattrapage}
          </dd>
        </div>
      </dl>

      <ul className="mt-4 space-y-2.5">
        {perModule.map((row) => (
          <li key={row.module} className="text-[12px]">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="truncate font-medium text-night">{row.module}</span>
              <span className="shrink-0 font-mono text-[11px] text-slate-500">
                moy. {formatNote(row.stats.moyenne)}
              </span>
            </div>
            <PassRateMeter value={row.stats.passRate} />
          </li>
        ))}
      </ul>

      <p className="mt-4 text-[11px] text-slate-500">
        {source === "api" ? "Source : API PROGRES" : "Source : données simulées hors ligne"}{" "}
        — consultation uniquement.
      </p>
    </section>
  );
}
