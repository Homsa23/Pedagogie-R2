import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  CalendarCheck,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Radar,
  Send,
  ShieldCheck,
  Trash2,
  UserX,
} from "lucide-react";
import { DAYS, GROUPS, MODULES, TIME_SLOTS, dayLabel, slotRangeLabel, useAppData } from "./AppData";
import { Notice, inputClasses, labelClasses, primaryButtonClasses, secondaryButtonClasses } from "./PortalShared";
import { api, isBackendConnected } from "./services/api";
import { dayOfIso, frShortDate, localIsoDate, weekLabel } from "./analytics";

/* -------------------------------------------------------------------------- */
/*  Rapports hebdomadaires, absences enseignants, statistiques, EMD, PDF       */
/* -------------------------------------------------------------------------- */

const cardClasses = "rounded-xl border border-slate-200 bg-white p-4 sm:p-5";
const fmt = (value) => {
  const rounded = Math.round((Number(value) || 0) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
};
const hours = (value) => `${fmt(value)} h`;
const percent = (value) => `${fmt(value)} %`;
const ABSENCE_STATUS = {
  presumee: { label: "Présumée", className: "bg-[#FEF3C7] text-[#92400E]" },
  confirmee: { label: "Confirmée", className: "bg-[#FEE2E2] text-[#991B1B]" },
  levee: { label: "Levée", className: "bg-[#DCFCE7] text-[#166534]" },
};
const TEACHER_NAMES = [
  "Dr. Amine Benali",
  "Mme Salima Cherif",
  "Pr. Nadia Mansouri",
  "Mme Lila Zerrouki",
  "Pr. Yacine Boudjema",
  "M. Sofiane Amrani",
  "M. Mehdi Khelifi",
  "Mme Sarah Ouali",
  "Dr. Nadia Khelifi",
  "Pr. Rachid Meziane",
];

function Pill({ className, children }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${className}`}>
      {children}
    </span>
  );
}

function SectionTitle({ id, icon: Icon, children, aside }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="inline-flex items-center gap-2 text-base font-semibold text-night">
        <Icon aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
        {children}
      </h2>
      {aside}
    </div>
  );
}

function Kpi({ label, value, hint }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
      <p className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-night">{value}</p>
      {hint ? <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p> : null}
    </div>
  );
}

function DataTable({ columns, rows, empty = "Aucune donnée.", caption }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[520px] border-collapse text-[11px]">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="bg-[#EAF4EE] text-[#006633]">
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className={`whitespace-nowrap px-2.5 py-2 font-semibold ${column.align === "right" ? "text-end" : "text-start"}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-2.5 py-3 text-center text-slate-500">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={index} className={`border-t border-slate-200 ${row.total ? "bg-slate-50 font-semibold" : ""}`}>
                {(row.cells ?? row).map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={`px-2.5 py-2 text-night ${columns[cellIndex]?.wrap ? "min-w-[180px]" : "whitespace-nowrap"} ${columns[cellIndex]?.align === "right" ? "text-end tabular-nums" : "text-start"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Barre plate CM / TD / TP (aucune ombre, couleurs de la charte). */
function ShareBar({ cm, td, tp }) {
  return (
    <div className="flex h-2 w-full min-w-[80px] overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      <span className="h-2 bg-[#006633]" style={{ width: `${cm}%` }} />
      <span className="h-2 bg-[#4ADE80]" style={{ width: `${td}%` }} />
      <span className="h-2 bg-[#C8102E]" style={{ width: `${tp}%` }} />
    </div>
  );
}

function ShareLegend() {
  return (
    <p className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500">
      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#006633]" />Cours (CM)</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#4ADE80]" />TD</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#C8102E]" />TP</span>
    </p>
  );
}

/* ------------------------- Repli hors ligne (impression) ------------------------- */

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

/** Ouvre une version imprimable (Enregistrer en PDF) quand l'API est injoignable. */
export function printTables(title, sections) {
  const win = window.open("", "_blank", "noopener=no,width=1024,height=720");
  if (!win) return false;
  const body = sections
    .map(
      (section) => `<h2>${escapeHtml(section.title)}</h2><table><thead><tr>${section.columns
        .map((column) => `<th>${escapeHtml(column)}</th>`)
        .join("")}</tr></thead><tbody>${section.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
        .join("") || `<tr><td colspan="${section.columns.length}">Aucune donnée.</td></tr>`}</tbody></table>`,
    )
    .join("");
  win.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;color:#0F172A;margin:32px}header{border-bottom:2px solid #006633;padding-bottom:8px;margin-bottom:16px}
header p{margin:2px 0;color:#64748B;font-size:12px}h1{color:#006633;font-size:20px;margin:8px 0}h2{font-size:14px;margin-top:20px}
table{width:100%;border-collapse:collapse;font-size:11px}th{background:#EAF4EE;color:#006633;text-align:left}th,td{border-bottom:1px solid #E2E8F0;padding:5px}</style></head>
<body><header><p><strong>Université Badji Mokhtar — Annaba</strong></p><p>Faculté des Sciences · Département Informatique · PUI R2 Pédagogie</p>
<h1>${escapeHtml(title)}</h1><p>Version hors ligne — ${escapeHtml(new Date().toLocaleString("fr-FR"))}</p></header>${body}
<script>window.onload=()=>window.print()</script></body></html>`);
  win.document.close();
  return true;
}

/** Télécharge le PDF serveur ; sinon (API indisponible) ouvre la version imprimable. */
async function downloadWithFallback(remote, fallback, setFeedback) {
  if (isBackendConnected()) {
    try {
      await remote();
      setFeedback?.({ tone: "success", text: "PDF téléchargé." });
      return;
    } catch (error) {
      if (error?.status && error.status !== 0) {
        setFeedback?.({ tone: "error", text: error.message });
        return;
      }
    }
  }
  const opened = fallback();
  setFeedback?.(
    opened
      ? { tone: "success", text: "API indisponible : version imprimable ouverte (Enregistrer en PDF)." }
      : { tone: "error", text: "Autorisez les fenêtres pop-up pour imprimer la version hors ligne." },
  );
}

/* -------------------------------------------------------------------------- */
/*  Rapport hebdomadaire (N1 ; N2 / N3 en lecture)                             */
/* -------------------------------------------------------------------------- */

function weeklyPrintSections(report) {
  return [
    {
      title: report.label,
      columns: ["Enseignant", "Modules · groupes", "CM", "TD", "TP", "Heures", "Pondérées", "Absences", "Statut"],
      rows: report.teachers.map((row) => [
        row.teacherName,
        row.modules.map((entry) => `${entry.module} (${entry.groups.join(", ")})`).join(" ; "),
        row.taught.CM,
        row.taught.TD,
        row.taught.TP,
        hours(row.taught.rawHours),
        hours(row.taught.weightedHours),
        `${row.absences.count} · ${hours(row.absences.hours)}`,
        row.status === "complet" ? "Complet" : "Absences signalées",
      ]),
    },
  ];
}

function TeacherReportRow({ row, receipt = null }) {
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-night">{row.teacherName}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {receipt === "received" && (
            <Pill className="bg-[#DCFCE7] text-[#166534]">{`Reçu le ${row.submission?.submittedAt ?? ""}`}</Pill>
          )}
          {receipt === "pending" && <Pill className="bg-[#FEF3C7] text-[#92400E]">En attente de l'enseignant</Pill>}
          <Pill className={row.status === "complet" ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEF3C7] text-[#92400E]"}>
            {row.status === "complet" ? "Complet" : "Absences signalées"}
          </Pill>
        </div>
      </div>
      {row.submission?.note ? (
        <p className="mt-1.5 text-[11px] italic text-slate-600">{`« ${row.submission.note} »`}</p>
      ) : null}
      <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px] sm:grid-cols-6">
        {[
          ["CM", row.taught.CM],
          ["TD", row.taught.TD],
          ["TP", row.taught.TP],
          ["Heures", hours(row.taught.rawHours)],
          ["Pondérées", hours(row.taught.weightedHours)],
          ["Absences", `${row.absences.count} · ${hours(row.absences.hours)}`],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
            <dt className="text-[9px] font-semibold uppercase tracking-[0.08em] text-slate-500">{label}</dt>
            <dd className="font-semibold text-night">{value}</dd>
          </div>
        ))}
      </dl>
      <details className="mt-2 text-[11px] text-slate-600">
        <summary className="cursor-pointer font-medium text-brand">Détail : modules, absences et rattrapages</summary>
        <ul className="mt-2 space-y-1">
          {row.modules.map((entry) => (
            <li key={entry.module}>
              <span className="font-medium text-night">{entry.module}</span>
              {` · ${entry.groups.join(", ")} · ${entry.CM} CM · ${entry.TD} TD · ${entry.TP} TP`}
            </li>
          ))}
        </ul>
        {row.absences.items.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {row.absences.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-1.5">
                <Pill className={ABSENCE_STATUS[item.status]?.className ?? "bg-slate-100 text-slate-600"}>
                  {ABSENCE_STATUS[item.status]?.label ?? item.status}
                </Pill>
                <span>{`${dayLabel(item.day)} ${frShortDate(item.date)} · ${slotRangeLabel(item.slot)} · ${item.module} (${item.group})`}</span>
                <span className="text-slate-500">{item.source === "auto" ? "Détection +15 min" : "Déclarée"}</span>
                {item.makeUpStatus === "a_rattraper" && item.status !== "levee" ? (
                  <Pill className="bg-[#FEE2E2] text-[#991B1B]">À rattraper</Pill>
                ) : null}
                {item.makeUpStatus === "rattrapee" ? <Pill className="bg-[#DCFCE7] text-[#166534]">Rattrapée</Pill> : null}
              </li>
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

function WeeklyKpis({ totals, weights }) {
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Séances assurées" value={totals.sessions} hint={`${totals.CM} CM · ${totals.TD} TD · ${totals.TP} TP`} />
        <Kpi label="Heures brutes" value={hours(totals.rawHours)} hint={`${hours(totals.weightedHours)} pondérées`} />
        <Kpi label="Absences enseignants" value={totals.absences} hint={hours(totals.absenceHours)} />
        <Kpi label="Séances à rattraper" value={totals.toMakeUp} />
      </div>
      <p className="mt-2 text-[10px] text-slate-500">
        {`Heures pondérées = (CM + TD × ${fmt(weights?.pondTD ?? 0.75)} + TP × ${fmt(weights?.pondTP ?? 0.5)}) × 1,5 h`}
      </p>
    </>
  );
}

/**
 * Rapports hebdomadaires — circuit enseignant (A2) → chef de département (N1) → doyen (N2).
 *  - N1 : consulte les rapports reçus de ses enseignants et les transmet au doyen ;
 *  - N2 / N3 : consultent les rapports transmis par chaque chef de département.
 */
/** Semaine ciblée par une notification cliquée juste avant le montage de la vue. */
function recentWeeklyTarget() {
  const nav = typeof window !== "undefined" ? window.__puiLastNavigation : null;
  return nav && nav.tab === "pilotage" && Date.now() - nav.at < 4000 && /^\d{4}-\d{2}-\d{2}$/.test(nav.id ?? "") ? nav.id : null;
}

export function WeeklyReportsView({ user, initialWeek = null }) {
  const { loadWeeklyReport, forwardWeeklyReportToDean } = useAppData();
  const role = user?.role;
  const isHead = role === "N1";
  const [week, setWeek] = useState(() => initialWeek ?? recentWeeklyTarget());
  const sectionRef = useRef(null);
  const [scrollPending, setScrollPending] = useState(() => Boolean(recentWeeklyTarget()));
  const [report, setReport] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const load = useCallback(
    async (target) => {
      const result = await loadWeeklyReport(target, user);
      if (result.ok) setReport(result.data);
      else setFeedback({ tone: "error", text: result.error });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.matricule],
  );

  useEffect(() => {
    load(week);
  }, [week, load]);

  useEffect(() => {
    const onNavigate = (event) => {
      const id = event.detail?.id;
      if (event.detail?.tab === "pilotage" && /^\d{4}-\d{2}-\d{2}$/.test(id ?? "")) {
        setWeek(id);
        setScrollPending(true);
      }
    };
    window.addEventListener("pui:navigate", onNavigate);
    return () => window.removeEventListener("pui:navigate", onNavigate);
  }, []);

  // Lien profond depuis une notification : la vue défile jusqu'au rapport une fois chargé.
  useEffect(() => {
    if (!scrollPending || !report) return undefined;
    // L'onglet peut encore être masqué (changement d'onglet en cours) : on attend qu'il soit affiché.
    let tries = 0;
    let timer;
    const attempt = () => {
      const el = sectionRef.current;
      if (el && el.offsetParent !== null) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        setScrollPending(false);
      } else if (tries++ < 20) {
        timer = setTimeout(attempt, 100);
      } else {
        setScrollPending(false);
      }
    };
    timer = setTimeout(attempt, 50);
    return () => clearTimeout(timer);
  }, [scrollPending, report]);

  async function handleForward() {
    setBusy(true);
    const result = await forwardWeeklyReportToDean({ week: report?.week, note }, user);
    setBusy(false);
    if (result.ok) {
      setNote("");
      setFeedback({ tone: "success", text: "Rapport transmis au Doyen (N2) — notification envoyée." });
    } else {
      setFeedback({ tone: "error", text: result.error });
    }
    load(report?.week);
  }

  const received = report?.received ?? 0;
  const headerPill = !report ? null : isHead ? (
    report.forwardedToDean ? (
      <Pill className="bg-[#DCFCE7] text-[#166534]">{`Transmis au Doyen le ${report.forwardedAt}`}</Pill>
    ) : (
      <Pill className="bg-slate-100 text-slate-600">{`${received} reçu(s) · ${report.pending ?? 0} en attente`}</Pill>
    )
  ) : (
    <Pill className="bg-slate-100 text-slate-600">Lecture seule</Pill>
  );

  return (
    <section ref={sectionRef} aria-labelledby="weekly-title" className={`scroll-mt-4 ${cardClasses}`}>
      <SectionTitle id="weekly-title" icon={ClipboardList} aside={headerPill}>
        Rapports hebdomadaires
      </SectionTitle>
      <p className="mt-1.5 text-xs text-slate-500">
        {isHead
          ? "Chaque enseignant envoie son rapport de la semaine (séances CM, TD, TP, heures, absences et séances à rattraper). Consultez les rapports reçus puis transmettez-les au Doyen."
          : "Rapports hebdomadaires transmis par les chefs de département (activité et absences des enseignants), en lecture seule."}
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <label htmlFor="weekly-week" className={labelClasses}>
            Semaine
          </label>
          <select
            id="weekly-week"
            value={report?.week ?? ""}
            onChange={(event) => setWeek(event.target.value)}
            className={inputClasses}
          >
            {(report?.weeks ?? []).map((item) => (
              <option key={item.week} value={item.week}>
                {`${item.label}${item.forwarded ? " ✓" : isHead && item.received > 0 ? ` (${item.received})` : ""}`}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          disabled={!report}
          onClick={() =>
            downloadWithFallback(
              () => api.exports.weeklyReportPdf(report.week),
              () => printTables("Rapport hebdomadaire d'activité des enseignants", weeklyPrintSections(report)),
              setFeedback,
            )
          }
          className={secondaryButtonClasses}
        >
          <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Télécharger le PDF
        </button>
      </div>

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      {report && isHead && (
        <>
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[13px] font-semibold text-night">Envoyer au Doyen (N2)</p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {received > 0
                ? `${received} rapport(s) d'enseignant reçu(s) seront transmis au Doyen.`
                : "Aucun rapport d'enseignant reçu pour cette semaine : la transmission au Doyen sera possible dès le premier envoi."}
            </p>
            {report.forwardedToDean && (
              <p className="mt-1 text-[11px] font-medium text-[#166534]">
                {`Transmis au Doyen le ${report.forwardedAt} par ${report.forwardedBy}`}
              </p>
            )}
            <label htmlFor="weekly-forward-note" className={`${labelClasses} mt-2 block`}>
              Commentaire pour le Doyen (facultatif)
            </label>
            <textarea
              id="weekly-forward-note"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={inputClasses}
            />
            <button type="button" disabled={busy || received === 0} onClick={handleForward} className={`${primaryButtonClasses} mt-2`}>
              <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              {report.forwardedToDean ? "Renvoyer au Doyen (N2)" : "Envoyer au Doyen (N2)"}
            </button>
          </div>
          <WeeklyKpis totals={report.totals} weights={report.weights} />
          <ul className="mt-3 space-y-2">
            {report.teachers.map((row) => (
              <TeacherReportRow key={row.teacherMatricule ?? row.teacherName} row={row} receipt={row.submission ? "received" : "pending"} />
            ))}
          </ul>
          {report.teachers.length === 0 && <p className="mt-3 text-xs text-slate-500">Aucune activité cette semaine.</p>}
        </>
      )}

      {report && !isHead && (
        <div className="mt-4 space-y-4">
          {(report.departmentReports ?? []).map((dep) => (
            <article key={dep.department} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-night">{dep.department}</h3>
                  {dep.head ? <p className="mt-0.5 text-[11px] text-slate-500">{`Chef de département : ${dep.head}`}</p> : null}
                </div>
                {dep.forwarded ? (
                  <Pill className="bg-[#DCFCE7] text-[#166534]">{`Transmis par ${dep.forwardedBy} le ${dep.forwardedAt}`}</Pill>
                ) : (
                  <Pill className="bg-[#FEF3C7] text-[#92400E]">En attente d'envoi par le chef de département</Pill>
                )}
              </div>
              {dep.note ? (
                <p className="mt-1.5 text-[11px] text-slate-600">
                  <span className="font-semibold">Note du chef de département :</span> <span className="italic">{`« ${dep.note} »`}</span>
                </p>
              ) : null}
              {dep.forwarded && (
                <button
                  type="button"
                  onClick={() =>
                    downloadWithFallback(
                      () => api.exports.weeklyReportPdf(report.week, dep.department),
                      () =>
                        printTables(
                          `Rapport hebdomadaire — ${dep.department}`,
                          weeklyPrintSections({ ...report, teachers: dep.teachers, totals: dep.totals }),
                        ),
                      setFeedback,
                    )
                  }
                  className={`${secondaryButtonClasses} mt-2`}
                >
                  <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                  PDF du département
                </button>
              )}
              {dep.forwarded && (
                <>
                  <WeeklyKpis totals={dep.totals} weights={report.weights} />
                  <ul className="mt-3 space-y-2">
                    {dep.teachers.map((row) => (
                      <TeacherReportRow key={row.teacherMatricule ?? row.teacherName} row={row} />
                    ))}
                  </ul>
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* A2 : synthèse hebdomadaire personnelle et envoi au chef de département. */
export function TeacherWeeklySummaryCard({ user }) {
  const { loadWeeklyReport, submitTeacherWeeklyReport, localTeacherLoad } = useAppData();
  const [report, setReport] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const load = useCallback(async () => {
    const result = await loadWeeklyReport(null, user);
    if (result.ok) setReport(result.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.matricule]);

  useEffect(() => {
    load();
  }, [load]);

  const row = report?.teachers?.find((item) => item.teacherName === user?.name || item.teacherMatricule === user?.matricule);

  async function handleSubmit() {
    setBusy(true);
    const result = await submitTeacherWeeklyReport({ week: report?.week, note }, user);
    setBusy(false);
    if (result.ok) {
      setNote("");
      setFeedback({ tone: "success", text: "Rapport envoyé au chef de département — notification envoyée." });
    } else {
      setFeedback({ tone: "error", text: result.error });
    }
    load();
  }

  return (
    <section aria-labelledby="teacher-weekly-title" className={`mt-6 ${cardClasses}`}>
      <SectionTitle
        id="teacher-weekly-title"
        icon={CalendarCheck}
        aside={
          report?.submitted ? (
            <Pill className="bg-[#DCFCE7] text-[#166534]">{`Envoyé le ${report.submittedAt}`}</Pill>
          ) : (
            <Pill className="bg-slate-100 text-slate-600">Non envoyé</Pill>
          )
        }
      >
        Ma semaine d'enseignement
      </SectionTitle>
      <p className="mt-1 text-xs text-slate-500">{report?.label ?? weekLabel(localIsoDate())}</p>
      {row ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi label="Séances assurées" value={row.taught.sessions} hint={`${row.taught.CM} CM · ${row.taught.TD} TD · ${row.taught.TP} TP`} />
            <Kpi label="Heures" value={hours(row.taught.rawHours)} hint={`${hours(row.taught.weightedHours)} pondérées`} />
            <Kpi label="Absences" value={row.absences.count} hint={hours(row.absences.hours)} />
            <Kpi label="Séances à rattraper" value={row.toMakeUp.length} />
          </div>
          {row.toMakeUp.length > 0 && (
            <ul className="mt-3 space-y-1 text-[11px] text-slate-600">
              {row.toMakeUp.map((item) => (
                <li key={item.id}>{`À rattraper : ${item.module} (${item.group}) — ${dayLabel(item.day)} ${frShortDate(item.date)}`}</li>
              ))}
            </ul>
          )}
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            {(report?.departments?.length ?? 0) > 1 && (
              <p className="mb-1 text-[11px] text-slate-600">{`Envoi à chaque chef de département : ${report.departments.join(", ")}`}</p>
            )}
            <label htmlFor="teacher-weekly-note" className={labelClasses}>
              Commentaire pour le chef de département (facultatif)
            </label>
            <textarea
              id="teacher-weekly-note"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={inputClasses}
            />
            <button type="button" disabled={busy} onClick={handleSubmit} className={`${primaryButtonClasses} mt-2`}>
              <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              {report?.submitted ? "Renvoyer mon rapport" : "Envoyer mon rapport au chef de département"}
            </button>
          </div>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Aucune séance cette semaine.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            downloadWithFallback(
              () => api.exports.teacherLoadPdf(`?teacher=${encodeURIComponent(user?.name ?? "")}`),
              () => printTables("Volume horaire enseignant", loadPrintSections(localTeacherLoad(user?.name))),
              setFeedback,
            )
          }
          className={secondaryButtonClasses}
        >
          <FileText aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Mon volume horaire (PDF)
        </button>
      </div>
      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}
    </section>
  );
}

function loadPrintSections(rows) {
  return [
    {
      title: "Volume horaire (semestre)",
      columns: ["Enseignant", "CM / sem.", "TD / sem.", "TP / sem.", "Heures brutes", "Heures pondérées", "Absences", "Heures nettes"],
      rows: rows.map((row) => [
        row.teacherName,
        row.weekly.CM,
        row.weekly.TD,
        row.weekly.TP,
        hours(row.semester.rawHours),
        hours(row.semester.weightedHours),
        hours(row.absenceHours),
        hours(row.netHours),
      ]),
    },
  ];
}

/* -------------------------------------------------------------------------- */
/*  Absences enseignants (A2 : déclaration / régularisation ; N1 : décision)   */
/* -------------------------------------------------------------------------- */

function nextDateFor(dayId) {
  const index = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"].indexOf(dayId);
  const date = new Date();
  const delta = (index - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + delta);
  return localIsoDate(date);
}

export function TeacherAbsencesPanel({ user, mode = "teacher" }) {
  const {
    sessions,
    teacherAbsences,
    refreshTeacherAbsences,
    declareTeacherAbsence,
    regularizeTeacherAbsence,
    decideTeacherAbsence,
    detectTeacherAbsences,
  } = useAppData();
  const mySessions = sessions.filter((item) => item.teacher === user?.name && DAYS.some((day) => day.id === item.day));
  const [sessionId, setSessionId] = useState(mySessions[0]?.id ?? "");
  const selected = mySessions.find((item) => item.id === sessionId);
  const [date, setDate] = useState(selected ? nextDateFor(selected.day) : "");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState({});
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    refreshTeacherAbsences();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const items = (mode === "teacher"
    ? teacherAbsences.filter((item) => item.teacherMatricule === user?.matricule || item.teacherName === user?.name)
    : teacherAbsences
  ).slice().sort((a, b) => `${b.date}${b.slot}`.localeCompare(`${a.date}${a.slot}`));

  async function handleDeclare(event) {
    event.preventDefault();
    if (selected && dayOfIso(date) !== selected.day) {
      setFeedback({ tone: "error", text: `La date doit correspondre à un ${dayLabel(selected.day)} (jour de la séance).` });
      return;
    }
    const result = await declareTeacherAbsence(user, { sessionId, date, reason });
    setFeedback(result.ok ? { tone: "success", text: "Absence déclarée — chef de département et étudiants du groupe notifiés." } : { tone: "error", text: result.error });
    if (result.ok) setReason("");
  }

  async function act(promise, success) {
    const result = await promise;
    setFeedback(result.ok ? { tone: "success", text: success(result) } : { tone: "error", text: result.error });
  }

  return (
    <section aria-labelledby={`tabs-${mode}-title`} className={`mt-6 ${cardClasses}`}>
      <SectionTitle
        id={`tabs-${mode}-title`}
        icon={UserX}
        aside={
          mode === "n1" ? (
            <button
              type="button"
              onClick={() => act(detectTeacherAbsences(), (result) => `${result.data?.created ?? 0} absence(s) présumée(s) détectée(s).`)}
              className={secondaryButtonClasses}
            >
              <Radar aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Détecter les appels non ouverts (+15 min)
            </button>
          ) : null
        }
      >
        {mode === "teacher" ? "Mes absences (déclaration & régularisation)" : "Absences enseignants"}
      </SectionTitle>

      {mode === "teacher" && (
        <form onSubmit={handleDeclare} className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="tabs-session" className={labelClasses}>Séance</label>
            <select
              id="tabs-session"
              value={sessionId}
              onChange={(event) => {
                setSessionId(event.target.value);
                const next = mySessions.find((item) => item.id === event.target.value);
                if (next) setDate(nextDateFor(next.day));
              }}
              className={inputClasses}
            >
              {mySessions.map((item) => (
                <option key={item.id} value={item.id}>
                  {`${dayLabel(item.day)} ${item.slot} — ${item.module} (${item.type} · ${item.group})`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tabs-date" className={labelClasses}>Date</label>
            <input id="tabs-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className={inputClasses} />
          </div>
          <div>
            <label htmlFor="tabs-reason" className={labelClasses}>Motif</label>
            <input
              id="tabs-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex. : Mission scientifique."
              className={inputClasses}
            />
          </div>
          <div className="sm:col-span-3">
            <button type="submit" disabled={!sessionId || reason.trim().length < 4} className={primaryButtonClasses}>
              <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Déclarer l'absence au chef de département
            </button>
          </div>
        </form>
      )}

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <ul className="mt-4 space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-night">
                {mode === "n1" ? `${item.teacherName} · ` : ""}
                {item.module}
              </p>
              <Pill className={ABSENCE_STATUS[item.status]?.className ?? "bg-slate-100 text-slate-600"}>
                {ABSENCE_STATUS[item.status]?.label ?? item.status}
              </Pill>
            </div>
            <p className="mt-1 text-slate-600">
              {`${dayLabel(item.day)} ${frShortDate(item.date)} · ${slotRangeLabel(item.slot)} · ${item.type} · ${item.group}`}
            </p>
            <p className="mt-0.5 text-slate-500">
              {item.source === "auto" ? "Détection +15 min" : "Déclarée"}
              {item.reason ? ` — ${item.reason}` : ""}
            </p>
            {item.regularization?.note ? <p className="mt-1 text-[#075985]">{`Régularisation : ${item.regularization.note}`}</p> : null}
            {item.makeUpStatus === "a_rattraper" && item.status !== "levee" ? (
              <p className="mt-1 font-semibold text-[#991B1B]">Séance à rattraper</p>
            ) : null}

            {mode === "teacher" && item.status !== "levee" && !item.regularization && (
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  aria-label={`Régularisation — ${item.module}`}
                  value={notes[item.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                  placeholder="Ex. : Appel fait sur papier (panne réseau)."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={(notes[item.id] ?? "").trim().length < 4}
                  onClick={() => act(regularizeTeacherAbsence(item.id, notes[item.id]), () => "Régularisation transmise au chef de département.")}
                  className={secondaryButtonClasses}
                >
                  Régulariser
                </button>
              </div>
            )}
            {mode === "n1" && item.status !== "levee" && (
              <div className="mt-2 flex flex-wrap gap-2">
                {item.status === "presumee" && (
                  <button type="button" onClick={() => act(decideTeacherAbsence(item.id, "confirm"), () => "Absence confirmée.")} className={secondaryButtonClasses}>
                    Confirmer
                  </button>
                )}
                <button type="button" onClick={() => act(decideTeacherAbsence(item.id, "lift"), () => "Absence levée.")} className={secondaryButtonClasses}>
                  <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Lever l'absence
                </button>
              </div>
            )}
          </li>
        ))}
        {items.length === 0 && <li className="text-xs text-slate-500">Aucune absence enregistrée.</li>}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Statistiques (N1 département ; N2 / N3 faculté + comparaison)              */
/* -------------------------------------------------------------------------- */

export function StatsOverview({ user }) {
  const { loadStats } = useAppData();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    let active = true;
    loadStats(user).then((result) => {
      if (!active) return;
      if (result.ok) setStats(result.data);
      else setError(result.error);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.matricule]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!stats) return <p className="text-xs text-slate-500">Chargement des statistiques…</p>;

  const { absence, hours: dist, rooms } = stats;
  const printSections = () => [
    {
      title: "Moyenne d'absentéisme",
      columns: ["Module", "Promo · Groupe", "Étudiants", "Séances", "Abs. non justifiées", "Moy. / étudiant", "Taux", "Au-delà du seuil"],
      rows: absence.byModuleGroup.map((row) => [row.module, `${row.promo} · ${row.group}`, row.students, row.totalSessions, row.unjustified, fmt(row.avgPerStudent), percent(row.rate), row.aboveThreshold]),
    },
    {
      title: "Répartition des heures",
      columns: ["Enseignant", "CM", "TD", "TP", "Heures brutes", "Heures pondérées"],
      rows: dist.byTeacher.map((row) => [row.label, hours(row.CM.hours), hours(row.TD.hours), hours(row.TP.hours), hours(row.rawHours), hours(row.weightedHours)]),
    },
    {
      title: "Taux de réservation des salles",
      columns: ["Salle", "Type", "Statut", "Créneaux", "Heures", "Taux"],
      rows: rooms.rooms.map((room) => [room.code, room.type, room.status === "maintenance" ? "Maintenance R13" : "Disponible", `${room.reservedSlots} / ${room.totalSlots}`, `${hours(room.reservedHours)} / ${hours(room.availableHours)}`, percent(room.rate)]),
    },
  ];

  function exportCsv() {
    if (isBackendConnected()) {
      api.exports.statsCsv().then(
        () => setFeedback({ tone: "success", text: "Fichier CSV téléchargé." }),
        (err) => setFeedback({ tone: "error", text: err.message }),
      );
      return;
    }
    const lines = printSections().flatMap((section) => [section.title, section.columns.join(";"), ...section.rows.map((row) => row.join(";")), ""]);
    const blob = new Blob([`﻿${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pui-r2-statistiques.csv";
    link.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: "success", text: "Fichier CSV téléchargé." });
  }

  return (
    <section aria-labelledby="stats-title" className={cardClasses}>
      <SectionTitle
        id="stats-title"
        icon={BarChart3}
        aside={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadWithFallback(() => api.exports.statsPdf(), () => printTables("Statistiques pédagogiques", printSections()), setFeedback)}
              className={secondaryButtonClasses}
            >
              <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              PDF
            </button>
            <button type="button" onClick={exportCsv} className={secondaryButtonClasses}>
              <FileSpreadsheet aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              CSV
            </button>
          </div>
        }
      >
        Statistiques
      </SectionTitle>
      <p className="mt-1.5 text-xs text-slate-500">
        {`${stats.scope.label} · période de ${stats.weeks} semaine(s)${stats.offline ? " · calcul hors ligne" : ""}`}
      </p>
      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Moyenne d'absentéisme" value={percent(absence.global.rate)} hint={`${absence.global.unjustified} absences non justifiées`} />
        <Kpi label="Absences enseignants" value={percent(absence.teachers.rate)} hint={`${hours(absence.teachers.missedHours)} manquées`} />
        <Kpi label="Heures hebdomadaires" value={hours(dist.totals.rawHours)} hint={`${hours(dist.totals.weightedHours)} pondérées`} />
        <Kpi label="Taux de réservation des salles" value={percent(rooms.global.rate)} hint={`${rooms.global.reservedSlots} / ${rooms.global.availableSlots} créneaux`} />
      </div>

      <h3 className="mt-6 text-[13px] font-semibold text-night">Moyenne d'absentéisme</h3>
      <p className="mt-1 text-[11px] text-slate-500">
        {`Seuil d'alerte : ${absence.threshold} absences · ${absence.global.studentsAboveThreshold} étudiant(s) au-delà du seuil`}
      </p>
      <DataTable
        caption="Absentéisme par module et groupe"
        columns={[
          { label: "Module" },
          { label: "Promo · Groupe" },
          { label: "Étudiants", align: "right" },
          { label: "Séances", align: "right" },
          { label: "Abs. non justifiées", align: "right" },
          { label: "Moy. / étudiant", align: "right" },
          { label: "Taux", align: "right" },
          { label: "Au-delà du seuil", align: "right" },
        ]}
        rows={absence.byModuleGroup.map((row) => [
          row.module,
          `${row.promo} · ${row.group}`,
          row.students,
          row.totalSessions,
          row.unjustified,
          fmt(row.avgPerStudent),
          percent(row.rate),
          row.aboveThreshold,
        ])}
      />

      <h3 className="mt-6 text-[13px] font-semibold text-night">Répartition des heures</h3>
      <ShareLegend />
      <DataTable
        caption="Heures par enseignant"
        columns={[
          { label: "Enseignant" },
          { label: "Cours (CM)", align: "right" },
          { label: "TD", align: "right" },
          { label: "TP", align: "right" },
          { label: "Répartition" },
          { label: "Heures brutes", align: "right" },
          { label: "Heures pondérées", align: "right" },
        ]}
        rows={[
          ...dist.byTeacher.map((row) => [
            row.label,
            `${hours(row.CM.hours)} · ${percent(row.CM.pct)}`,
            `${hours(row.TD.hours)} · ${percent(row.TD.pct)}`,
            `${hours(row.TP.hours)} · ${percent(row.TP.pct)}`,
            <ShareBar key="bar" cm={row.CM.pct} td={row.TD.pct} tp={row.TP.pct} />,
            hours(row.rawHours),
            hours(row.weightedHours),
          ]),
          {
            total: true,
            cells: [
              "Total",
              `${hours(dist.totals.CM.hours)} · ${percent(dist.totals.CM.pct)}`,
              `${hours(dist.totals.TD.hours)} · ${percent(dist.totals.TD.pct)}`,
              `${hours(dist.totals.TP.hours)} · ${percent(dist.totals.TP.pct)}`,
              <ShareBar key="bar" cm={dist.totals.CM.pct} td={dist.totals.TD.pct} tp={dist.totals.TP.pct} />,
              hours(dist.totals.rawHours),
              hours(dist.totals.weightedHours),
            ],
          },
        ]}
      />
      <DataTable
        caption="Heures par module et année"
        columns={[
          { label: "Module" },
          { label: "Année" },
          { label: "Cours (CM)", align: "right" },
          { label: "TD", align: "right" },
          { label: "TP", align: "right" },
          { label: "Heures brutes", align: "right" },
          { label: "Heures pondérées", align: "right" },
        ]}
        rows={dist.byModule.map((row) => [
          row.label,
          row.year,
          `${hours(row.CM.hours)} · ${percent(row.CM.pct)}`,
          `${hours(row.TD.hours)} · ${percent(row.TD.pct)}`,
          `${hours(row.TP.hours)} · ${percent(row.TP.pct)}`,
          hours(row.rawHours),
          hours(row.weightedHours),
        ])}
      />

      <h3 className="mt-6 text-[13px] font-semibold text-night">Taux de réservation des salles</h3>
      <p className="mt-1 text-[11px] text-slate-500">
        {`${rooms.global.reservedSlots} / ${rooms.global.availableSlots} créneaux réservés (${hours(rooms.global.reservedHours)} / ${hours(rooms.global.availableHours)}) — salles en maintenance exclues`}
      </p>
      <DataTable
        caption="Réservation par salle"
        columns={[
          { label: "Salle" },
          { label: "Type" },
          { label: "Statut" },
          { label: "Créneaux", align: "right" },
          { label: "Heures", align: "right" },
          { label: "Taux", align: "right" },
          { label: "Créneaux réservés", wrap: true },
        ]}
        rows={rooms.rooms.map((room) => [
          room.code,
          room.type,
          room.status === "maintenance" ? "Maintenance R13" : "Disponible",
          `${room.reservedSlots} / ${room.totalSlots}`,
          `${hours(room.reservedHours)} / ${hours(room.availableHours)}`,
          percent(room.rate),
          room.slots.map((slot) => `${dayLabel(slot.day).slice(0, 3)}. ${slot.slot}`).join(", ") || "—",
        ])}
      />

      {stats.departments && (
        <>
          <h3 className="mt-6 text-[13px] font-semibold text-night">Comparaison des départements</h3>
          <DataTable
            caption="Comparaison des départements"
            columns={[
              { label: "Département" },
              { label: "Enseignants", align: "right" },
              { label: "Absentéisme", align: "right" },
              { label: "Absences enseignants", align: "right" },
              { label: "Heures hebdomadaires", align: "right" },
              { label: "CM / TD / TP" },
            ]}
            rows={stats.departments.map((dept) => [
              dept.name,
              dept.teachers,
              percent(dept.absenceRate),
              percent(dept.teacherAbsenceRate),
              hours(dept.rawHours),
              <ShareBar key="bar" cm={dept.cmPct} td={dept.tdPct} tp={dept.tpPct} />,
            ])}
          />
        </>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Exports PDF (EDT, EMD, salles, volume horaire)                             */
/* -------------------------------------------------------------------------- */

export function ExportsPanel({ user }) {
  const { sessions, exams, rooms, academicLevels, localTeacherLoad } = useAppData();
  const [promo, setPromo] = useState("Licence 3");
  const [group, setGroup] = useState("");
  const [teacher, setTeacher] = useState("");
  const [loadTeacher, setLoadTeacher] = useState("");
  const [feedback, setFeedback] = useState(null);
  const query = (params) => {
    const entries = Object.entries(params).filter(([, value]) => value);
    return entries.length ? `?${new URLSearchParams(entries).toString()}` : "";
  };
  const canSupervise = ["N1", "N2", "N3"].includes(user?.role);

  const edtFallback = () =>
    printTables("Emploi du temps", [
      {
        title: [promo, group, teacher].filter(Boolean).join(" · ") || "Tous les niveaux",
        columns: ["Jour", "Créneau", "Module", "Type", "Groupe", "Salle", "Enseignant"],
        rows: sessions
          .filter((item) => (!promo || item.promo === promo) && (!group || item.group === group) && (!teacher || item.teacher === teacher))
          .map((item) => [dayLabel(item.day), slotRangeLabel(item.slot), item.module, item.type, item.group, item.room, item.teacher]),
      },
    ]);
  const emdFallback = () =>
    printTables("Planning des examens (EMD)", [
      {
        title: promo || "Toutes les promotions",
        columns: ["Date", "Créneau", "Module", "Section", "Salle", "Surveillants"],
        rows: exams
          .filter((item) => !promo || item.promo === promo)
          .map((item) => [frShortDate(item.date), slotRangeLabel(item.slot), item.module, item.group, item.room, (item.proctors ?? []).join(", ")]),
      },
    ]);

  const cards = [
    {
      key: "edt",
      title: "Emploi du temps (EDT)",
      text: "Par promo, groupe ou enseignant.",
      action: () => downloadWithFallback(() => api.exports.edtPdf(query({ promo, group, teacher })), edtFallback, setFeedback),
    },
    {
      key: "emd",
      title: "Planning des EMD",
      text: "Date, créneau, module, salle, section et surveillants.",
      action: () => downloadWithFallback(() => api.exports.emdPdf(query({ promo })), emdFallback, setFeedback),
    },
    canSupervise && {
      key: "rooms",
      title: "Salles réservées & occupation",
      text: "Créneaux réservés, heures et taux d'occupation par salle.",
      action: () =>
        downloadWithFallback(
          () => api.exports.roomsPdf(),
          () => {
            const sectionRooms = rooms.map((room) => {
              const used = sessions.filter((item) => item.room === room.code).length;
              return [room.code, room.type, room.status === "maintenance" ? "Maintenance R13" : "Disponible", `${used} / 30`, percent((used / 30) * 100)];
            });
            return printTables("Salles réservées & taux d'occupation", [{ title: "Semaine type", columns: ["Salle", "Type", "Statut", "Créneaux", "Taux"], rows: sectionRooms }]);
          },
          setFeedback,
        ),
    },
    canSupervise && {
      key: "load",
      title: "Volume horaire enseignant",
      text: "CM, TD, TP, heures brutes et pondérées, absences et heures nettes.",
      action: () =>
        downloadWithFallback(
          () => api.exports.teacherLoadPdf(query({ teacher: loadTeacher })),
          () => printTables("Volume horaire enseignant", loadPrintSections(localTeacherLoad(loadTeacher || null))),
          setFeedback,
        ),
    },
  ].filter(Boolean);

  return (
    <section aria-labelledby="exports-title" className={cardClasses}>
      <SectionTitle id="exports-title" icon={FileText}>
        Exports PDF
      </SectionTitle>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="exp-promo" className={labelClasses}>Promo / année</label>
          <select id="exp-promo" value={promo} onChange={(event) => setPromo(event.target.value)} className={inputClasses}>
            <option value="">Toutes</option>
            {academicLevels.map((level) => (
              <option key={level.id ?? level.name} value={level.name}>{level.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="exp-group" className={labelClasses}>Groupe</label>
          <select id="exp-group" value={group} onChange={(event) => setGroup(event.target.value)} className={inputClasses}>
            <option value="">Tous les groupes</option>
            {GROUPS.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="exp-teacher" className={labelClasses}>Enseignant (EDT)</label>
          <select id="exp-teacher" value={teacher} onChange={(event) => setTeacher(event.target.value)} className={inputClasses}>
            <option value="">Tous les enseignants</option>
            {TEACHER_NAMES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </div>
      </div>
      {canSupervise && (
        <div className="mt-3 max-w-xs">
          <label htmlFor="exp-load-teacher" className={labelClasses}>Enseignant (volume horaire)</label>
          <select id="exp-load-teacher" value={loadTeacher} onChange={(event) => setLoadTeacher(event.target.value)} className={inputClasses}>
            <option value="">Tous les enseignants</option>
            {TEACHER_NAMES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </div>
      )}
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {cards.map((card) => (
          <li key={card.key} className="flex min-w-0 flex-col justify-between gap-2 rounded-lg border border-slate-200 p-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-night">{card.title}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">{card.text}</p>
            </div>
            <button type="button" onClick={card.action} className={`self-start ${secondaryButtonClasses}`}>
              <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Télécharger le PDF
            </button>
          </li>
        ))}
      </ul>
      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Examens (EMD) — N1 planifie et publie ; A2 surveille ; A1 consulte         */
/* -------------------------------------------------------------------------- */

export function ExamsSection({ user }) {
  const { exams, rooms, academicLevels, sessions, refreshExams, createExam, removeExam, publishExams } = useAppData();
  const role = user?.role;
  const [draft, setForm] = useState({ module: "", promo: "", group: "Tous les groupes", date: "", slot: "08:00", room: "Amphi A", proctors: [] });
  // Le formulaire suit le niveau choisi (et donc le département du chef) :
  // modules et groupes du niveau, surveillants = enseignants de ce département.
  const level = academicLevels.find((item) => item.name === draft.promo) ?? academicLevels.find((item) => item.name === "Licence 3") ?? academicLevels[0];
  const levelModules = level?.modules?.length ? level.modules : MODULES.map((module) => module.name);
  const levelGroups = level?.groups?.length ? level.groups : GROUPS;
  const departmentTeachers = [...new Set(sessions.map((item) => item.teacher).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const proctorChoices = departmentTeachers.length > 0 ? departmentTeachers : TEACHER_NAMES;
  const form = {
    ...draft,
    promo: level?.name ?? "Licence 3",
    module: levelModules.includes(draft.module) ? draft.module : levelModules[0],
    group: draft.group === "Tous les groupes" || levelGroups.includes(draft.group) ? draft.group : "Tous les groupes",
  };
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    refreshExams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = exams
    .filter((exam) => exam.status !== "annule")
    .filter((exam) => {
      if (role === "A1") {
        return exam.status === "publie" && exam.promo === user.promo && (exam.group === "Tous les groupes" || exam.group === user.group);
      }
      if (role === "A2") return exam.status === "publie" || (exam.proctors ?? []).includes(user.name);
      return true;
    })
    .sort((a, b) => `${a.date}${a.slot}`.localeCompare(`${b.date}${b.slot}`));
  const drafts = visible.filter((exam) => exam.status === "brouillon").length;
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  async function run(promise, success) {
    const result = await promise;
    setFeedback(result.ok ? { tone: "success", text: typeof success === "function" ? success(result) : success } : { tone: "error", text: result.error });
  }

  return (
    <section aria-labelledby="emd-title" className={`mt-6 ${cardClasses}`}>
      <SectionTitle
        id="emd-title"
        icon={CalendarCheck}
        aside={
          <div className="flex flex-wrap gap-2">
            {role === "N1" && (
              <button
                type="button"
                disabled={drafts === 0}
                onClick={() => run(publishExams(form.promo), (result) => `${result.data?.published ?? drafts} examen(s) publié(s) — étudiants et surveillants notifiés.`)}
                className={primaryButtonClasses}
              >
                <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                Publier le planning EMD
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadWithFallback(
                  () => api.exports.emdPdf(),
                  () =>
                    printTables("Planning des examens (EMD)", [
                      {
                        title: role === "A1" ? `${user.promo} · ${user.group}` : "Toutes les promotions",
                        columns: ["Date", "Créneau", "Module", "Section", "Salle", "Surveillants"],
                        rows: visible.map((exam) => [frShortDate(exam.date), slotRangeLabel(exam.slot), exam.module, `${exam.promo} · ${exam.group}`, exam.room, (exam.proctors ?? []).join(", ")]),
                      },
                    ]),
                  setFeedback,
                )
              }
              className={secondaryButtonClasses}
            >
              <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              PDF
            </button>
          </div>
        }
      >
        Examens (EMD)
      </SectionTitle>
      <p className="mt-1.5 text-xs text-slate-500">
        {role === "N1"
          ? "Contrôles automatiques : salle, surveillant et section sur le même créneau, salles en maintenance R13."
          : role === "A2"
            ? "Vos surveillances et le planning publié."
            : "Planning publié de votre promotion."}
      </p>

      {role === "N1" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(createExam(form), "Examen ajouté au planning (brouillon).");
          }}
          className="mt-3 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3"
        >
          <div>
            <label htmlFor="emd-module" className={labelClasses}>Module</label>
            <select id="emd-module" value={form.module} onChange={(event) => set("module", event.target.value)} className={inputClasses}>
              {levelModules.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="emd-promo" className={labelClasses}>Promo</label>
            <select id="emd-promo" value={form.promo} onChange={(event) => set("promo", event.target.value)} className={inputClasses}>
              {academicLevels.map((level) => (
                <option key={level.id ?? level.name} value={level.name}>{level.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="emd-group" className={labelClasses}>Section / groupe</label>
            <select id="emd-group" value={form.group} onChange={(event) => set("group", event.target.value)} className={inputClasses}>
              {["Tous les groupes", ...levelGroups].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="emd-date" className={labelClasses}>Date</label>
            <input id="emd-date" type="date" value={form.date} onChange={(event) => set("date", event.target.value)} className={inputClasses} />
          </div>
          <div>
            <label htmlFor="emd-slot" className={labelClasses}>Créneau</label>
            <select id="emd-slot" value={form.slot} onChange={(event) => set("slot", event.target.value)} className={inputClasses}>
              {TIME_SLOTS.filter((slot) => !slot.isBreak).map((slot) => (
                <option key={slot.id} value={slot.id}>{`${slot.start} – ${slot.end}`}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="emd-room" className={labelClasses}>Salle</label>
            <select id="emd-room" value={form.room} onChange={(event) => set("room", event.target.value)} className={inputClasses}>
              {rooms.map((room) => (
                <option key={room.code} value={room.code} disabled={room.status === "maintenance"}>
                  {room.status === "maintenance" ? `${room.code} (maintenance)` : room.code}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="sm:col-span-3">
            <legend className={labelClasses}>Surveillants (au moins un)</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {proctorChoices.map((name) => {
                const active = form.proctors.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => set("proctors", active ? form.proctors.filter((item) => item !== name) : [...form.proctors, name])}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${active ? "border-brand bg-brand text-white" : "border-slate-200 bg-white text-slate-600"}`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="sm:col-span-3">
            <button type="submit" disabled={!form.date || form.proctors.length === 0} className={primaryButtonClasses}>
              Ajouter l'examen
            </button>
          </div>
        </form>
      )}

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <ul className="mt-4 space-y-2">
        {visible.map((exam) => {
          const mine = role === "A2" && (exam.proctors ?? []).includes(user.name);
          return (
            <li key={exam.id} className={`rounded-lg border p-3 text-[11px] ${mine ? "border-brand bg-[#F0FDF4]" : "border-slate-200 bg-white"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-night">{exam.module}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {mine ? <Pill className="bg-brand text-white">Surveillance</Pill> : null}
                  <Pill className={exam.status === "publie" ? "bg-[#DCFCE7] text-[#166534]" : "bg-slate-100 text-slate-600"}>
                    {exam.status === "publie" ? "Publié" : "Brouillon"}
                  </Pill>
                </div>
              </div>
              <p className="mt-1 text-slate-600">{`${dayLabel(dayOfIso(exam.date))} ${frShortDate(exam.date)} · ${slotRangeLabel(exam.slot)} · ${exam.room}`}</p>
              <p className="mt-0.5 text-slate-500">{`${exam.promo} · ${exam.group} — Surveillants : ${(exam.proctors ?? []).join(", ")}`}</p>
              {role === "N1" && (
                <button
                  type="button"
                  onClick={() => {
                    const reason = exam.status === "publie" ? window.prompt("Motif de l'annulation (au moins 4 caractères) :") : "";
                    if (exam.status === "publie" && !reason) return;
                    run(removeExam(exam.id, reason), exam.status === "publie" ? "Examen annulé — étudiants et surveillants notifiés." : "Examen supprimé.");
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#B91C1C] hover:underline"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                  {exam.status === "publie" ? "Annuler l'examen" : "Supprimer"}
                </button>
              )}
            </li>
          );
        })}
        {visible.length === 0 && <li className="text-xs text-slate-500">Aucun examen programmé.</li>}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Pilotage N1 : rapports, absences enseignants, statistiques, exports        */
/* -------------------------------------------------------------------------- */

const PILOTAGE_VIEWS = [
  { id: "rapports", label: "Rapports hebdomadaires" },
  { id: "absences", label: "Absences enseignants" },
  { id: "stats", label: "Statistiques" },
  { id: "exports", label: "Exports PDF" },
];

export function PilotageView({ user }) {
  const [view, setView] = useState("rapports");

  useEffect(() => {
    const onNavigate = (event) => {
      if (event.detail?.tab !== "pilotage") return;
      const id = String(event.detail?.id ?? "");
      setView(/^\d{4}-\d{2}-\d{2}$/.test(id) ? "rapports" : id ? "absences" : "rapports");
    };
    window.addEventListener("pui:navigate", onNavigate);
    return () => window.removeEventListener("pui:navigate", onNavigate);
  }, []);

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Pilotage du département</p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">Rapports & Statistiques</h1>
      </div>
      <div role="group" aria-label="Sections du pilotage" className="mt-4 flex flex-wrap gap-1.5">
        {PILOTAGE_VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={view === item.id}
            onClick={() => setView(item.id)}
            className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${
              view === item.id ? "border-brand bg-brand text-white" : "border-slate-200 bg-white text-slate-600 hover:border-brand hover:text-brand"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {view === "rapports" && <WeeklyReportsView user={user} />}
        {view === "absences" && <TeacherAbsencesPanel user={user} mode="n1" />}
        {view === "stats" && <StatsOverview user={user} />}
        {view === "exports" && <ExportsPanel user={user} />}
      </div>
    </>
  );
}

/** N2 / N3 : statistiques avec comparaison, rapports et exports en lecture seule. */
export function SupervisionAnalytics({ user }) {
  return (
    <div className="mt-6 space-y-6">
      <StatsOverview user={user} />
      <WeeklyReportsView user={user} />
      <ExportsPanel user={user} />
    </div>
  );
}
