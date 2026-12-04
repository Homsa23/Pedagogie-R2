import { useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  FileCheck,
  GraduationCap,
  LogOut,
  Mail,
  ShieldAlert,
  UserRound,
  XCircle,
} from "lucide-react";
import { dayLabel, useAppData } from "./AppData";
import {
  BottomTabBar,
  Notice,
  PortalHeader,
  TypeBadge,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { MessagesTab } from "./Messaging";
import { DepartmentHome, DepartmentPedagogy } from "./r2/DepartmentR2";
import { DepartmentGradesView } from "./ProgresGrades";
import AuditJournal from "./AuditJournal";

const DEPT_TABS = [
  { id: "tableau", label: "Tableau de bord", shortLabel: "Bord", icon: BarChart3 },
  { id: "pedagogie", label: "Pédagogie", icon: CalendarDays },
  { id: "demandes", label: "Demandes", icon: ClipboardCheck },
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
                Chef de Département • Informatique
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
          Workflows W2 · W3 · W4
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
            const roomStatuses = getRoomAvailabilityForSlot(req.day, req.slot);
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
                        Disponibilité R13 sur {dayLabel(req.day)} ·{" "}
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
  const [activeTab, setActiveTab] = useState("tableau");
  const [section, setSection] = useState("edt");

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
    setActiveTab("tableau");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Département (N1)"
        roleLabel="Chef Dép. • N1"
        mobileMeta={user?.department ?? "Département"}
        onGoHome={goDefault}
        onLogout={onLogout}
      />

      <DepartmentInfoStrip
        user={user}
        pendingJustifs={pendingJustifs}
        pendingMakeups={pendingMakeups}
        pendingSuggested={pendingSuggested}
        alertsCount={flaggedStudents.length}
      />

      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-24 sm:px-6 lg:pt-8">
        {activeTab === "tableau" && <DepartmentHome />}
        {activeTab === "pedagogie" && <DepartmentPedagogy section={section} onSection={setSection} />}
        {activeTab === "demandes" && <DepartmentDemandesTab user={user} />}
        {activeTab === "notes" && <DepartmentGradesView user={user} />}
        {activeTab === "messages" && <MessagesTab user={user} />}
        {activeTab === "profil" && (
          <DepartmentProfileTab user={user} onLogout={onLogout} />
        )}
      </main>

      <BottomTabBar
        tabs={DEPT_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
      />
    </div>
  );
}
