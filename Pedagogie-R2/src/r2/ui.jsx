import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import { currentLocale } from "../i18n";
import {
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "../PortalShared";

/* Composants partagés des écrans R2 (Flat Clean SaaS : bordures 1px, aucune ombre). */

export { inputClasses, labelClasses, primaryButtonClasses, secondaryButtonClasses };

export const dangerButtonClasses =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEE2E2] px-3.5 py-2 text-xs font-semibold text-[#991B1B] transition-colors hover:bg-[#FECACA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

export const selectClasses = `${inputClasses} pe-8`;

export const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi"];
export const DAY_LABELS = { dimanche: "Dimanche", lundi: "Lundi", mardi: "Mardi", mercredi: "Mercredi", jeudi: "Jeudi" };

export const SESSION_STATUS = {
  prevue: { label: "Prévue", tone: "slate" },
  en_cours: { label: "Appel en cours", tone: "green" },
  effectuee: { label: "Effectuée", tone: "green" },
  annulee: { label: "Annulée", tone: "red" },
  absent_presume: { label: "Enseignant absent présumé", tone: "red" },
  remplacee: { label: "Remplacée", tone: "amber" },
  rattrapage: { label: "Rattrapage", tone: "amber" },
};

/* ------------------------------ Données ------------------------------------ */

export function useApi(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const data = await loaderRef.current();
      setState({ data, error: "", loading: false });
      return data;
    } catch (error) {
      setState((s) => ({ ...s, error: error.message, loading: false }));
      return null;
    }
  }, []);
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ...state, reload, setData: (data) => setState((s) => ({ ...s, data })) };
}

/** Exécute une action en gérant occupation, message de succès et erreur. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const run = useCallback(async (fn, success) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await fn();
      if (success) setMessage({ tone: "success", text: typeof success === "function" ? success(result) : success });
      return result;
    } catch (error) {
      setMessage({ tone: "error", text: error.message, payload: error.payload });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, message, setMessage, run };
}

/* ------------------------------ Formatage ---------------------------------- */

