import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Coffee,
  Download,
  FileCheck,
  GraduationCap,
  Layers,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  UserRound,
  Users,
  Wrench,
  X,
  XCircle,
  BarChart3,
} from "lucide-react";
import {
  DAYS,
  MODULES,
  SLOT_INDEX,
  TEACHERS,
  TIME_SLOTS,
  roomDepartmentsOf,
  timeGridSummary,
  dayLabel,
  slotRangeLabel,
  useAppData,
} from "./AppData";
import {
  PortalLayout,
  useNotificationNavigation,
  FALLBACK_TYPE_STYLE,
  Notice,
  PortalHeader,
  TYPE_STYLES,
  TypeBadge,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { MessagesTab } from "./Messaging";
import { DepartmentGradesView } from "./ProgresGrades";
import AuditJournal from "./AuditJournal";
import { WishReviewSection } from "./WishesPanels";
import { ExamsSection, PilotageView } from "./ReportsPanels";
import { DEFAULT_TIME_GRID, frShortDate, generateTimeSlots, normalizeTimeGrid, validateTimeGrid } from "./analytics";

const DEPT_TABS = [
  { id: "edt", label: "EDT", icon: CalendarDays },
  { id: "salles", label: "Salles & Années", shortLabel: "Salles", icon: Building2 },
  { id: "demandes", label: "Demandes", icon: ClipboardCheck },
  { id: "pilotage", label: "Rapports & Stats", shortLabel: "Rapports", icon: BarChart3 },
  { id: "notes", label: "Notes PROGRES", shortLabel: "Notes", icon: GraduationCap },
  { id: "messages", label: "Messages", icon: Mail },
  { id: "profil", label: "Profil", icon: UserRound },
];

function DepartmentInfoStrip({
  user,
  pendingJustifs,
  pendingMakeups,
  pendingSuggested,
  alertsCount,
}) {
  return (
    <section
      aria-label="Informations département"
      className="border-b border-slate-200 bg-white"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white"
            >
              N1
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-night sm:text-sm">
                Chef de Département • {(user?.department ?? "Département Informatique").replace(/^Département (d')?/, "")}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {user?.name ?? "Pr. Karim Mansouri"} · N1
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              {`${pendingJustifs} ${pendingJustifs > 1 ? "justificatifs" : "justificatif"}`}
            </span>
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              {`${pendingMakeups} ${pendingMakeups > 1 ? "rattrapages" : "rattrapage"}`}
            </span>
            {pendingSuggested > 0 && (
              <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[10px] font-semibold text-brand-700">
                {pendingSuggested} EDT suggéré{pendingSuggested > 1 ? "s" : ""}
              </span>
            )}
            <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
              {`${alertsCount} ${alertsCount > 1 ? "alertes absence" : "alerte absence"}`}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

const LEVEL_CODE_BY_NAME = {
  "Licence 1": "L1",
  "Licence 2": "L2",
  "Licence 3": "L3",
  "Master 1": "M1",
  "Master 2": "M2",
};

function levelCode(levelName) {
  if (LEVEL_CODE_BY_NAME[levelName]) return LEVEL_CODE_BY_NAME[levelName];
  const digits = levelName.match(/\d+/);
  const prefix = levelName.trim().charAt(0).toUpperCase();
  return digits ? `${prefix}${digits[0]}` : prefix;
}

function LevelStatusPill({ published }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold ${
        published
          ? "bg-[#DCFCE7] text-[#166534]"
          : "bg-[#FEF3C7] text-[#92400E]"
      }`}
    >
      {published ? "Publié" : "Brouillon"}
    </span>
  );
}

function LevelSelectionView({ levels, sessions, edtLevelStatus, onSelect }) {
  return (
    <>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Module M1 · Workflow W1
          </p>
          <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
            Emploi du temps — Département
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            {"Sélectionnez un niveau pour préparer, vérifier et publier son emploi du temps."}{" "}
            {timeGridSummary()}
          </p>
        </div>

        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600">
          <Layers aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          {levels.length} niveaux
        </span>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {levels.map((level) => {
          const levelSessions = sessions.filter(
            (item) => item.promo === level.name,
          );
          const isPublished = edtLevelStatus[level.id] === "publie";

          return (
            <button
              key={level.id}
              type="button"
              onClick={() => onSelect(level.id)}
              className="group flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 text-start transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-brand px-2 text-[11px] font-semibold tracking-wide text-white">
                  {levelCode(level.name)}
                </span>
                <LevelStatusPill published={isPublished} />
              </div>

              <p className="mt-3 text-sm font-semibold text-night">
                {level.name}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {level.groups.length} groupe
                {level.groups.length > 1 ? "s" : ""} · {levelSessions.length}{" "}
                séance{levelSessions.length > 1 ? "s" : ""} planifiée
                {levelSessions.length > 1 ? "s" : ""}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {level.groups.map((group) => (
                  <span
                    key={group}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                  >
                    {group}
                  </span>
                ))}
              </div>

              <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-semibold text-accent">
                Ouvrir l'EDT
                <span aria-hidden="true">→</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function EditableSessionCard({ session, locked, onEdit, onDelete }) {
  const styles = TYPE_STYLES[session.type] ?? FALLBACK_TYPE_STYLE;

  return (
    <article
      className={`rounded-md border border-slate-200 border-s-4 bg-white p-2 ${styles.accent}`}
    >
      <button
        type="button"
        onClick={() => onEdit(session)}
        disabled={locked}
        className="block w-full text-start disabled:cursor-default"
        aria-label={`Modifier ${session.module} — ${session.group}`}
      >
        <div className="flex items-start justify-between gap-1">
          <p className="text-[11px] font-semibold leading-snug text-night">
            {session.module}
          </p>
          <TypeBadge type={session.type} />
        </div>
        <p className="mt-1 text-[10px] text-slate-600">
          {session.group} · {session.room}
        </p>
        <p className="mt-0.5 truncate text-[10px] text-slate-500">
          {session.teacher}
        </p>
      </button>

      {!locked && (
        <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-slate-100 pt-1.5">
          <button
            type="button"
            onClick={() => onEdit(session)}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent hover:underline"
          >
            <Pencil aria-hidden="true" className="h-3 w-3" strokeWidth={1.8} />
            Modifier
          </button>
          <button
            type="button"
            onClick={() => onDelete(session.id)}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#991B1B] hover:underline"
          >
            <Trash2 aria-hidden="true" className="h-3 w-3" strokeWidth={1.8} />
            Supprimer
          </button>
        </div>
      )}
    </article>
  );
}

function SessionEditorModal({
  editor,
  level,
  draftSessions,
  onClose,
  onSave,
  onDelete,
}) {
  const { rooms, sessions, fetchRoomAvailability } = useAppData();
  const isEdit = editor.mode === "edit";
  const base = editor.session ?? {};
  const moduleOptions =
    level.modules && level.modules.length > 0
      ? level.modules
      : MODULES.map((item) => item.name);
  const availableModules = [
    ...new Set([...(base.module ? [base.module] : []), ...moduleOptions]),
  ];

  const [moduleName, setModuleName] = useState(
    base.module ?? availableModules[0] ?? MODULES[0].name,
  );
  const [type, setType] = useState(base.type ?? "TD");
  const [group, setGroup] = useState(
    base.group ?? level.groups[0] ?? "Groupe 1",
  );
  const [teacher, setTeacher] = useState(base.teacher ?? TEACHERS[0]);
  const [room, setRoom] = useState(
    base.room ??
      rooms.find((item) => item.status !== "maintenance")?.code ??
      "Salle B-04",
  );
  const [error, setError] = useState(null);
  const [day, setDay] = useState(base.day ?? editor.day ?? DAYS[0].id);
  const [slot, setSlot] = useState(base.slot ?? editor.slot ?? "08:00");
  const [availability, setAvailability] = useState(null);
  const slotOptions = TIME_SLOTS.filter((item) => !item.isBreak);

  // Disponibilité en direct de chaque salle sur (jour, créneau), réévaluée à chaque changement.
  useEffect(() => {
    let alive = true;
    const others = sessions.filter((item) => item.promo !== level.name);
    fetchRoomAvailability({ day, slot, excludeId: base.id ?? null, localSessions: [...others, ...draftSessions] }).then((list) => {
      if (!alive) return;
      // Le serveur ignore les brouillons non enregistrés du niveau : on les réapplique.
      const draftOccupant = (code) =>
        draftSessions.find((item) => item.id !== base.id && item.day === day && item.slot === slot && item.room === code) ?? null;
      setAvailability(
        list.map((item) => {
          if (item.status === "maintenance") return item;
          const fromServerSameLevel = item.status === "occupied" && item.occupiedBy?.promo === level.name;
          const draft = draftOccupant(item.code);
          if (draft) {
            return { ...item, status: "occupied", occupiedBy: { module: draft.module, promo: draft.promo ?? level.name, teacher: draft.teacher, group: draft.group } };
          }
          return fromServerSameLevel ? { ...item, status: "available", occupiedBy: null } : item;
        }),
      );
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, slot, draftSessions, sessions.length]);

  const roomList = availability ?? rooms.map((item) => ({ ...item, status: item.status === "maintenance" ? "maintenance" : "available" }));
  const selectedRoom = roomList.find((item) => item.code === room) ?? null;
  const roomStatusLabel = (item) =>
    item.status === "maintenance"
      ? "Maintenance R13"
      : item.status === "occupied"
        ? `Occupée (${item.occupiedBy?.module ?? "—"} · ${item.occupiedBy?.promo ?? "—"})`
        : "Disponible";
  const sharedWith = (item) => (item?.departments ?? []).filter((dep) => dep !== level.department);

  function handleSubmit(event) {
    event.preventDefault();
    // RG-05 sur toute la faculté : une salle partagée prise par un autre département bloque tout de suite.
    if (selectedRoom?.status === "occupied" && selectedRoom.occupiedBy?.promo !== level.name) {
      setError(
        `Conflit salle (RG-05) : ${room} est déjà occupée par ${selectedRoom.occupiedBy.module} (${[selectedRoom.occupiedBy.promo, selectedRoom.occupiedBy.teacher].filter(Boolean).join(" · ")}) sur ce créneau.`,
      );
      return;
    }

    const candidate = {
      ...base,
      id:
        base.id ??
        `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      module: moduleName,
      type,
      promo: level.name,
      group,
      teacher,
      room,
      day,
      slot,
      status: "brouillon",
    };

    const nextDraft = isEdit
      ? draftSessions.map((item) => (item.id === candidate.id ? candidate : item))
      : [...draftSessions, candidate];

    const res = onSave(nextDraft);

    if (!res.ok) {
      setError(res.error);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-session-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-night/40 p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
              Saisie EDT · Contrôle conflits & R13
            </p>
            <h2
              id="modal-session-title"
              className="mt-1 text-base font-semibold text-night sm:text-lg"
            >
              {isEdit ? "Modifier la séance" : "Ajouter une séance"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {`${dayLabel(day)} · ${slotRangeLabel(slot)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-night"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="modal-day" className={labelClasses}>
                Jour
              </label>
              <select id="modal-day" value={day} onChange={(event) => setDay(event.target.value)} className={inputClasses}>
                {DAYS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="modal-slot" className={labelClasses}>
                Créneau
              </label>
              <select id="modal-slot" value={slot} onChange={(event) => setSlot(event.target.value)} className={inputClasses}>
                {slotOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {`${item.start} – ${item.end}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="modal-module" className={labelClasses}>
                Module
              </label>
              <select
                id="modal-module"
                value={moduleName}
                onChange={(event) => setModuleName(event.target.value)}
                className={inputClasses}
              >
                {availableModules.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="modal-type" className={labelClasses}>
                Type
              </label>
              <select
                id="modal-type"
                value={type}
                onChange={(event) => setType(event.target.value)}
                className={inputClasses}
              >
                {["CM", "TD", "TP"].map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="modal-group" className={labelClasses}>
                Groupe
              </label>
              <select
                id="modal-group"
                value={group}
                onChange={(event) => setGroup(event.target.value)}
                className={inputClasses}
              >
                {level.groups.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="modal-teacher" className={labelClasses}>
                Enseignant
              </label>
              <select
                id="modal-teacher"
                value={teacher}
                onChange={(event) => setTeacher(event.target.value)}
                className={inputClasses}
              >
                {TEACHERS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="modal-room" className={labelClasses}>
                Salle
              </label>
              <select
                id="modal-room"
                value={room}
                onChange={(event) => setRoom(event.target.value)}
                className={inputClasses}
              >
                {roomList.map((item) => (
                  <option key={item.code} value={item.code}>
                    {`${item.code} (${item.type} · ${item.capacity} pl.) — ${roomStatusLabel(item)}`}
                  </option>
                ))}
              </select>
            </div>
            {selectedRoom && (
              <div className="sm:col-span-2" role="status" aria-live="polite">
                {selectedRoom.status === "maintenance" ? (
                  <Notice tone="error">Salle en maintenance R13</Notice>
                ) : selectedRoom.status === "occupied" ? (
                  <Notice tone="error">
                    {`Salle occupée sur ce créneau par ${selectedRoom.occupiedBy?.module ?? "—"} (${[selectedRoom.occupiedBy?.promo, selectedRoom.occupiedBy?.teacher].filter(Boolean).join(" · ")})`}
                  </Notice>
                ) : (
                  <Notice tone="success">
                    {sharedWith(selectedRoom).length > 0
                      ? `Salle disponible sur ce créneau · Partagée avec ${sharedWith(selectedRoom).join(", ")}`
                      : "Salle disponible sur ce créneau"}
                  </Notice>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="mt-4">
              <Notice tone="error">{error}</Notice>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
            <div>
              {isEdit && (
                <button
                  type="button"
                  onClick={() => onDelete(base.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] transition-colors hover:bg-[#FEE2E2]"
                >
                  <Trash2
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.8}
                  />
                  Supprimer
                </button>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className={secondaryButtonClasses}
              >
                Annuler
              </button>
              <button type="submit" className={primaryButtonClasses}>
                <Save
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.8}
                />
                {isEdit ? "Enregistrer la modification" : "Ajouter la séance"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function LevelTimetableEditor({ level, onBack }) {
  const {
    sessions,
    edtLevelStatus,
    w1Timeline,
    saveLevelSessions,
    publishLevelEdt,
    validateLevelSessions,
  } = useAppData();
  const [draftSessions, setDraftSessions] = useState(() =>
    sessions
      .filter((item) => item.promo === level.name)
      .map((item) => ({ ...item })),
  );
  const [filterGroup, setFilterGroup] = useState("Tous les groupes");
  const [selectedDay, setSelectedDay] = useState(DAYS[0].id);
  const [editor, setEditor] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const isLocked = (edtLevelStatus[level.id] ?? "brouillon") === "publie";
  const visibleSessions = draftSessions.filter(
    (item) =>
      filterGroup === "Tous les groupes" || item.group === filterGroup,
  );
  const selectedDayObj = DAYS.find((day) => day.id === selectedDay) ?? DAYS[0];
  const daySessions = visibleSessions
    .filter((item) => item.day === selectedDay)
    .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));

  function openAdd(dayId, slotId) {
    if (isLocked) return;
    setFeedback(null);
    setEditor({
      mode: "add",
      day: dayId,
      slot: slotId,
      session: {
        day: dayId,
        slot: slotId,
        group:
          filterGroup !== "Tous les groupes"
            ? filterGroup
            : level.groups[0] ?? "Groupe 1",
        promo: level.name,
      },
    });
  }

  function openEdit(session) {
    if (isLocked) return;
    setFeedback(null);
    setEditor({ mode: "edit", session });
  }

  function handleModalSave(nextDraft) {
    const res = validateLevelSessions(level.name, nextDraft);
    if (!res.ok) return res;

    const wasEdit = editor?.mode === "edit";
    setDraftSessions(nextDraft);
    setEditor(null);
    setFeedback({
      tone: "success",
      text: wasEdit
        ? "Séance modifiée dans le brouillon. Cliquez sur Enregistrer pour appliquer."
        : "Séance ajoutée au brouillon. Cliquez sur Enregistrer pour appliquer.",
    });
    return { ok: true };
  }

  function handleDelete(sessionId) {
    if (isLocked) return;
    setDraftSessions((current) =>
      current.filter((item) => item.id !== sessionId),
    );
    setEditor(null);
    setFeedback({
      tone: "success",
      text: "Séance supprimée du brouillon. Cliquez sur Enregistrer pour appliquer.",
    });
  }

  function handleSave() {
    if (isLocked) return;
    const res = saveLevelSessions(level.id, level.name, draftSessions);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setFeedback({ tone: "success", text: "Modifications enregistrées" });
  }

  function handlePublish() {
    if (isLocked) return;
    const saved = saveLevelSessions(level.id, level.name, draftSessions);
    if (!saved.ok) {
      setFeedback({ tone: "error", text: saved.error });
      return;
    }
    const published = publishLevelEdt(level.id, level.name);
    if (!published.ok) {
      setFeedback({ tone: "error", text: published.error });
      return;
    }
    setFeedback({
      tone: "success",
      text: `EDT publié et verrouillé — ${level.name} est maintenant disponible pour A1 et A2.`,
    });
  }

  async function handleExport(kind) {
    const query = `?promo=${encodeURIComponent(level.name)}`;
    try {
      if (kind === "pdf") {
        await api.exports.edtPdf(query);
      } else {
        await api.exports.edtIcs(query);
      }
      setFeedback({
        tone: "success",
        text:
          kind === "pdf"
            ? "Export PDF de l'emploi du temps téléchargé."
            : "Export iCalendar (.ics) téléchargé.",
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        text: `Export impossible : ${error.message}`,
      });
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className={`${secondaryButtonClasses} w-fit`}
        >
          <ArrowLeft
            aria-hidden="true"
            className="h-4 w-4"
            strokeWidth={1.8}
          />
          Retour aux niveaux
        </button>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
              Module M1 · Workflow W1
            </p>
            <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
              Emploi du temps — {level.name} ({levelCode(level.name)})
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              {timeGridSummary()}{" "}
              {draftSessions.length} séance
              {draftSessions.length > 1 ? "s" : ""} planifiée
              {draftSessions.length > 1 ? "s" : ""} · {level.groups.length}{" "}
              groupe{level.groups.length > 1 ? "s" : ""}.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <LevelStatusPill published={isLocked} />
              <select
                aria-label="Filtrer par groupe"
                value={filterGroup}
                onChange={(event) => setFilterGroup(event.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
              >
                <option value="Tous les groupes">Tous les groupes</option>
                {level.groups.map((group) => (
                  <option key={group} value={group}>
                    {group}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleExport("pdf")}
                className={secondaryButtonClasses}
              >
                <Download
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.8}
                />
                PDF
              </button>
              <button
                type="button"
                onClick={() => handleExport("ics")}
                className={secondaryButtonClasses}
              >
                <CalendarPlus
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.8}
                />
                .ics
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isLocked}
                className={secondaryButtonClasses}
              >
                <Save
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.8}
                />
                Enregistrer
              </button>
              <button
                type="button"
                onClick={handlePublish}
                disabled={isLocked}
                className={primaryButtonClasses}
              >
                {isLocked ? (
                  <>
                    <Lock
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={1.8}
                    />
                    EDT Publié & Verrouillé
                  </>
                ) : (
                  <>
                    <CheckCircle2
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={1.8}
                    />
                    Publier l'EDT
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="mt-4">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <section
        aria-labelledby="w1-timeline-title"
        className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="w1-timeline-title"
            className="inline-flex items-center gap-2 text-sm font-semibold text-night"
          >
            <CalendarDays
              aria-hidden="true"
              className="h-4 w-4 text-accent"
              strokeWidth={1.8}
            />
            Workflow W1 — Cycle de publication
          </h2>
          <span className="text-[11px] text-slate-500">
            Horodatage automatique
          </span>
        </div>
        <ol className="mt-3 grid gap-4 sm:grid-cols-3">
          {w1Timeline.map((step) => (
            <li
              key={step.id}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3"
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    step.status === "done"
                      ? "bg-[#16A34A]"
                      : step.status === "current"
                        ? "bg-accent"
                        : "bg-slate-300"
                  }`}
                />
                <p className="text-xs font-semibold text-night">{step.label}</p>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                {step.step}
              </p>
              <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                {step.timestamp}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {isLocked && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2.5 text-xs leading-relaxed text-[#166534]">
          <Lock
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={1.8}
          />
          <span>
            EDT publié et verrouillé pour ce niveau. Toute modification doit
            passer par une demande de rattrapage.
          </span>
        </div>
      )}

      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 bg-white lg:block">
        <table className="w-full min-w-[980px] table-fixed border-collapse text-start">
          <colgroup>
            <col className="w-[104px]" />
            {DAYS.map((day) => (
              <col key={day.id} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-slate-50">
              <th
                scope="col"
                className="border-b border-e border-slate-200 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500"
              >
                Horaire
              </th>
              {DAYS.map((day) => (
                <th
                  key={day.id}
                  scope="col"
                  className="border-b border-e border-slate-200 px-3 py-2.5 text-xs font-semibold text-night last:border-e-0"
                >
                  {day.label}{" "}
                  <span className="font-normal text-slate-500">
                    {day.numeric}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {TIME_SLOTS.map((slot) =>
              slot.isBreak ? (
                <tr key={slot.id} className="bg-[#F1F5F9]">
                  <th
                    scope="row"
                    className="border-t border-e border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600"
                  >
                    {slot.start} – {slot.end}
                  </th>
                  <td
                    colSpan={DAYS.length}
                    className="border-t border-slate-200 px-3 py-2 text-center"
                  >
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
                      <Coffee className="h-3.5 w-3.5" strokeWidth={1.8} />
                      Pause
                    </span>
                  </td>
                </tr>
              ) : (
                <tr key={slot.id}>
                  <th
                    scope="row"
                    className="border-t border-e border-slate-200 bg-slate-50 px-3 py-2.5 align-top text-[11px] font-medium text-slate-600"
                  >
                    {slot.start} – {slot.end}
                  </th>
                  {DAYS.map((day) => {
                    const cellSessions = visibleSessions.filter(
                      (item) => item.day === day.id && item.slot === slot.id,
                    );

                    return (
                      <td
                        key={`${day.id}-${slot.id}`}
                        className="border-t border-e border-slate-200 p-1.5 align-top last:border-e-0"
                      >
                        {cellSessions.length > 0 ? (
                          <div className="space-y-1.5">
                            {cellSessions.map((session) => (
                              <EditableSessionCard
                                key={session.id}
                                session={session}
                                locked={isLocked}
                                onEdit={openEdit}
                                onDelete={handleDelete}
                              />
                            ))}
                          </div>
                        ) : !isLocked ? (
                          <button
                            type="button"
                            onClick={() => openAdd(day.id, slot.id)}
                            className="flex min-h-[56px] w-full items-center justify-center gap-1 rounded-md border border-dashed border-slate-200 text-[10px] font-medium text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-night"
                          >
                            <Plus
                              aria-hidden="true"
                              className="h-3 w-3"
                              strokeWidth={1.8}
                            />
                            Ajouter
                          </button>
                        ) : (
                          <div className="flex min-h-[56px] items-center justify-center text-[10px] text-slate-400">
                            Libre
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 lg:hidden">
        <div
          role="group"
          aria-label="Sélection du jour"
          className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-white p-1"
        >
          {DAYS.map((day) => (
            <button
              key={day.id}
              type="button"
              onClick={() => setSelectedDay(day.id)}
              aria-pressed={selectedDay === day.id}
              className={`rounded-lg px-1 py-2 text-[11px] font-medium ${
                selectedDay === day.id
                  ? "bg-brand text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {day.short}
            </button>
          ))}
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-xs font-semibold text-night">
              {selectedDayObj.label} {selectedDayObj.numeric} {selectedDayObj.monthShort}
            </p>
            <span className="text-[11px] text-slate-500">
              {daySessions.length} séance{daySessions.length > 1 ? "s" : ""}
            </span>
          </div>

          {TIME_SLOTS.map((slot) =>
            slot.isBreak ? (
              <div
                key={slot.id}
                className="flex items-center justify-between border-t border-slate-200 bg-[#F1F5F9] px-3 py-2.5"
              >
                <span className="text-[11px] font-semibold text-slate-600">
                  {slot.start} – {slot.end}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
                  <Coffee className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Pause
                </span>
              </div>
            ) : (
              <div
                key={slot.id}
                className="flex gap-3 border-t border-slate-200 px-3 py-3 first:border-t-0"
              >
                <div className="w-12 shrink-0 text-[11px]">
                  <p className="font-semibold text-night">{slot.start}</p>
                  <p className="text-slate-500">{slot.end}</p>
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {daySessions.filter((item) => item.slot === slot.id).length >
                  0 ? (
                    daySessions
                      .filter((item) => item.slot === slot.id)
                      .map((session) => (
                        <EditableSessionCard
                          key={session.id}
                          session={session}
                          locked={isLocked}
                          onEdit={openEdit}
                          onDelete={handleDelete}
                        />
                      ))
                  ) : !isLocked ? (
                    <button
                      type="button"
                      onClick={() => openAdd(selectedDay, slot.id)}
                      className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-slate-200 px-2 py-2 text-[11px] font-medium text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-night"
                    >
                      <Plus
                        aria-hidden="true"
                        className="h-3 w-3"
                        strokeWidth={1.8}
                      />
                      Ajouter une séance
                    </button>
                  ) : (
                    <p className="text-[11px] text-slate-400">Libre</p>
                  )}
                </div>
              </div>
            ),
          )}
        </div>
      </div>

      {editor && (
        <SessionEditorModal
          editor={editor}
          level={level}
          draftSessions={draftSessions}
          onClose={() => setEditor(null)}
          onSave={handleModalSave}
          onDelete={handleDelete}
        />
      )}
    </>
  );
}

function DepartmentEdtTab() {
  const { sessions, academicLevels, edtLevelStatus } = useAppData();
  const [selectedLevelId, setSelectedLevelId] = useState(null);
  const selectedLevel =
    academicLevels.find((level) => level.id === selectedLevelId) ?? null;

  if (selectedLevel) {
    return (
      <LevelTimetableEditor
        key={selectedLevel.id}
        level={selectedLevel}
        onBack={() => setSelectedLevelId(null)}
      />
    );
  }

  return (
    <LevelSelectionView
      levels={academicLevels}
      sessions={sessions}
      edtLevelStatus={edtLevelStatus}
      onSelect={setSelectedLevelId}
    />
  );
}

function DepartmentSettingsPanel() {
  const { deptSettings, updateDeptSettings } = useAppData();
  const [threshold, setThreshold] = useState(deptSettings.absenceThreshold ?? 5);
  const [countCm, setCountCm] = useState(Boolean(deptSettings.countCmAbsences));
  const [pondTD, setPondTD] = useState(deptSettings.pondTD ?? 0.75);
  const [pondTP, setPondTP] = useState(deptSettings.pondTP ?? 0.5);
  const [referenceLoad, setReferenceLoad] = useState(deptSettings.referenceLoad ?? 9);
  const [moduleFlags, setModuleFlags] = useState(() =>
    Object.fromEntries(
      (deptSettings.modules ?? []).map((m) => [m.id, m.countsAbsences !== false]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    setThreshold(deptSettings.absenceThreshold ?? 5);
    setCountCm(Boolean(deptSettings.countCmAbsences));
    setPondTD(deptSettings.pondTD ?? 0.75);
    setPondTP(deptSettings.pondTP ?? 0.5);
    setReferenceLoad(deptSettings.referenceLoad ?? 9);
    setModuleFlags(
      Object.fromEntries(
        (deptSettings.modules ?? []).map((m) => [m.id, m.countsAbsences !== false]),
      ),
    );
  }, [deptSettings]);

  async function handleSave(event) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    const res = await updateDeptSettings({
      absenceThreshold: Number(threshold),
      countCmAbsences: countCm,
      pondTD: Number(pondTD),
      pondTP: Number(pondTP),
      referenceLoad: Number(referenceLoad),
      modules: moduleFlags,
    });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setFeedback({
      tone: "success",
      text: "Paramètres P-00 enregistrés sur le serveur — seuils, compteurs et pondérations recalculés.",
    });
  }

  const modules = deptSettings.modules ?? [];

  return (
    <form
      onSubmit={handleSave}
      className="mt-6 space-y-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div>
        <h2 className="text-base font-semibold text-night">
          Paramétrage du département (P-00)
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          {deptSettings.department} · Ces règles sont persistées côté serveur
          (RG-11, RG-12, RG-15, RG-18) et recalculent immédiatement les alertes.
        </p>
      </div>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="p00-threshold" className={labelClasses}>
            Seuil d'absences (RG-12)
          </label>
          <input
            id="p00-threshold"
            type="number"
            min={1}
            max={20}
            step={1}
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className={inputClasses}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            5 par défaut · préavis au seuil, alerte au-delà.
          </p>
        </div>

        <div>
          <label htmlFor="p00-pond-td" className={labelClasses}>
            Pondération TD (RG-15)
          </label>
          <input
            id="p00-pond-td"
            type="number"
            min={0.1}
            max={5}
            step={0.05}
            value={pondTD}
            onChange={(e) => setPondTD(e.target.value)}
            className={inputClasses}
          />
        </div>

        <div>
          <label htmlFor="p00-pond-tp" className={labelClasses}>
            Pondération TP (RG-15)
          </label>
          <input
            id="p00-pond-tp"
            type="number"
            min={0.1}
            max={5}
            step={0.05}
            value={pondTP}
            onChange={(e) => setPondTP(e.target.value)}
            className={inputClasses}
          />
        </div>

        <div>
          <label htmlFor="p00-ref-load" className={labelClasses}>
            Charge de référence (h/sem.)
          </label>
          <input
            id="p00-ref-load"
            type="number"
            min={1}
            max={40}
            step={0.5}
            value={referenceLoad}
            onChange={(e) => setReferenceLoad(e.target.value)}
            className={inputClasses}
          />
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-night">
          <input
            type="checkbox"
            checked={countCm}
            onChange={(e) => setCountCm(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-focus"
          />
          <span>
            <span className="font-semibold">Compter les absences en CM (RG-11)</span>
            <span className="mt-0.5 block text-xs text-slate-500">
              Non cochée par défaut : seuls les TD et TP entrent dans le seuil
              d'absentéisme.
            </span>
          </span>
        </label>
      </div>

      <div>
        <p className={labelClasses}>Matières comptées dans le seuil (RG-11)</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((mod) => (
            <label
              key={mod.id}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-night hover:bg-slate-50"
            >
              <span className="min-w-0 truncate">
                <span className="font-semibold">{mod.name}</span>
                <span className="ms-1 text-[10px] text-slate-500">
                  ({mod.promo})
                </span>
              </span>
              <input
                type="checkbox"
                checked={moduleFlags[mod.id] !== false}
                onChange={(e) =>
                  setModuleFlags((curr) => ({
                    ...curr,
                    [mod.id]: e.target.checked,
                  }))
                }
                className="h-4 w-4 shrink-0 rounded border-slate-300 text-brand focus:ring-focus"
              />
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <span className="text-[11px] text-slate-500">
          {deptSettings.updatedBy
            ? `Dernière modification : ${deptSettings.updatedBy}`
            : "Valeurs enregistrées côté serveur"}
        </span>
        <button
          type="submit"
          disabled={saving}
          className={primaryButtonClasses}
        >
          {saving ? "Enregistrement…" : "Enregistrer les paramètres"}
        </button>
      </div>
    </form>
  );
}

/* RG-02 : grille horaire des séances et horaire Ramadan (P-00). */
function TimeGridSettings() {
  const { deptSettings, updateDeptSettings } = useAppData();
  const stored = normalizeTimeGrid(deptSettings.timeGrid ?? DEFAULT_TIME_GRID);
  const storedKey = JSON.stringify(stored);
  const [grid, setGrid] = useState(stored);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Réinitialise le formulaire seulement si la grille enregistrée change réellement.
  useEffect(() => {
    setGrid(JSON.parse(storedKey));
  }, [storedKey]);

  const ramadan = grid.mode === "ramadan";
  const draft = {
    ...grid,
    normalDurationMinutes: Number(grid.normalDurationMinutes),
    ramadanDurationMinutes: Number(grid.ramadanDurationMinutes),
    lunchBreak: { ...grid.lunchBreak, durationMinutes: Number(grid.lunchBreak.durationMinutes) },
  };
  const invalid = validateTimeGrid(draft);
  const preview = invalid ? [] : generateTimeSlots(draft);
  const teaching = preview.filter((slot) => !slot.isBreak).length;
  const dirty = JSON.stringify(draft) !== storedKey;
  const set = (patch) => setGrid((current) => ({ ...current, ...patch }));
  const setLunch = (patch) => setGrid((current) => ({ ...current, lunchBreak: { ...current.lunchBreak, ...patch } }));

  async function handleSave(event) {
    event.preventDefault();
    if (invalid) return;
    setSaving(true);
    setFeedback(null);
    const res = await updateDeptSettings({ timeGrid: draft });
    setSaving(false);
    setFeedback(
      res.ok
        ? {
            tone: "success",
            text: ramadan
              ? "Horaire Ramadan appliqué : l'EDT de tout le département suit la nouvelle grille."
              : "Grille horaire enregistrée : l'EDT de tout le département suit la nouvelle grille.",
          }
        : { tone: "error", text: res.error },
    );
  }

  const modeButton = (value, title, hint) => (
    <button
      type="button"
      aria-pressed={grid.mode === value}
      onClick={() => set({ mode: value })}
      className={`flex-1 rounded-md px-3 py-2 text-start transition-colors ${
        grid.mode === value ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className="block text-xs font-semibold">{title}</span>
      <span className={`block text-[10px] ${grid.mode === value ? "text-white/90" : "text-slate-500"}`}>{hint}</span>
    </button>
  );

  return (
    <form onSubmit={handleSave} aria-labelledby="timegrid-title" className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div>
        <h2 id="timegrid-title" className="text-base font-semibold text-night">
          Grille horaire des séances & Horaire Ramadan (RG-02)
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Les séances gardent leur place dans la journée : changer la durée ou passer en horaire Ramadan met à jour les heures de tout l'EDT du département (étudiants, enseignants, chef).
        </p>
      </div>

      <div role="group" aria-label="Mode d'horaire" className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-1 sm:flex-row">
        {modeButton("normal", "Horaire Normal", "1h30 par défaut + pause déjeuner")}
        {modeButton("ramadan", "Horaire Ramadan", "1h15 · sans pause déjeuner")}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="tg-start" className={labelClasses}>
            Heure de début
          </label>
          <input id="tg-start" type="time" value={grid.dayStart} onChange={(e) => set({ dayStart: e.target.value })} className={inputClasses} />
        </div>
        <div>
          <label htmlFor="tg-end" className={labelClasses}>
            Heure de fin
          </label>
          <input id="tg-end" type="time" value={grid.dayEnd} onChange={(e) => set({ dayEnd: e.target.value })} className={inputClasses} />
        </div>
        <div>
          <label htmlFor="tg-duration" className={labelClasses}>
            Durée des séances (minutes)
          </label>
          <input
            id="tg-duration"
            type="number"
            min={45}
            max={ramadan ? 120 : 180}
            step={5}
            value={ramadan ? grid.ramadanDurationMinutes : grid.normalDurationMinutes}
            onChange={(e) => set(ramadan ? { ramadanDurationMinutes: e.target.value } : { normalDurationMinutes: e.target.value })}
            className={inputClasses}
          />
        </div>
      </div>

      {ramadan ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">Sans pause déjeuner en mode Ramadan</p>
      ) : (
        <fieldset className="rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-semibold text-night">Pause déjeuner</legend>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={grid.lunchBreak.enabled} onChange={(e) => setLunch({ enabled: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-focus" />
            Activer la pause déjeuner
          </label>
          {grid.lunchBreak.enabled && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="tg-lunch-start" className={labelClasses}>
                  Début de la pause
                </label>
                <input id="tg-lunch-start" type="time" value={grid.lunchBreak.start} onChange={(e) => setLunch({ start: e.target.value })} className={inputClasses} />
              </div>
              <div>
                <label htmlFor="tg-lunch-duration" className={labelClasses}>
                  Durée de la pause (minutes)
                </label>
                <input
                  id="tg-lunch-duration"
                  type="number"
                  min={10}
                  max={120}
                  step={5}
                  value={grid.lunchBreak.durationMinutes}
                  onChange={(e) => setLunch({ durationMinutes: e.target.value })}
                  className={inputClasses}
                />
              </div>
            </div>
          )}
        </fieldset>
      )}

      <div>
        <p className="text-xs font-semibold text-night">{`Aperçu de la grille (${teaching} séance(s) par jour)`}</p>
        {invalid ? (
          <div className="mt-2">
            <Notice tone="error">{invalid}</Notice>
          </div>
        ) : (
          <ol className="mt-2 flex flex-wrap gap-1.5">
            {preview.map((slot) => (
              <li
                key={`${slot.id}-${slot.start}`}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                  slot.isBreak ? "border-slate-200 bg-slate-100 text-slate-600" : "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
                }`}
              >
                {slot.isBreak ? `${slot.start} – ${slot.end} · Pause` : `${slot.start} – ${slot.end}`}
              </li>
            ))}
          </ol>
        )}
      </div>

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <p className="text-[11px] text-slate-500">
          {stored.mode === "ramadan" ? "Grille active : Horaire Ramadan" : "Grille active : Horaire Normal"}
        </p>
        <button type="submit" disabled={saving || Boolean(invalid) || !dirty} className={primaryButtonClasses}>
          <Save aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Enregistrer la grille horaire
        </button>
      </div>
    </form>
  );
}

function DepartmentSallesTab() {
  const {
    rooms,
    academicLevels,
    toggleRoomStatus,
    addGroupToLevel,
    addAcademicLevel,
  } = useAppData();
  const [subTab, setSubTab] = useState("salles");
  const [selectedLevelId, setSelectedLevelId] = useState(
    academicLevels[0]?.id ?? "",
  );
  const [newGroup, setNewGroup] = useState("");
  const [newLevel, setNewLevel] = useState("");
  const [feedback, setFeedback] = useState(null);

  function handleAddGroup(event) {
    event.preventDefault();
    const res = addGroupToLevel(selectedLevelId, newGroup);
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setNewGroup("");
    setFeedback({ tone: "success", text: "Groupe ajouté au niveau sélectionné." });
  }

  function handleAddLevel(event) {
    event.preventDefault();
    const res = addAcademicLevel(newLevel, "Groupe 1");
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setNewLevel("");
    setFeedback({ tone: "success", text: "Nouvelle année / niveau ajouté." });
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Référentiels R13 & Pédagogie
          </p>
          <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
            Salles & Années
          </h1>
        </div>

        <div
          role="group"
          aria-label="Sous-onglets Salles et Années"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
        >
          <button
            type="button"
            onClick={() => setSubTab("salles")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === "salles"
                ? "bg-brand text-white"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Salles
          </button>
          <button
            type="button"
            onClick={() => setSubTab("annees")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === "annees"
                ? "bg-brand text-white"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Années & Groupes
          </button>
          <button
            type="button"
            onClick={() => setSubTab("parametres")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === "parametres"
                ? "bg-brand text-white"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Paramètres (P-00)
          </button>
        </div>
      </div>

      {subTab === "parametres" ? (
        <>
          <DepartmentSettingsPanel />
          <TimeGridSettings />
        </>
      ) : subTab === "salles" ? (
        <section aria-labelledby="r13-list-title" className="mt-6">
          <h2 id="r13-list-title" className="text-base font-semibold text-night">
            {`Salles attribuées par le Doyen (${rooms.length})`}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Seules les salles attribuées à votre département par le Doyen peuvent être programmées. Une salle partagée est aussi utilisée par d'autres départements : les conflits sont contrôlés sur toute la faculté (RG-05).
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => {
              const isMaint = room.status === "maintenance";
              const roomDeps = roomDepartmentsOf(room);
              return (
                <article
                  key={room.code}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-night">
                        {room.code}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {room.type} · {room.capacity} places · {room.building}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                        isMaint
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "bg-[#DCFCE7] text-[#166534]"
                      }`}
                    >
                      {isMaint ? "Maintenance R13" : "Disponible"}
                    </span>
                  </div>
                  {roomDeps.length > 1 && (
                    <p className="mt-2">
                      <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
                        {`Partagée (${roomDeps.map((dep) => dep.replace(/^Département (d')?/, "")).join(", ")})`}
                      </span>
                    </p>
                  )}

                  {room.note && isMaint && (
                    <p className="mt-2 text-[11px] text-[#991B1B]">{room.note}</p>
                  )}

                  <div className="mt-4 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => toggleRoomStatus(room.code)}
                      className={secondaryButtonClasses}
                    >
                      <Wrench className="h-3.5 w-3.5" strokeWidth={1.8} />
                      {isMaint ? "Marquer Disponible" : "Mettre en Maintenance"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <form
              onSubmit={handleAddGroup}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-night">
                <Users className="h-4 w-4 text-accent" strokeWidth={1.8} />
                Ajouter un groupe
              </h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="lvl-select" className={labelClasses}>
                    Niveau
                  </label>
                  <select
                    id="lvl-select"
                    value={selectedLevelId}
                    onChange={(e) => setSelectedLevelId(e.target.value)}
                    className={inputClasses}
                  >
                    {academicLevels.map((lvl) => (
                      <option key={lvl.id} value={lvl.id}>
                        {lvl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-group-name" className={labelClasses}>
                    Nom du groupe
                  </label>
                  <input
                    id="new-group-name"
                    type="text"
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value)}
                    placeholder="Ex. : Groupe 4"
                    className={inputClasses}
                  />
                </div>
                <button type="submit" className={primaryButtonClasses}>
                  <Plus className="h-4 w-4" strokeWidth={1.8} />
                  Ajouter le groupe
                </button>
              </div>
            </form>

            <form
              onSubmit={handleAddLevel}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-night">
                <Layers className="h-4 w-4 text-accent" strokeWidth={1.8} />
                Ajouter un niveau
              </h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="new-level-name" className={labelClasses}>
                    Intitulé du niveau
                  </label>
                  <input
                    id="new-level-name"
                    type="text"
                    value={newLevel}
                    onChange={(e) => setNewLevel(e.target.value)}
                    placeholder="Ex. : Doctorat 1"
                    className={inputClasses}
                  />
                </div>
                <button type="submit" className={primaryButtonClasses}>
                  <Plus className="h-4 w-4" strokeWidth={1.8} />
                  Ajouter le niveau
                </button>
              </div>
            </form>
          </div>

          {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {academicLevels.map((lvl) => (
              <article
                key={lvl.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <h3 className="text-sm font-semibold text-night">{lvl.name}</h3>
                <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Groupes ({lvl.groups.length})
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {lvl.groups.map((g) => (
                    <span
                      key={g}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-night"
                    >
                      {g}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Modules
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {lvl.modules.join(" · ")}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function DepartmentDemandesTab({ user }) {
  const {
    absenceRecords,
    reviewJustificatif,
    makeupRequests,
    reviewMakeupRequest,
    getRoomAvailabilityForSlot,
    suggestedEdts,
    confirmSuggestedEdtReception,
    evaluateSuggestedEdt,
    applySuggestedEdt,
    absenceThreshold,
    flaggedStudents,
    exclusions,
    proposeExclusion,
  } = useAppData();

  const [justifReasons, setJustifReasons] = useState({});
  const [makeupRooms, setMakeupRooms] = useState({});
  const [makeupNotes, setMakeupNotes] = useState({});
  const [suggestedRooms, setSuggestedRooms] = useState({});
  const [suggestedNotes, setSuggestedNotes] = useState({});
  const [excReasons, setExcReasons] = useState({});
  const [feedback, setFeedback] = useState(null);

  const submittedJustifs = absenceRecords.filter(
    (item) => item.justificatif !== null,
  );

  function handleJustifDecision(record, decision) {
    const reason = justifReasons[record.id] ?? "";
    if (decision === "reject" && reason.trim().length < 4) {
      setFeedback({
        tone: "error",
        text: "Veuillez préciser un motif de refus (au moins 4 caractères).",
      });
      return;
    }

    reviewJustificatif({
      absenceId: record.id,
      decision,
      reason:
        decision === "accept"
          ? reason || "Justificatif validé par N1."
          : reason,
      reviewer: user?.name ?? "Chef de département (N1)",
    });
    setFeedback({
      tone: "success",
      text:
        decision === "accept"
          ? `Justificatif de ${record.studentName} accepté — compteur d'absences étudiant mis à jour.`
          : `Justificatif de ${record.studentName} refusé.`,
    });
  }

  function handleMakeup(req, decision, defaultRoom = "") {
    const chosenRoom = makeupRooms[req.id] ?? defaultRoom;
    const note = makeupNotes[req.id] ?? "";
    const res = reviewMakeupRequest(req.id, decision, {
      assignedRoom: chosenRoom,
      note,
    });
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setFeedback({
      tone: "success",
      text:
        decision === "approve"
          ? `Rattrapage confirmé — salle ${chosenRoom} attribuée et ajoutée à l'EDT.`
          : decision === "no_room"
            ? `Enseignant notifié : aucune salle disponible sur ce créneau (${dayLabel(req.day)} · ${req.slotLabel ?? req.slot}).`
            : "Demande de rattrapage refusée.",
    });
  }

  function handleApplySuggested(suggestion, decision) {
    const customRooms = suggestedRooms[suggestion.id] ?? {};
    const note = suggestedNotes[suggestion.id] ?? "";
    const res = applySuggestedEdt(suggestion.id, {
      decision,
      note,
      customRooms,
    });
    if (!res.ok) {
      setFeedback({ tone: "error", text: res.error });
      return;
    }
    setFeedback({
      tone: "success",
      text:
        decision === "apply"
          ? `EDT suggéré de ${suggestion.teacher} validé et intégré à l'emploi du temps.`
          : `Proposition d'EDT de ${suggestion.teacher} déclarée non réalisable (enseignant notifié).`,
    });
  }

  function handleProposeExclusion(entry) {
    const already = exclusions.some(
      (item) =>
        item.studentMatricule === entry.studentMatricule &&
        item.module === entry.module,
    );
    if (already) return;

    proposeExclusion({
      studentMatricule: entry.studentMatricule,
      studentName: entry.studentName,
      group: entry.group,
      module: entry.module,
      absenceCount: entry.count,
      reason:
        excReasons[entry.key] ||
        `Seuil de ${absenceThreshold} absences dépassé (${entry.count} absences non justifiées).`,
    });
    setFeedback({
      tone: "success",
      text: `Proposition d'exclusion envoyée à N2 pour ${entry.studentName} (${entry.module}).`,
    });
  }

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Workflows M0 · W2 · W3 · W4
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Demandes & Alertes
        </h1>
      </div>

      {feedback && (
        <div className="mt-4">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      {/* 0. Vœux enseignants & attribution des modules (M0) */}
      <WishReviewSection user={user} />

      {/* 1. Justificatifs (W2) */}
      <section
        aria-labelledby="n1-justifs-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="n1-justifs-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <FileCheck className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Justificatifs (W2)
        </h2>

        {submittedJustifs.length > 0 ? (
          <div className="mt-4 space-y-3">
            {submittedJustifs.map((record) => {
              const isPending = record.status === "en_attente";
              return (
                <article
                  key={record.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-night">
                        {record.studentName} ·{" "}
                        <span className="font-mono text-xs text-slate-500">
                          {record.studentMatricule}
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        {record.module} · {record.group} · {record.date} (
                        {record.slot})
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                        record.status === "justifiee"
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : record.status === "refusee"
                            ? "bg-[#FEE2E2] text-[#991B1B]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      {record.status === "justifiee"
                        ? "Accepté"
                        : record.status === "refusee"
                          ? "Refusé"
                          : "En attente"}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-slate-600">
                    Pièce : {record.justificatif.fileName} —{" "}
                    {record.justificatif.note}
                  </p>

                  {isPending ? (
                    <div className="mt-3 space-y-2.5">
                      <input
                        type="text"
                        value={justifReasons[record.id] ?? ""}
                        onChange={(e) =>
                          setJustifReasons((curr) => ({
                            ...curr,
                            [record.id]: e.target.value,
                          }))
                        }
                        placeholder="Motif (requis en cas de refus)"
                        className={`${inputClasses} mt-0`}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleJustifDecision(record, "accept")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#166534] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                          Accepter
                        </button>
                        <button
                          type="button"
                          onClick={() => handleJustifDecision(record, "reject")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                        >
                          <XCircle className="h-3.5 w-3.5" strokeWidth={1.8} />
                          Refuser
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] text-slate-500">
                      Traité le {record.justificatif.reviewedAt} —{" "}
                      {record.justificatif.reviewReason}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            Aucun justificatif en attente.
          </p>
        )}
      </section>

      {/* 2. Rattrapages (W4) */}
      <section
        aria-labelledby="n1-rattrapages-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="n1-rattrapages-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <CalendarPlus className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Rattrapages (W4) — Salles disponibles par créneau
        </h2>

        <div className="mt-4 space-y-3">
          {makeupRequests.map((req) => {
            const roomStatuses = getRoomAvailabilityForSlot(req.day, req.slot, undefined, req.date);
            const availableRooms = roomStatuses.filter(
              (r) => r.isAvailableAtSlot,
            );
            const selectedRoom =
              makeupRooms[req.id] ?? availableRooms[0]?.code ?? "";
            const roomDisplay = req.assignedRoom ?? req.room;

            return (
              <article
                key={req.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-night">
                      {req.module} · {req.teacher}
                    </p>
                    <TypeBadge type={req.type} />
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      req.status === "approved"
                        ? "bg-[#DCFCE7] text-[#166534]"
                        : req.status === "no_room" || req.status === "rejected"
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {req.status === "approved"
                      ? `Confirmé (${roomDisplay})`
                      : req.status === "no_room"
                        ? "Aucune salle disponible"
                        : req.status === "rejected"
                          ? "Refusé"
                          : "En attente"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {req.promo} · {req.group} · {dayLabel(req.day)} ({req.date}) ·{" "}
                  {req.slotLabel ?? req.slot}
                  {roomDisplay ? ` · Salle ${roomDisplay}` : ""}
                </p>
                <p className="mt-1 text-xs text-slate-600">{req.reason}</p>

                {req.status === "pending" ? (
                  <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold text-night">
                        Disponibilité R13 le {dayLabel(req.day)}
                        {req.date ? ` ${frShortDate(req.date)}` : ""} ·{" "}
                        {req.slotLabel ?? req.slot}
                      </p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          availableRooms.length > 0
                            ? "bg-[#DCFCE7] text-[#166534]"
                            : "bg-[#FEE2E2] text-[#991B1B]"
                        }`}
                      >
                        {availableRooms.length} salle
                        {availableRooms.length > 1 ? "s" : ""} disponible
                        {availableRooms.length > 1 ? "s" : ""}
                      </span>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`rat-room-${req.id}`}
                          className={labelClasses}
                        >
                          Salle à attribuer
                        </label>
                        <select
                          id={`rat-room-${req.id}`}
                          value={selectedRoom}
                          onChange={(e) =>
                            setMakeupRooms((curr) => ({
                              ...curr,
                              [req.id]: e.target.value,
                            }))
                          }
                          disabled={availableRooms.length === 0}
                          className={inputClasses}
                        >
                          {availableRooms.length > 0 ? (
                            roomStatuses.map((r) => (
                              <option
                                key={r.code}
                                value={r.code}
                                disabled={!r.isAvailableAtSlot}
                              >
                                {r.code} ({r.type} · {r.capacity} pl.)
                                {r.status === "maintenance"
                                  ? " — Maintenance R13"
                                  : r.conflictSession
                                    ? ` — Occupée (${r.conflictSession.module})`
                                    : " — Libre"}
                              </option>
                            ))
                          ) : (
                            <option value="">Aucune salle libre sur ce créneau</option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor={`rat-note-${req.id}`}
                          className={labelClasses}
                        >
                          Message pour l'enseignant (optionnel)
                        </label>
                        <input
                          id={`rat-note-${req.id}`}
                          type="text"
                          value={makeupNotes[req.id] ?? ""}
                          onChange={(e) =>
                            setMakeupNotes((curr) => ({
                              ...curr,
                              [req.id]: e.target.value,
                            }))
                          }
                          placeholder="Ex. : Salle attribuée / Proposer un autre créneau"
                          className={inputClasses}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!selectedRoom}
                        onClick={() =>
                          handleMakeup(req, "approve", selectedRoom)
                        }
                        className={primaryButtonClasses}
                      >
                        Confirmer & attribuer la salle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMakeup(req, "no_room")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B] transition-colors hover:opacity-90"
                      >
                        Aucune salle disponible (notifier A2)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMakeup(req, "reject")}
                        className={secondaryButtonClasses}
                      >
                        Refuser
                      </button>
                    </div>
                  </div>
                ) : (
                  req.decisionNote && (
                    <p className="mt-2 text-[11px] text-slate-500">
                      {req.decisionNote}
                      {req.reviewedAt ? ` (${req.reviewedAt})` : ""}
                    </p>
                  )
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. Propositions d'EDT suggéré des enseignants (A2 -> N1) */}
      <section
        aria-labelledby="n1-suggested-edt-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="n1-suggested-edt-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <CalendarDays className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Propositions d'EDT des enseignants ({suggestedEdts.length})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Confirmez la réception des propositions envoyées par les enseignants et
          vérifiez si les créneaux peuvent être intégrés à l'EDT.
        </p>

        {suggestedEdts.length > 0 ? (
          <div className="mt-4 space-y-3">
            {suggestedEdts.map((suggestion) => {
              const customRooms = suggestedRooms[suggestion.id] ?? {};
              const evaluations = evaluateSuggestedEdt(
                suggestion,
                customRooms,
              );
              const allFeasible = evaluations.every((item) => item.ok);
              const isProcessed =
                suggestion.status === "feasible" ||
                suggestion.status === "conflict";

              return (
                <article
                  key={suggestion.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-night">
                        {suggestion.teacher} · {suggestion.department}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Envoyé le {suggestion.createdAt} ·{" "}
                        {suggestion.slots.length} séance
                        {suggestion.slots.length > 1 ? "s" : ""}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                        suggestion.status === "feasible"
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : suggestion.status === "conflict"
                            ? "bg-[#FEE2E2] text-[#991B1B]"
                            : suggestion.status === "received"
                              ? "border border-brand-200 bg-brand-50 text-brand-700"
                              : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      {suggestion.status === "feasible"
                        ? "Validé & intégré"
                        : suggestion.status === "conflict"
                          ? "Non réalisable"
                          : suggestion.status === "received"
                            ? "Réception confirmée"
                            : "À accuser réception"}
                    </span>
                  </div>

                  {suggestion.note && (
                    <p className="mt-2 text-xs text-slate-600">
                      Remarque enseignant : {suggestion.note}
                    </p>
                  )}

                  <div className="mt-3 space-y-2">
                    {suggestion.slots.map((slotItem, idx) => {
                      const evalItem = evaluations[idx];
                      const roomOptions = getRoomAvailabilityForSlot(
                        slotItem.day,
                        slotItem.slot,
                      );
                      return (
                        <div
                          key={slotItem.id}
                          className="rounded-md border border-slate-200 bg-white p-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-night">
                                {slotItem.promo} · {slotItem.group} ·{" "}
                                {slotItem.module} ({slotItem.type})
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                {dayLabel(slotItem.day)} · {slotItem.slotLabel}{" "}
                                · Souhait : {slotItem.preferredRoom}
                              </p>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                evalItem?.ok
                                  ? "bg-[#DCFCE7] text-[#166534]"
                                  : "bg-[#FEE2E2] text-[#991B1B]"
                              }`}
                            >
                              {evalItem?.ok ? "Faisable" : "Conflit / Indispo"}
                            </span>
                          </div>

                          {!isProcessed && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <select
                                aria-label={`Salle pour ${slotItem.module}`}
                                value={evalItem?.assignedRoom ?? ""}
                                onChange={(e) =>
                                  setSuggestedRooms((curr) => ({
                                    ...curr,
                                    [suggestion.id]: {
                                      ...(curr[suggestion.id] ?? {}),
                                      [slotItem.id]: e.target.value,
                                    },
                                  }))
                                }
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-night"
                              >
                                <option value="">Choisir une salle</option>
                                {roomOptions.map((r) => (
                                  <option
                                    key={r.code}
                                    value={r.code}
                                    disabled={!r.isAvailableAtSlot}
                                  >
                                    {r.code}
                                    {r.status === "maintenance"
                                      ? " (Maintenance R13)"
                                      : r.conflictSession
                                        ? ` (Occupée: ${r.conflictSession.module})`
                                        : " (Libre)"}
                                  </option>
                                ))}
                              </select>
                              <span className="text-[11px] text-slate-500">
                                {evalItem?.reason}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!isProcessed ? (
                    <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-3">
                      <input
                        type="text"
                        value={suggestedNotes[suggestion.id] ?? ""}
                        onChange={(e) =>
                          setSuggestedNotes((curr) => ({
                            ...curr,
                            [suggestion.id]: e.target.value,
                          }))
                        }
                        placeholder="Commentaire N1 pour l'enseignant (optionnel)"
                        className={`${inputClasses} mt-0`}
                      />
                      <div className="flex flex-wrap gap-2">
                        {suggestion.status === "sent" && (
                          <button
                            type="button"
                            onClick={() =>
                              confirmSuggestedEdtReception(suggestion.id)
                            }
                            className={secondaryButtonClasses}
                          >
                            <CheckCircle2
                              className="h-4 w-4 text-accent"
                              strokeWidth={1.8}
                            />
                            Confirmer la réception
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!allFeasible}
                          onClick={() =>
                            handleApplySuggested(suggestion, "apply")
                          }
                          className={primaryButtonClasses}
                        >
                          Valider & intégrer à l'EDT
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleApplySuggested(suggestion, "reject")
                          }
                          className={secondaryButtonClasses}
                        >
                          Déclarer non réalisable
                        </button>
                      </div>
                    </div>
                  ) : (
                    suggestion.n1Feedback && (
                      <p className="mt-2 text-[11px] text-slate-600">
                        Décision N1 ({suggestion.reviewedAt}) :{" "}
                        {suggestion.n1Feedback}
                      </p>
                    )
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            Aucune proposition d'EDT reçue des enseignants pour le moment.
          </p>
        )}
      </section>

      {/* 3. Alertes d'absences & Exclusions (W3) */}
      <section
        aria-labelledby="n1-exclusions-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="n1-exclusions-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <ShieldAlert className="h-4 w-4 text-[#991B1B]" strokeWidth={1.8} />
          Alertes d'absences & Exclusions (W3)
        </h2>

        {flaggedStudents.length > 0 ? (
          <div className="mt-4 space-y-3">
            {flaggedStudents.map((entry) => {
              const existingExc = exclusions.find(
                (item) =>
                  item.studentMatricule === entry.studentMatricule &&
                  item.module === entry.module,
              );
              return (
                <article
                  key={entry.key}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-night">
                        {entry.studentName} ·{" "}
                        <span className="font-mono text-xs text-slate-500">
                          {entry.studentMatricule}
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        {entry.module} · {entry.group}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
                      {entry.count} / {absenceThreshold} absences
                    </span>
                  </div>

                  {existingExc ? (
                    <p className="mt-2 text-xs font-medium text-slate-600">
                      Statut W3 :{" "}
                      {existingExc.status === "confirmed"
                        ? "Exclusion confirmée par N2"
                        : existingExc.status === "rejected"
                          ? "Refusée par N2"
                          : "Envoyée à N2"}
                    </p>
                  ) : (
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={excReasons[entry.key] ?? ""}
                        onChange={(e) =>
                          setExcReasons((curr) => ({
                            ...curr,
                            [entry.key]: e.target.value,
                          }))
                        }
                        placeholder="Note pour le Doyen (optionnel)"
                        className={`${inputClasses} mt-0 flex-1`}
                      />
                      <button
                        type="button"
                        onClick={() => handleProposeExclusion(entry)}
                        className={primaryButtonClasses}
                      >
                        Proposer exclusion (envoyer à N2)
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            Aucun étudiant n'a dépassé le seuil de {absenceThreshold} absences.
          </p>
        )}
      </section>
    </>
  );
}

function DepartmentProfileTab({ user, onLogout }) {
  const [transmission, setTransmission] = useState(null);
  const [transmitting, setTransmitting] = useState(false);
  const [idempotencyKey] = useState(
    () => `N1-PROGRES-${Date.now().toString(36).toUpperCase()}`,
  );

  async function handleTransmit() {
    setTransmitting(true);
    try {
      const response = await api.progres.transmit(idempotencyKey);
      setTransmission(response);
    } catch (error) {
      setTransmission({ error: error.message });
    } finally {
      setTransmitting(false);
    }
  }

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Compte Chef de département (N1)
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
              {user?.name ?? "Pr. Karim Mansouri"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Matricule
            </dt>
            <dd className="mt-1 font-mono text-sm text-night">
              {user?.matricule ?? "DEPT-2026-01"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Département
            </dt>
            <dd className="mt-1 text-sm text-night">
              {user?.department ?? "Département Informatique"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Rôle
            </dt>
            <dd className="mt-1 text-sm text-night">Chef de département (N1)</dd>
          </div>
        </dl>
      </section>

      <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Transmission PROGRES — M4
            </p>
            <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600">
              Transmettez les décisions d'exclusion confirmées vers PROGRES. La
              requête est protégée par une clé d'idempotence : un second envoi
              renvoie « Transmis — Idempotent » sans créer de doublon.
            </p>
            {transmission && !transmission.error && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[10px] font-semibold text-[#166534]">
                <CheckCircle2
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  strokeWidth={1.8}
                />
                {transmission.idempotent
                  ? "Transmis — Idempotent"
                  : "Transmis"}
                {typeof transmission.count === "number"
                  ? ` · ${transmission.count} décision(s)`
                  : ""}
              </p>
            )}
            {transmission?.error && (
              <p className="mt-2.5 text-[11px] font-medium text-[#991B1B]">
                {transmission.error}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleTransmit}
            disabled={transmitting}
            className={primaryButtonClasses}
          >
            <ClipboardCheck
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.8}
            />
            {transmitting ? "Transmission…" : "Transmettre à PROGRES"}
          </button>
        </div>
        <p className="mt-3 border-t border-slate-200 pt-3 font-mono text-[10px] text-slate-500">
          Idempotency-Key : {idempotencyKey}
        </p>
      </section>

      <AuditJournal />

      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <p className="text-xs text-slate-600">
          Les notes et relevés relèvent exclusivement de PROGRES (aucune saisie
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

export default function DepartmentDashboard({ user, onLogout }) {
  const {
    absenceRecords,
    flaggedStudents,
    makeupRequests,
    suggestedEdts,
  } = useAppData();
  const [activeTab, setActiveTab] = useState("edt");
  useNotificationNavigation(
    DEPT_TABS.map((tab) => tab.id),
    setActiveTab,
    { emd: "edt", absences: "demandes", rattrapages: "demandes", wishes: "demandes", exclusions: "demandes", home: "edt" },
  );

  const pendingJustifs = absenceRecords.filter(
    (item) => item.status === "en_attente",
  ).length;
  const pendingMakeups = makeupRequests.filter(
    (item) => item.status === "pending",
  ).length;
  const pendingSuggested = suggestedEdts.filter(
    (item) => item.status === "sent" || item.status === "received",
  ).length;

  function goDefault() {
    setActiveTab("edt");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Département (N1)"
        roleLabel="Chef Dép. • N1"
        mobileMeta={(user?.department ?? "Département Informatique").replace(/^Département (d')?/, "")}
        onGoHome={goDefault}
        onLogout={onLogout}
        nav={{ tabs: DEPT_TABS, activeTab: activeTab, onSelect: setActiveTab }}
      />

      <PortalLayout
        tabs={DEPT_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        strip={
          <>
              <DepartmentInfoStrip
                user={user}
                pendingJustifs={pendingJustifs}
                pendingMakeups={pendingMakeups}
                pendingSuggested={pendingSuggested}
                alertsCount={flaggedStudents.length}
              />
          </>
        }
      >
        {activeTab === "edt" && (
          <>
            <DepartmentEdtTab />
            <ExamsSection user={user} />
          </>
        )}
        {activeTab === "pilotage" && <PilotageView user={user} />}
        {activeTab === "salles" && <DepartmentSallesTab />}
        {activeTab === "demandes" && <DepartmentDemandesTab user={user} />}
        {activeTab === "notes" && <DepartmentGradesView user={user} />}
        {activeTab === "messages" && <MessagesTab user={user} />}
        {activeTab === "profil" && (
          <DepartmentProfileTab user={user} onLogout={onLogout} />
        )}
      </PortalLayout>
    </div>
  );
}
