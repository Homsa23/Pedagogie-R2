import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Layers,
  Lock,
  Pencil,
  Plus,
  Send,
  Shuffle,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { DAYS, slotRangeLabel, useAppData } from "./AppData";
import {
  Notice,
  TypeBadge,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import {
  MIN_WISH_MODULES,
  SESSION_TYPES,
  WISH_DAYS,
  WISH_SLOTS,
  YEAR_CODES,
  YEAR_ORDER,
  moduleYear,
} from "./wishLogic";

/* -------------------------------------------------------------------------- */
/*  Vœux enseignants (M0 / V-02 – V-07)                                        */
/*  A2 : proposition ≥ 3 modules + créneaux · N1 : décision et attribution     */
/*  année par année (automatique ou manuelle) · N2 / N3 : synthèse.           */
/* -------------------------------------------------------------------------- */

const cardClasses = "rounded-xl border border-slate-200 bg-white p-4 sm:p-5";

export const WISH_STATUS = {
  pending: { label: "En attente", className: "bg-[#FEF3C7] text-[#92400E]" },
  approved: { label: "Approuvée", className: "bg-[#DCFCE7] text-[#166534]" },
  reassigned: {
    label: "Réaffectée — nouveau module attribué par N1",
    short: "Réaffectée",
    className: "bg-[#E0F2FE] text-[#075985]",
  },
  rejected: { label: "Refusée", className: "bg-[#FEE2E2] text-[#991B1B]" },
};

function WishStatusBadge({ status, short = false }) {
  const meta = WISH_STATUS[status] ?? WISH_STATUS.pending;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${meta.className}`}
    >
      {short ? (meta.short ?? meta.label) : meta.label}
    </span>
  );
}

export function rankLabel(rank) {
  return rank === 1 ? "1er choix" : `${rank}e choix`;
}

function dayName(dayId) {
  return DAYS.find((item) => item.id === dayId)?.label ?? dayId;
}

function slotText(slot) {
  return `${dayName(slot.day)} · ${slotRangeLabel(slot.slot)}`;
}

function yearCode(year) {
  return YEAR_CODES[year] ?? year;
}

function SlotChips({ slots, tone = "brand" }) {
  if (!slots?.length) return null;
  const toneClass =
    tone === "muted"
      ? "border-slate-200 bg-slate-50 text-slate-600"
      : "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]";
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1.5">
      {slots.map((slot) => (
        <li
          key={`${slot.day}:${slot.slot}`}
          className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${toneClass}`}
        >
          {slotText(slot)}
        </li>
      ))}
    </ul>
  );
}

function ModuleLine({ item, showRank = true }) {
  return (
    <li className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
      {showRank && item.rank ? (
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
          {rankLabel(item.rank)}
        </span>
      ) : null}
      <span className="font-medium text-night">{item.moduleName}</span>
      <span className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
        {yearCode(item.year)}
      </span>
      <TypeBadge type={item.type} />
    </li>
  );
}