export function formatDate(iso, options = { weekday: "short", day: "2-digit", month: "short" }) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat(currentLocale(), options).format(new Date(y, m - 1, d));
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(currentLocale(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function isoToday(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDaysIso(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoToday(new Date(y, m - 1, d + days));
}

/** Dimanche de la semaine contenant la date. */
export function weekStart(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return isoToday(new Date(y, m - 1, d - date.getDay()));
}

/* ------------------------------ Mise en page -------------------------------- */

export function PageTitle({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand">{eyebrow}</p>}
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-night sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, eyebrow, icon: Icon, actions, children, className = "", bodyClassName = "" }) {
  return (
    <section className={`min-w-0 rounded-xl border border-line bg-white ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {eyebrow && <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-brand">{eyebrow}</p>}
            {title && (
              <h2 className="flex items-center gap-2 text-sm font-semibold text-night sm:text-[15px]">
                {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.8} />}
                <span className="min-w-0">{title}</span>
              </h2>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`p-4 sm:p-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/** Navigation secondaire (pastilles défilantes, utilisable dès 360 px). */
export function SubNav({ items, value, onChange, label = "Rubriques" }) {
  return (
    <nav aria-label={label} data-subnav className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="flex w-max gap-1.5 rounded-xl border border-line bg-white p-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                active ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-50 hover:text-night"
              }`}
            >
              {Icon && <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />}
              {item.label}
              {item.badge ? (
                <span className={`ms-0.5 rounded-full px-1.5 text-[10px] font-semibold ${active ? "bg-white/20" : "bg-[#FEE2E2] text-[#991B1B]"}`}>{item.badge}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

const TONES = {
  green: "border-brand-200 bg-brand-50 text-brand-700",
  red: "border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  slate: "border-slate-200 bg-slate-50 text-slate-700",
  solid: "border-brand bg-brand text-white",
};

export function Badge({ tone = "slate", children, title }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONES[tone] ?? TONES.slate}`}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const meta = SESSION_STATUS[status] ?? { label: status, tone: "slate" };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function Stat({ label, value, hint, tone = "default" }) {
  const color = tone === "red" ? "text-[#991B1B]" : tone === "green" ? "text-brand" : "text-night";
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white p-4">
      <p className="break-words text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Field({ label, htmlFor, hint, children, className = "" }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className={labelClasses}>
          {label}
        </label>
      )}
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

export function Message({ message }) {
  if (!message?.text) return null;
  const tones = {
    success: ["border-brand-200 bg-brand-50 text-brand-700", CheckCircle2],
    error: ["border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]", XCircle],
    warning: ["border-amber-200 bg-amber-50 text-amber-800", AlertTriangle],
    info: ["border-slate-200 bg-slate-50 text-slate-700", Info],
  };
  const [classes, Icon] = tones[message.tone] ?? tones.info;
  return (
    <div role={message.tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed ${classes}`}>
      <Icon aria-hidden="true" className="mt-px h-4 w-4 shrink-0" strokeWidth={1.8} />
      <span className="min-w-0">{message.text}</span>
    </div>
  );
}

export function Loading({ label = "Chargement…" }) {
  return (
    <p role="status" className="flex items-center gap-2 py-6 text-sm text-slate-500">
      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
      {label}
    </p>
  );
}

export function Empty({ children }) {
  return <p className="rounded-lg border border-dashed border-line bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{children}</p>;
}

export function Loadable({ state, children }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error && !state.data) return <Message message={{ tone: "error", text: state.error }} />;
  if (!state.data) return null;
  return children(state.data);
}

/** Tableau défilant horizontalement (lisible à 360 px). */
export function Table({ columns, rows, empty = "Aucune donnée.", dense = false }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-[520px] border-collapse text-start text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-[0.1em] text-slate-500">
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`border-b border-line px-3 py-2 font-semibold ${c.align === "end" ? "text-end" : "text-start"}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key ?? i} className="border-b border-line last:border-0">
              {columns.map((c) => (
                <td key={c.key} className={`${dense ? "py-1.5" : "py-2"} px-3 align-top text-slate-700 ${c.align === "end" ? "text-end" : "text-start"}`}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Fenêtre modale plate (bordure, pas d'ombre), fermeture Échap. */
export function Modal({ open, title, onClose, children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-night/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-white sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-night">{title}</h2>
          <button type="button" onClick={onClose} title="Fermer" className="rounded-lg p-1 text-slate-500 hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Demande un motif (RG-16) avant une action. */
export function useReasonPrompt() {
  const [state, setState] = useState(null);
  const ask = (title, { required = true, placeholder = "Motif" } = {}) =>
    new Promise((resolve) => setState({ title, required, placeholder, value: "", resolve }));
  const close = (value) => {
    state?.resolve(value);
    setState(null);
  };
  const element = (
    <Modal
      open={Boolean(state)}
      title={state?.title ?? ""}
      onClose={() => close(null)}
      footer={
        <>
          <button type="button" className={secondaryButtonClasses} onClick={() => close(null)}>
            Annuler
          </button>
          <button
            type="button"
            className={primaryButtonClasses}
            disabled={state?.required && !state?.value.trim()}
            onClick={() => close(state.value.trim())}
          >
            Confirmer
          </button>
        </>
      }
    >
      <Field label="Motif (tracé dans le journal RG-16)" htmlFor="reason-input">
        <textarea
          id="reason-input"
          rows={3}
          value={state?.value ?? ""}
          onChange={(e) => setState((s) => ({ ...s, value: e.target.value }))}
          placeholder={state?.placeholder}
          className={inputClasses}
        />
      </Field>
    </Modal>
  );
  return { ask, element };
}

/* ------------------------------ Grille hebdomadaire ------------------------ */

const TYPE_CHIP = {
  CM: "border-s-brand bg-brand-50",
  TD: "border-s-slate-500 bg-slate-50",
  TP: "border-s-[#3D9A6A] bg-white",
};

export function SessionChip({ session, onClick, active, dimmed, extra }) {
  const content = (
    <>
      <span className="flex items-center justify-between gap-1">
        <span className="truncate font-semibold text-night">{session.courseName}</span>
        <span className="shrink-0 text-[9px] font-semibold text-slate-500">{session.type}</span>
      </span>
      <span className="block truncate text-slate-600">{session.targetLabel?.replace(/^L3 /, "")}</span>
      <span className="block truncate text-slate-500">
        {session.roomCode} · {session.teacherName}
      </span>
      {extra}
    </>
  );
  const classes = `block w-full rounded-md border border-line border-s-[3px] px-1.5 py-1 text-start text-[10px] leading-snug ${TYPE_CHIP[session.type] ?? "bg-white"} ${
    active ? "ring-2 ring-focus" : ""
  } ${dimmed ? "opacity-50" : ""}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${classes} hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus`}>
      {content}
    </button>
  ) : (
    <div className={classes}>{content}</div>
  );
}

/**
 * Semaine type : tableau jours × créneaux sur grand écran, liste par jour
 * en dessous de 768 px. `renderCell(day, slot)` renvoie le contenu.
 */
export function WeekGrid({ grid, renderCell, onEmptyClick }) {
  const slots = grid?.slots ?? [];
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[720px] table-fixed border-collapse text-xs">
          <thead>
            <tr>
              <th scope="col" className="w-20 border border-line bg-slate-50 px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                Créneau
              </th>
              {DAYS.map((day) => (
                <th key={day} scope="col" className="border border-line bg-slate-50 px-2 py-2 text-[11px] font-semibold text-night">
                  {DAY_LABELS[day]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot) => (
              <tr key={slot.n}>
                <th scope="row" className="border border-line bg-slate-50 px-1 py-2 text-center align-top text-[10px] font-medium text-slate-600" data-ltr>
                  C{slot.n}
                  <span className="block font-normal text-slate-500">
                    {slot.start}–{slot.end}
                  </span>
                </th>
                {DAYS.map((day) => {
                  const content = renderCell(day, slot.n);
                  return (
                    <td key={day} className="h-16 border border-line p-1 align-top">
                      {content || (onEmptyClick ? (
                        <button
                          type="button"
                          onClick={() => onEmptyClick(day, slot.n)}
                          title="Ajouter une séance"
                          className="h-full min-h-12 w-full rounded-md text-[10px] text-slate-400 hover:bg-brand-50 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                          +
                        </button>
                      ) : null)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 md:hidden">
        {DAYS.map((day) => {
          const cells = slots.map((slot) => ({ slot, content: renderCell(day, slot.n) })).filter((c) => c.content);
          return (
            <div key={day} className="rounded-lg border border-line">
              <p className="border-b border-line bg-slate-50 px-3 py-1.5 text-xs font-semibold text-night">{DAY_LABELS[day]}</p>
              {cells.length === 0 ? (
                <p className="px-3 py-2 text-xs text-slate-500">Aucune séance.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {cells.map(({ slot, content }) => (
                    <li key={slot.n} className="flex gap-2 px-2 py-2">
                      <span className="w-14 shrink-0 text-[10px] font-medium text-slate-500" data-ltr>
                        C{slot.n}
                        <br />
                        {slot.start}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">{content}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function RuleChip({ rule }) {
  return <span className="inline-flex shrink-0 items-center rounded border border-[#FECACA] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#991B1B]">{rule}</span>;
}

export function Progress({ value, tone = "green" }) {
  const width = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={width} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${tone === "red" ? "bg-[#C8102E]" : tone === "amber" ? "bg-amber-500" : "bg-brand"}`} style={{ width: `${width}%` }} />
    </div>
  );
}