/** Grille Dimanche → Jeudi × créneaux : sélection des créneaux souhaités. */
function SlotPicker({ selected, onToggle, idPrefix }) {
  const selectedKeys = new Set(selected.map((slot) => `${slot.day}:${slot.slot}`));
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[300px] border-collapse text-[11px]">
        <thead>
          <tr>
            <th scope="col" className="w-16 p-1 text-start font-semibold text-slate-500">
              Créneau
            </th>
            {WISH_DAYS.map((day) => (
              <th key={day} scope="col" className="p-1 text-center font-semibold text-slate-500">
                {dayName(day).slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WISH_SLOTS.map((slot) => (
            <tr key={slot}>
              <th scope="row" className="p-1 text-start font-mono text-[10px] font-medium text-slate-500">
                {slot}
              </th>
              {WISH_DAYS.map((day) => {
                const key = `${day}:${slot}`;
                const active = selectedKeys.has(key);
                return (
                  <td key={key} className="p-0.5 text-center">
                    <button
                      id={`${idPrefix}-${key}`}
                      type="button"
                      aria-pressed={active}
                      aria-label={`${dayName(day)} ${slotRangeLabel(slot)}`}
                      onClick={() => onToggle({ day, slot })}
                      className={`h-8 w-full rounded-md border text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                        active
                          ? "border-brand bg-brand text-white"
                          : "border-slate-200 bg-white text-slate-400 hover:border-brand hover:text-brand"
                      }`}
                    >
                      {active ? "✓" : "+"}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function YearTabs({ value, onChange, withAll = true, label }) {
  const options = [...(withAll ? [{ id: "all", label: "Toutes" }] : []), ...YEAR_ORDER.map((year) => ({ id: year, label: yearCode(year) }))];
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
            value === option.id
              ? "border-brand bg-brand text-white"
              : "border-slate-200 bg-white text-slate-600 hover:border-brand hover:text-brand"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  A2 — Étape 1 : proposition de modules & créneaux                           */
/* -------------------------------------------------------------------------- */

function WishSummary({ wish }) {
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-night">Ma proposition transmise</p>
        <WishStatusBadge status={wish.status} />
      </div>
      <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        Modules demandés
      </p>
      <ul className="mt-1.5 space-y-1.5">
        {wish.choices.map((item) => (
          <ModuleLine key={item.moduleName} item={item} />
        ))}
      </ul>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        Créneaux souhaités
      </p>
      <SlotChips slots={wish.preferredSlots} />
      {wish.note ? <p className="mt-2 text-xs text-slate-600">{wish.note}</p> : null}

      {wish.status === "reassigned" && wish.assignedModules?.length > 0 && (
        <div className="mt-3 rounded-md border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-[11px] text-[#075985]">
          <p className="font-semibold">Nouveau module attribué par le chef de département</p>
          <ul className="mt-1.5 space-y-1">
            {wish.assignedModules.map((item) => (
              <ModuleLine key={item.moduleName} item={item} showRank={false} />
            ))}
          </ul>
          {wish.decisionNote ? <p className="mt-1.5">{`Commentaire N1 : ${wish.decisionNote}`}</p> : null}
        </div>
      )}
      {wish.status === "rejected" && (
        <div className="mt-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] text-[#991B1B]">
          <p className="font-semibold">Proposition refusée — vous pouvez en soumettre une nouvelle.</p>
          {wish.decisionNote ? <p className="mt-1">{`Motif : ${wish.decisionNote}`}</p> : null}
        </div>
      )}
      {wish.status === "approved" && (
        <p className="mt-3 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[11px] font-semibold text-[#166534]">
          Modules et créneaux approuvés par le chef de département.
          {wish.decisionNote ? ` ${wish.decisionNote}` : ""}
        </p>
      )}
      {wish.decidedBy ? (
        <p className="mt-2 text-[10px] text-slate-500">{`Décision : ${wish.decidedBy} · ${wish.decidedAt}`}</p>
      ) : null}
    </div>
  );
}

export function TeacherWishSection({ user }) {
  const { wishes, modulesByYear, wishModules, submitWish, refreshWishes } = useAppData();
  const myWish = wishes.find((item) => item.teacherMatricule === user?.matricule) ?? null;
  const [editing, setEditing] = useState(false);
  const [year, setYear] = useState("Licence 3");
  const [choices, setChoices] = useState([]);
  const [slots, setSlots] = useState([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    refreshWishes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formOpen = editing || !myWish || myWish.status === "rejected";
  const catalog =
    modulesByYear.find((group) => group.year === year)?.modules ??
    wishModules
      .filter((module) => moduleYear(module) === year)
      .map((module) => ({ ...module, year: moduleYear(module) }));
  const count = choices.length;
  const ready = count >= MIN_WISH_MODULES && slots.length > 0;

  function startEdit() {
    if (myWish) {
      setChoices(myWish.choices.map(({ moduleId, moduleName, year: y, type }) => ({ moduleId, moduleName, year: y, type })));
      setSlots(myWish.preferredSlots);
      setNote(myWish.note ?? "");
    }
    setEditing(true);
    setFeedback(null);
  }

  function addModule(module) {
    if (choices.some((item) => item.moduleName === module.name)) return;
    setChoices((current) => [
      ...current,
      { moduleId: module.id, moduleName: module.name, year: module.year, type: module.types?.[0] ?? "CM" },
    ]);
  }

  function move(index, delta) {
    setChoices((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function toggleSlot(slot) {
    setSlots((current) =>
      current.some((item) => item.day === slot.day && item.slot === slot.slot)
        ? current.filter((item) => !(item.day === slot.day && item.slot === slot.slot))
        : [...current, slot],
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (count < MIN_WISH_MODULES) {
      setFeedback({ tone: "error", text: "Vous devez sélectionner au moins 3 modules." });
      return;
    }
    if (slots.length === 0) {
      setFeedback({ tone: "error", text: "Veuillez choisir au moins un créneau horaire qui vous convient." });
      return;
    }
    setBusy(true);
    const result = await submitWish(user, {
      choices: choices.map((item, index) => ({ ...item, rank: index + 1 })),
      preferredSlots: slots,
      note: note.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setFeedback({ tone: "error", text: result.error });
      return;
    }
    setEditing(false);
    setChoices([]);
    setSlots([]);
    setNote("");
    setFeedback({
      tone: "success",
      text: "Proposition envoyée au chef de département — statut : En attente.",
    });
  }

  return (
    <section aria-labelledby="wish-title" className={`mb-6 ${cardClasses}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="wish-title" className="inline-flex items-center gap-2 text-base font-semibold text-night">
          <ClipboardList aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Étape 1 · Proposition de modules & créneaux (Vœux)
        </h2>
        {myWish && !formOpen ? (
          <button type="button" onClick={startEdit} className={secondaryButtonClasses}>
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
            Modifier ma proposition
          </button>
        ) : null}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        Classez au moins 3 modules (toutes années confondues) et indiquez les créneaux qui vous
        conviennent. Cette étape est obligatoire avant toute proposition d'emploi du temps ou de
        rattrapage.
      </p>

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      {myWish && <WishSummary wish={myWish} />}

      {formOpen && (
        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={labelClasses}>Catalogue des modules par année</p>
              <span
                aria-live="polite"
                className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                  count >= MIN_WISH_MODULES ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEF3C7] text-[#92400E]"
                }`}
              >
                {`${count} / 3 modules minimum sélectionnés`}
              </span>
            </div>
            <div className="mt-2">
              <YearTabs value={year} onChange={setYear} withAll={false} label="Année" />
            </div>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {catalog.map((module) => {
                const picked = choices.some((item) => item.moduleName === module.name);
                return (
                  <li
                    key={module.name}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-night">{module.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {module.code} · {(module.types ?? SESSION_TYPES).join(" / ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={picked}
                      onClick={() => addModule(module)}
                      aria-label={`Ajouter ${module.name}`}
                      className={secondaryButtonClasses}
                    >
                      {picked ? (
                        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-brand" strokeWidth={1.8} />
                      ) : (
                        <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                      )}
                      {picked ? "Ajouté" : "Ajouter"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <p className={labelClasses}>Mes choix classés</p>
            {choices.length === 0 ? (
              <p className="mt-2 rounded-lg border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                Aucun module sélectionné. Ajoutez au moins 3 modules depuis le catalogue.
              </p>
            ) : (
              <ol className="mt-2 space-y-2">
                {choices.map((item, index) => (
                  <li
                    key={item.moduleName}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {rankLabel(index + 1)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-night">
                      {item.moduleName}
                    </span>
                    <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                      {yearCode(item.year)}
                    </span>
                    <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
                    <select
                      aria-label={`Type de séance — ${item.moduleName}`}
                      value={item.type}
                      onChange={(event) =>
                        setChoices((current) =>
                          current.map((entry, i) => (i === index ? { ...entry, type: event.target.value } : entry)),
                        )
                      }
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                    >
                      {(wishModules.find((module) => module.name === item.moduleName)?.types ?? SESSION_TYPES).map(
                        (type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ),
                      )}
                    </select>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        aria-label={`Monter ${item.moduleName}`}
                        className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-night disabled:opacity-40"
                      >
                        <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={index === choices.length - 1}
                        aria-label={`Descendre ${item.moduleName}`}
                        className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-night disabled:opacity-40"
                      >
                        <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setChoices((current) => current.filter((_, i) => i !== index))}
                        aria-label={`Retirer ${item.moduleName}`}
                        className="rounded-md border border-slate-200 bg-white p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2]"
                      >
                        <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </button>
                    </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={labelClasses}>Créneaux souhaités (qui conviennent)</p>
              <span className="text-[10px] font-medium text-slate-500">
                {`${slots.length} créneau(x) sélectionné(s)`}
              </span>
            </div>
            <SlotPicker selected={slots} onToggle={toggleSlot} idPrefix="wish-slot" />
          </div>

          <div>
            <label htmlFor="wish-note" className={labelClasses}>
              Note pour le chef de département (facultatif)
            </label>
            <textarea
              id="wish-note"
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Ex. : Disponible de préférence en matinée."
              className={inputClasses}
            />
          </div>

          {!ready && (
            <p role="alert" className="text-[11px] font-medium text-[#B91C1C]">
              {count < MIN_WISH_MODULES
                ? "Vous devez sélectionner au moins 3 modules."
                : "Veuillez choisir au moins un créneau horaire qui vous convient."}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!ready || busy} className={primaryButtonClasses}>
              <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Envoyer au chef de département
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(false)} className={secondaryButtonClasses}>
                Annuler
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

/** Bandeau de blocage des propositions d'EDT / rattrapage (prérequis M0). */
export function WishGateNotice({ onGoToWishes }) {
  return (
    <div
      role="note"
      className="mt-3 flex flex-wrap items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]"
    >
      <Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
      <p className="min-w-0 flex-1">
        Veuillez d'abord soumettre votre proposition d'au moins 3 modules et créneaux au chef de
        département.
      </p>
      {onGoToWishes ? (
        <button type="button" onClick={onGoToWishes} className="font-semibold underline underline-offset-2">
          Ouvrir l'étape 1 (Vœux)
        </button>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  N1 — Section A : propositions des enseignants                              */
/* -------------------------------------------------------------------------- */

function WishReviewCard({ wish, onDecide }) {
  const { wishModules } = useAppData();
  const [mode, setMode] = useState(null); // "reassign" | "reject"
  const [year, setYear] = useState(wish.choices[0]?.year ?? "Licence 3");
  const [moduleName, setModuleName] = useState("");
  const [type, setType] = useState("CM");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const yearModules = wishModules.filter((module) => moduleYear(module) === year);
  const selectedModule = wishModules.find((module) => module.name === moduleName);

  async function decide(decision) {
    setBusy(true);
    const ok = await onDecide(wish, decision, {
      reason,
      assignedModules: decision === "reassign" && moduleName ? [{ moduleName, year, type }] : [],
    });
    setBusy(false);
    if (ok) {
      setMode(null);
      setReason("");
    }
  }

  return (
    <article className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-night">{wish.teacherName}</p>
          <p className="font-mono text-[10px] text-slate-500">{wish.teacherMatricule}</p>
        </div>
        <WishStatusBadge status={wish.status} short />
      </div>
      <ul className="mt-2 space-y-1.5">
        {wish.choices.map((item) => (
          <ModuleLine key={item.moduleName} item={item} />
        ))}
      </ul>
      <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        Créneaux souhaités
      </p>
      <SlotChips slots={wish.preferredSlots} />
      {wish.unavailableSlots?.length ? (
        <>
          <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Indisponibilités
          </p>
          <SlotChips slots={wish.unavailableSlots} tone="muted" />
        </>
      ) : null}
      {wish.note ? <p className="mt-2 text-xs italic text-slate-600">{wish.note}</p> : null}
      {wish.status === "reassigned" && wish.assignedModules?.length > 0 && (
        <p className="mt-2 text-[11px] text-[#075985]">
          {`Module attribué : ${wish.assignedModules.map((item) => item.moduleName).join(", ")}`}
        </p>
      )}
      {wish.decisionNote ? (
        <p className="mt-1 text-[11px] text-slate-600">{`Commentaire N1 : ${wish.decisionNote}`}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || wish.status === "approved"}
          onClick={() => decide("approve")}
          className={primaryButtonClasses}
        >
          <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Approuver
        </button>
        <button
          type="button"
          aria-expanded={mode === "reassign"}
          onClick={() => setMode(mode === "reassign" ? null : "reassign")}
          className={secondaryButtonClasses}
        >
          <Shuffle aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Attribuer un autre module
        </button>
        <button
          type="button"
          aria-expanded={mode === "reject"}
          onClick={() => setMode(mode === "reject" ? null : "reject")}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <XCircle aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Refuser
        </button>
      </div>

      {mode === "reassign" && (
        <div className="mt-3 grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`ra-year-${wish.id}`} className={labelClasses}>
              Année
            </label>
            <select
              id={`ra-year-${wish.id}`}
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                setModuleName("");
              }}
              className={inputClasses}
            >
              {YEAR_ORDER.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`ra-module-${wish.id}`} className={labelClasses}>
              Module
            </label>
            <select
              id={`ra-module-${wish.id}`}
              value={moduleName}
              onChange={(event) => {
                setModuleName(event.target.value);
                const next = wishModules.find((module) => module.name === event.target.value);
                if (next) setType(next.types[0]);
              }}
              className={inputClasses}
            >
              <option value="">Choisir un module</option>
              {yearModules.map((module) => (
                <option key={module.name} value={module.name}>
                  {module.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`ra-type-${wish.id}`} className={labelClasses}>
              Type
            </label>
            <select
              id={`ra-type-${wish.id}`}
              value={type}
              onChange={(event) => setType(event.target.value)}
              className={inputClasses}
            >
              {(selectedModule?.types ?? SESSION_TYPES).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor={`ra-reason-${wish.id}`} className={labelClasses}>
              Motif (obligatoire)
            </label>
            <input
              id={`ra-reason-${wish.id}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex. : Besoin d'encadrement en Master 2."
              className={inputClasses}
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="button"
              disabled={busy || !moduleName || reason.trim().length < 4}
              onClick={() => decide("reassign")}
              className={primaryButtonClasses}
            >
              <Shuffle aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
              Confirmer la réaffectation
            </button>
          </div>
        </div>
      )}

      {mode === "reject" && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <label htmlFor={`rj-reason-${wish.id}`} className={labelClasses}>
            Motif du refus (obligatoire)
          </label>
          <input
            id={`rj-reason-${wish.id}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ex. : Modules déjà couverts, merci de revoir vos choix."
            className={inputClasses}
          />
          <button
            type="button"
            disabled={busy || reason.trim().length < 4}
            onClick={() => decide("reject")}
            className={`mt-2 ${primaryButtonClasses}`}
          >
            Confirmer le refus
          </button>
        </div>
      )}
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  N1 — Section B : modules par année & attribution automatique               */
/* -------------------------------------------------------------------------- */

function AssignmentTag({ assignment }) {
  if (!assignment) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
        Non attribué
      </span>
    );
  }
  const auto = assignment.assignedBy === "auto";
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        auto ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#E0F2FE] text-[#075985]"
      }`}
    >
      {auto
        ? `Auto · Choix #${assignment.sourceRank}`
        : assignment.sourceRank
          ? `Manuel · Choix #${assignment.sourceRank}`
          : "Manuel"}
    </span>
  );
}

function ModuleAssignmentRow({ module, readOnly, onAssign }) {
  const { wishTeachers } = useAppData();
  const assignment = module.assignment;
  const proposed = new Set(module.candidates.map((item) => item.teacherMatricule));
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-night">{module.name}</p>
          <p className="text-[10px] text-slate-500">
            {module.code} · {yearCode(module.year)} · {(module.types ?? SESSION_TYPES).join(" / ")}
          </p>
        </div>
        <AssignmentTag assignment={assignment} />
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Enseignant affecté
          </p>
          {assignment ? (
            <p className="mt-1 text-xs text-night">
              <span className="font-semibold">{assignment.teacherName}</span>
              {assignment.type ? ` · ${assignment.type}` : ""}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">—</p>
          )}
          {assignment?.matchedSlots?.length ? <SlotChips slots={assignment.matchedSlots} /> : null}
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Enseignants ayant proposé ce module
          </p>
          {module.candidates.length ? (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {module.candidates.map((item) => (
                <li
                  key={item.teacherMatricule}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] text-slate-700"
                >
                  {`${item.teacherName} · Choix #${item.rank} · ${item.type}`}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Aucune proposition</p>
          )}
        </div>
      </div>

      {!readOnly && (
        <div className="mt-2">
          <label htmlFor={`assign-${module.id}`} className="sr-only">
            {`Enseignant pour ${module.name}`}
          </label>
          <select
            id={`assign-${module.id}`}
            value={assignment?.teacherMatricule ?? ""}
            onChange={(event) => event.target.value && onAssign(module, event.target.value)}
            className={inputClasses}
          >
            <option value="">Attribuer manuellement…</option>
            {module.candidates.length > 0 && (
              <optgroup label="Ont proposé ce module">
                {module.candidates.map((item) => (
                  <option key={item.teacherMatricule} value={item.teacherMatricule}>
                    {`${item.teacherName} (Choix #${item.rank})`}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Autres enseignants">
              {wishTeachers
                .filter((item) => !proposed.has(item.matricule))
                .map((item) => (
                  <option key={item.matricule} value={item.matricule}>
                    {item.name}
                  </option>
                ))}
            </optgroup>
          </select>
        </div>
      )}
    </li>
  );
}

export function ModulesByYearSection({ readOnly = false }) {
  const { modulesByYear, autoAssignModules, assignModule } = useAppData();
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const groups = modulesByYear.filter((group) => filter === "all" || group.year === filter);

  async function runAuto(year) {
    setBusy(true);
    const result = await autoAssignModules(year ? { year } : {});
    setBusy(false);
    if (!result.ok) {
      setFeedback({ tone: "error", text: result.error });
      return;
    }
    const count = result.data?.count ?? 0;
    setFeedback({
      tone: "success",
      text:
        count > 0
          ? `${count} module(s) attribué(s) automatiquement selon les propositions.`
          : "Aucun nouveau module à attribuer : les modules proposés sont déjà affectés.",
    });
  }

  async function handleAssign(module, teacherMatricule) {
    const result = await assignModule({ moduleName: module.name, teacherMatricule });
    setFeedback(
      result.ok
        ? { tone: "success", text: `Attribution manuelle enregistrée pour ${module.name}.` }
        : { tone: "error", text: result.error },
    );
  }

  return (
    <section aria-labelledby="modules-year-title" className={`mt-6 ${cardClasses}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="modules-year-title" className="inline-flex items-center gap-2 text-base font-semibold text-night">
          <Layers aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Modules par année & Attribution automatique
        </h2>
        {!readOnly && (
          <button type="button" disabled={busy} onClick={() => runAuto(null)} className={primaryButtonClasses}>
            <Sparkles aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Sélectionner automatiquement selon les propositions
          </button>
        )}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">
        Critères : proposition approuvée, rang du vœu, créneaux souhaités libres et équilibrage de la
        charge. Les attributions manuelles ne sont jamais écrasées.
      </p>

      <div className="mt-3">
        <YearTabs value={filter} onChange={setFilter} label="Filtrer par année" />
      </div>

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <div className="mt-4 space-y-5">
        {groups.map((group) => {
          const assigned = group.modules.filter((module) => module.assignment).length;
          return (
            <div key={group.year}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-night">
                  <span>{group.year}</span>
                  <span className="ms-1 font-mono text-[11px] text-slate-500" translate="no">
                    {`(${group.code})`}
                  </span>
                  <span className="ms-2 text-[11px] font-medium text-slate-500">
                    {`${assigned} / ${group.modules.length} modules attribués`}
                  </span>
                </h3>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAuto(group.year)}
                    className={secondaryButtonClasses}
                  >
                    <Sparkles aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                    {`Auto-attribuer ${group.code}`}
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-2">
                {group.modules.map((module) => (
                  <ModuleAssignmentRow
                    key={module.id}
                    module={module}
                    readOnly={readOnly}
                    onAssign={handleAssign}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function WishReviewSection({ user }) {
  const { wishes, decideWish, refreshWishes } = useAppData();
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    refreshWishes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ordered = [...wishes].sort(
    (a, b) => Number(b.status === "pending") - Number(a.status === "pending"),
  );

  async function handleDecide(wish, decision, options) {
    const result = await decideWish(wish.id, decision, options, user?.name);
    if (!result.ok) {
      setFeedback({ tone: "error", text: result.error });
      return false;
    }
    setFeedback({
      tone: "success",
      text:
        decision === "approve"
          ? `Proposition de ${wish.teacherName} approuvée — enseignant notifié.`
          : decision === "reassign"
            ? `Nouveau module attribué à ${wish.teacherName} — enseignant notifié.`
            : `Proposition de ${wish.teacherName} refusée — enseignant notifié.`,
    });
    return true;
  }

  return (
    <>
      <section aria-labelledby="wish-review-title" className={`mt-6 ${cardClasses}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="wish-review-title" className="inline-flex items-center gap-2 text-base font-semibold text-night">
            <BookOpen aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
            Propositions de modules des enseignants
          </h2>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
            {`${wishes.filter((item) => item.status === "pending").length} en attente`}
          </span>
        </div>
        {feedback && (
          <div className="mt-3">
            <Notice tone={feedback.tone}>{feedback.text}</Notice>
          </div>
        )}
        {ordered.length > 0 ? (
          <div className="mt-4 space-y-3">
            {ordered.map((wish) => (
              <WishReviewCard key={wish.id} wish={wish} onDecide={handleDecide} />
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">Aucune proposition reçue pour le moment.</p>
        )}
      </section>
      <ModulesByYearSection />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  N2 / N3 — synthèse en lecture seule                                        */
/* -------------------------------------------------------------------------- */

export function WishSupervisionSummary() {
  const { wishes, modulesByYear, refreshWishes } = useAppData();

  useEffect(() => {
    refreshWishes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = Object.fromEntries(
    Object.keys(WISH_STATUS).map((status) => [status, wishes.filter((item) => item.status === status).length]),
  );
  const totalModules = modulesByYear.reduce((sum, group) => sum + group.modules.length, 0);
  const assigned = modulesByYear.reduce(
    (sum, group) => sum + group.modules.filter((module) => module.assignment).length,
    0,
  );
  const tiles = [
    ["Propositions reçues", wishes.length],
    ["En attente", counts.pending],
    ["Approuvées", counts.approved],
    ["Réaffectées", counts.reassigned],
    ["Refusées", counts.rejected],
    ["Modules attribués", `${assigned} / ${totalModules}`],
  ];

  return (
    <section aria-labelledby="wish-summary-title" className={`mt-6 ${cardClasses}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="wish-summary-title" className="inline-flex items-center gap-2 text-base font-semibold text-night">
          <ClipboardList aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Vœux enseignants & attribution des modules
        </h2>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
          Lecture seule
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-night">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-4 grid gap-2 sm:grid-cols-5">
        {modulesByYear.map((group) => {
          const done = group.modules.filter((module) => module.assignment).length;
          const pct = group.modules.length ? Math.round((done / group.modules.length) * 100) : 0;
          return (
            <li key={group.year} className="min-w-0 rounded-lg border border-slate-200 p-3">
              <p className="text-[11px] font-semibold text-night">{group.code}</p>
              <p className="text-[10px] text-slate-500">{`${done} / ${group.modules.length} modules attribués`}</p>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-1.5 rounded-full bg-brand" style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
