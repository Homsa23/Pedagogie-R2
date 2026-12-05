import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Coffee,
  Download,
  FileText,
  FileUp,
  FolderUp,
  GraduationCap,
  History,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Send,
  Trash2,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";
import {
  DAYS,
  GROUP_ROSTERS,
  GROUPS,
  JS_DAY_IDS,
  MODULES,
  PROMOS,
  QR_TTL_MS,
  SCAN_WINDOW_MS,
  SLOT_INDEX,
  TIME_SLOTS,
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
import { api, isBackendConnected, sync } from "./services/api";
import { currentLocale } from "./i18n";
import { MessagesTab } from "./Messaging";
import { TeacherGradesView } from "./ProgresGrades";
import { TeacherWishSection, WishGateNotice } from "./WishesPanels";
import { ExamsSection, TeacherAbsencesPanel, TeacherWeeklySummaryCard } from "./ReportsPanels";
import { dayOfIso, localIsoDate } from "./analytics";


const TEACHER_MODULES = MODULES.slice(0, 3);

const TEACHER_TABS = [
  { id: "presences", label: "Présences", icon: QrCode },
  { id: "schedule", label: "Emploi du temps", shortLabel: "EDT", icon: CalendarDays },
  { id: "resources", label: "Ressources", icon: FolderUp },
  { id: "notes", label: "Notes PROGRES", shortLabel: "Notes", icon: GraduationCap },
  { id: "messages", label: "Messages", icon: Mail },
  { id: "profil", label: "Profil", icon: UserRound },
];

const TARGET_GROUPS = ["Tous les groupes", ...GROUPS];
const ANNOUNCEMENT_CATEGORIES = [
  "Absence exceptionnelle",
  "Changement de salle",
  "Rappel de TD",
  "Autre",
];
const RESOURCE_TYPES = ["PDF", "PPT", "Vidéo", "TD", "Annales", "Bibliographie"];
/* Validation M3 côté client — miroir de backend/src/upload.js (resourceUpload). */
const RESOURCE_FILE_TYPES = {
  pdf: ["application/pdf"],
  ppt: ["application/vnd.ms-powerpoint"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  mp4: ["video/mp4"],
  mov: ["video/quicktime"],
};
const ALLOWED_FILE_EXTENSIONS = Object.keys(RESOURCE_FILE_TYPES);
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const QR_TTL_SECONDS = QR_TTL_MS / 1000;
const TODAY_ISO = localIsoDate();

function capitalizeLabel(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function slotStartMinutes(slotId) {
  const [hours, minutes] = slotId.split(":").map(Number);
  return hours * 60 + minutes;
}

function findNextTeacherSession(sessions, now) {
  if (sessions.length === 0) return null;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  for (let offset = 0; offset <= 7; offset += 1) {
    const dayId = JS_DAY_IDS[(now.getDay() + offset) % 7];
    const daySessions = sessions
      .filter((session) => session.day === dayId)
      .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));
    const upcoming = daySessions.filter(
      (session) => offset > 0 || slotStartMinutes(session.slot) > nowMinutes,
    );

    if (upcoming.length > 0) {
      return { session: upcoming[0], offset };
    }
  }

  return { session: sessions[0], offset: 0 };
}

function formatNextWhen(match, now) {
  if (!match) return "Aucune séance";
  const { session, offset } = match;
  const slot =
    TIME_SLOTS.find((item) => item.id === session.slot) ?? TIME_SLOTS[0];
  const day = DAYS.find((item) => item.id === session.day) ?? DAYS[0];
  const range = `${slot.start} – ${slot.end}`;

  if (offset === 0) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const diff = slotStartMinutes(session.slot) - nowMinutes;
    if (diff > 0 && diff <= 90) return `Dans ${diff} min · ${range}`;
    return `Aujourd'hui · ${range}`;
  }
  if (offset === 1) return `Demain · ${range}`;
  return `${day.label} · ${range}`;
}

function formatFileSize(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

function formatIsoDate(value) {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

function promoShort(promo) {
  return promo
    .replace(/^Licence\s*/, "L")
    .replace(/^Master\s*/, "M")
    .replace(/^Doctorat\s*/, "D");
}

function sessionSlot(session) {
  return (
    TIME_SLOTS.find((slot) => slot.id === session.slot) ?? TIME_SLOTS[0]
  );
}

function sessionTimeRange(session) {
  const slot = sessionSlot(session);
  return `${slot.start} – ${slot.end}`;
}

function sessionDayLabel(session) {
  return DAYS.find((day) => day.id === session.day)?.label ?? session.day;
}

function validateResourceFile(file) {
  if (!file) return "Veuillez sélectionner un fichier.";
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

  if (!ALLOWED_FILE_EXTENSIONS.includes(extension)) {
    return "Format non autorisé. Formats acceptés : PDF, PPT, PPTX, DOC, DOCX, MP4, MOV.";
  }

  // Type MIME annoncé par le navigateur (vide sur certains systèmes : le serveur tranche).
  if (file.type && !RESOURCE_FILE_TYPES[extension].includes(file.type)) {
    return "Type de fichier incohérent avec son extension. Formats acceptés : PDF, PPT, PPTX, DOC, DOCX, MP4, MOV.";
  }

  if (file.size === 0) {
    return "Fichier vide refusé (0 octet).";
  }

  if (file.size > MAX_FILE_SIZE) {
    return "Fichier trop volumineux. Taille maximale : 20 Mo.";
  }

  return "";
}

function StatusPill({ status }) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[10px] font-semibold text-[#166534]">
        Confirmé
      </span>
    );
  }
  if (status === "no_room") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
        Aucune salle disponible
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
        Refusé
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[10px] font-semibold text-[#92400E]">
      En attente (N1)
    </span>
  );
}

function TeacherInfoStrip({ user }) {
  const totalHours = TEACHER_MODULES.reduce(
    (total, module) => total + module.hours,
    0,
  );
  const moduleSummary = TEACHER_MODULES.map((item) => item.name).join(" · ");
  const initials = (user?.name ?? "Enseignant")
    .replace(/^Dr\.?\s*/i, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <section
      aria-label="Informations enseignant"
      className="border-b border-slate-200 bg-white"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-night sm:text-sm">
                {user?.name ?? "Dr. Amine Benali"}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {user?.department ?? "Département Informatique"} •{" "}
                {user?.grade ?? "Maître de Conférences"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              <BookOpen
                aria-hidden="true"
                className="h-3 w-3 text-slate-500"
                strokeWidth={1.8}
              />
              {TEACHER_MODULES.length} modules assurés
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              {moduleSummary}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
              <Clock
                aria-hidden="true"
                className="h-3 w-3 text-slate-500"
                strokeWidth={1.8}
              />
              {totalHours} h / semestre
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function TeacherSessionRow({ session }) {
  const slot = sessionSlot(session);

  return (
    <div className="flex gap-3 border-t border-slate-200 px-3 py-3 first:border-t-0 sm:gap-4 sm:px-4">
      <div className="w-12 shrink-0 sm:w-14">
        <p className="text-[11px] font-semibold text-night sm:text-xs">
          {slot.start}
        </p>
        <p className="mt-0.5 text-[10px] text-slate-500 sm:text-[11px]">
          {slot.end}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-semibold leading-snug text-night">
            {session.module}
          </p>
          <TypeBadge type={session.type} />
          {session.status === "rattrapage" && (
            <span className="inline-flex items-center rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E]">
              Rattrapage
            </span>
          )}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Users aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.8} />
            {promoShort(session.promo)} · {session.group}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            •
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.8} />
            {session.room}
          </span>
        </p>
      </div>
    </div>
  );
}

function TeacherPauseRow() {
  const pauseSlot =
    TIME_SLOTS.find((slot) => slot.isBreak) ?? TIME_SLOTS[0];

  return (
    <div className="flex items-center justify-between border-t border-slate-200 bg-[#F1F5F9] px-3 py-2.5 first:border-t-0 sm:px-4">
      <span className="text-[11px] font-semibold text-slate-600">
        {pauseSlot.start} – {pauseSlot.end}
      </span>
      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
        <Coffee aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
        Pause
      </span>
    </div>
  );
}

function TeacherTodayPlan({ todaySessions, todayDateLabel }) {
  const pauseIndex = TIME_SLOTS.findIndex((slot) => slot.isBreak);
  const hasMorning = todaySessions.some(
    (session) => SLOT_INDEX.get(session.slot) < pauseIndex,
  );
  const hasAfternoon = todaySessions.some(
    (session) => SLOT_INDEX.get(session.slot) > pauseIndex,
  );
  const rows = [];
  let pauseAdded = false;

  todaySessions.forEach((session) => {
    if (
      hasMorning &&
      hasAfternoon &&
      !pauseAdded &&
      SLOT_INDEX.get(session.slot) > pauseIndex
    ) {
      rows.push({ kind: "pause" });
      pauseAdded = true;
    }
    rows.push({ kind: "session", session });
  });

  return (
    <section aria-labelledby="teacher-today-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Aujourd'hui
          </p>
          <h1
            id="teacher-today-title"
            className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]"
          >
            Programme d'aujourd'hui
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            {todayDateLabel}
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
          {todaySessions.length}{" "}
          {todaySessions.length > 1 ? "séances" : "séance"}
        </span>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {rows.length > 0 ? (
          rows.map((row, index) =>
            row.kind === "pause" ? (
              <TeacherPauseRow key="pause" />
            ) : (
              <TeacherSessionRow
                key={`${row.session.id}-${index}`}
                session={row.session}
              />
            ),
          )
        ) : (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            Aucune séance programmée aujourd'hui.
          </p>
        )}
      </div>
    </section>
  );
}

function TeacherNextSession({ nextSession, whenLabel, onLaunchCall }) {
  if (!nextSession) return null;

  return (
    <section
      aria-label="Prochaine séance"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold text-white">
          <Clock aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Prochaine séance
        </span>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
          {whenLabel}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-night sm:text-lg">
          {nextSession.module}
        </h2>
        <TypeBadge type={nextSession.type} />
      </div>

      <div className="mt-3 grid gap-2 text-[11px] text-slate-600 sm:grid-cols-3 sm:text-xs">
        <p className="inline-flex items-center gap-1.5">
          <Users
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-slate-500"
            strokeWidth={1.8}
          />
          {nextSession.promo} · {nextSession.group}
        </p>
        <p className="inline-flex items-center gap-1.5">
          <MapPin
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-slate-500"
            strokeWidth={1.8}
          />
          {nextSession.room}
        </p>
        <p className="inline-flex items-center gap-1.5">
          <Clock
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-slate-500"
            strokeWidth={1.8}
          />
          {sessionTimeRange(nextSession)}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onLaunchCall(nextSession.id)}
          className={primaryButtonClasses}
        >
          <UserCheck aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Lancer l'appel
        </button>
        <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
          QR dynamique · Rotation 20 s
        </span>
      </div>
    </section>
  );
}

function AnnouncementSection({ user }) {
  const { announcements, publishAnnouncement } = useAppData();
  const [category, setCategory] = useState(ANNOUNCEMENT_CATEGORIES[0]);
  const [promo, setPromo] = useState(user?.promo ?? "Licence 3");
  const [group, setGroup] = useState("Tous les groupes");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState(null);

  const author = user?.name ?? "Dr. Amine Benali";
  const published = announcements.filter(
    (announcement) => announcement.author === author,
  );

  function handleSubmit(event) {
    event.preventDefault();

    if (message.trim().length < 5) {
      setFeedback({
        tone: "error",
        text: "Le message doit contenir au moins 5 caractères.",
      });
      return;
    }

    publishAnnouncement({
      category,
      message: message.trim(),
      promo,
      group,
      author,
    });
    setMessage("");
    setFeedback({
      tone: "success",
      text: "Annonce publiée — elle est immédiatement visible sur l'accueil des étudiants ciblés.",
    });
  }

  return (
    <section
      aria-labelledby="announcements-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="announcements-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <Megaphone
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.8}
          />
          Annonces aux étudiants
        </h2>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
          {published.length} publiée{published.length > 1 ? "s" : ""}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="ann-category" className={labelClasses}>
              Catégorie
            </label>
            <select
              id="ann-category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={inputClasses}
            >
              {ANNOUNCEMENT_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ann-promo" className={labelClasses}>
              Promo / Niveau
            </label>
            <select
              id="ann-promo"
              value={promo}
              onChange={(event) => setPromo(event.target.value)}
              className={inputClasses}
            >
              {PROMOS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
              <option value="Toutes les promos">Toutes les promos</option>
            </select>
          </div>

          <div>
            <label htmlFor="ann-group" className={labelClasses}>
              Groupe ciblé
            </label>
            <select
              id="ann-group"
              value={group}
              onChange={(event) => setGroup(event.target.value)}
              className={inputClasses}
            >
              {TARGET_GROUPS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor="ann-message" className={labelClasses}>
            Message
          </label>
          <textarea
            id="ann-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={3}
            placeholder="Ex. : Le TD de jeudi est reporté à 14:30, salle B-04."
            className={inputClasses}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" className={primaryButtonClasses}>
            <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Publier l'annonce
          </button>
        </div>

        {feedback && (
          <div className="mt-3">
            <Notice tone={feedback.tone}>{feedback.text}</Notice>
          </div>
        )}
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Annonces publiées
        </h3>

        {published.length > 0 ? (
          <div className="mt-3 space-y-2.5">
            {published.map((announcement) => (
              <article
                key={announcement.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-night">
                    {announcement.category}
                  </p>
                  <span className="text-[10px] font-medium text-slate-500">
                    {announcement.createdAt}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {announcement.message}
                </p>
                <p className="mt-1.5 text-[10px] text-slate-500">
                  {announcement.promo} · {announcement.group}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            Aucune annonce publiée pour le moment.
          </p>
        )}
      </div>
    </section>
  );
}

function MakeupSection({ user, onGoToWishes }) {
  const { sessions, teacherAbsences, makeupRequests, submitMakeupRequest, teacherHasValidWish } = useAppData();
  const wishReady = teacherHasValidWish(user?.matricule);
  const teacherName = user?.name ?? "Dr. Amine Benali";

  // Ses propres enseignements (semaine type) : module · type · promo · groupe.
  const teachings = [
    ...new Map(
      sessions
        .filter((item) => item.teacher === teacherName && !item.date)
        .map((item) => [`${item.module}|${item.type}|${item.promo}|${item.group}`, item]),
    ).values(),
  ];
  // Séances « à rattraper » (absence confirmée ou présumée, W3.4) sans demande en attente.
  const pendingAbsenceIds = new Set(
    makeupRequests.filter((item) => item.status === "pending" && item.absenceId).map((item) => item.absenceId),
  );
  const missed = teacherAbsences
    .filter(
      (item) =>
        (item.teacherMatricule === user?.matricule || item.teacherName === teacherName) &&
        item.status !== "levee" &&
        item.makeUpStatus === "a_rattraper" &&
        !pendingAbsenceIds.has(item.id),
    )
    .sort((x, y) => x.date.localeCompare(y.date));

  const [target, setTarget] = useState(missed[0] ? `abs:${missed[0].id}` : teachings[0] ? "own:0" : "");
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState(TIME_SLOTS[0].id);
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState(null);

  const slotOptions = TIME_SLOTS.filter((item) => !item.isBreak);
  const absence = target.startsWith("abs:") ? missed.find((item) => `abs:${item.id}` === target) : null;
  const teaching = target.startsWith("own:") ? teachings[Number(target.slice(4))] : null;
  const selected = absence ?? teaching;
  const day = date ? dayOfIso(date) : null;
  const workingDay = day && DAYS.some((item) => item.id === day);
  const myRequests = makeupRequests.filter((item) => item.teacher === teacherName);

  function handleSubmit(event) {
    event.preventDefault();
    if (!wishReady) {
      setFeedback({
        tone: "error",
        text: "Veuillez d'abord soumettre votre proposition d'au moins 3 modules et créneaux au chef de département.",
      });
      return;
    }
    if (!selected) {
      setFeedback({ tone: "error", text: "Choisissez la séance à rattraper." });
      return;
    }
    if (!date || !workingDay) {
      setFeedback({ tone: "error", text: "Choisissez une date un jour ouvré (dimanche → jeudi)." });
      return;
    }
    if (reason.trim().length < 5) {
      setFeedback({ tone: "error", text: "Le motif doit contenir au moins 5 caractères." });
      return;
    }
    submitMakeupRequest({
      absenceId: absence?.id ?? null,
      missedDate: absence?.date ?? null,
      module: selected.module,
      type: selected.type,
      promo: selected.promo,
      group: selected.group,
      teacher: teacherName,
      room: null,
      date,
      slot,
      reason: reason.trim(),
    });
    setDate("");
    setReason("");
    setTarget("");
    setFeedback({
      tone: "success",
      text: "Demande transmise au Chef de département (N1) — il vérifiera les salles disponibles ce jour-là sur ce créneau.",
    });
  }

  return (
    <section
      aria-labelledby="makeup-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="makeup-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <CalendarPlus
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.8}
          />
          Demande de rattrapage (W4)
        </h2>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
          Attribution de salle par N1
        </span>
      </div>

      <p className="mt-1.5 text-xs text-slate-500">
        Indiquez le créneau souhaité : le chef de département (N1) consultera
        les salles disponibles sur cet horaire pour vous en attribuer une ou vous
        notifier si aucune salle n'est libre.
      </p>

      {!wishReady && <WishGateNotice onGoToWishes={onGoToWishes} />}

      <form onSubmit={handleSubmit} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="rat-target" className={labelClasses}>
              Séance à rattraper
            </label>
            <select
              id="rat-target"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className={inputClasses}
            >
              <option value="">Choisir une séance</option>
              {missed.length > 0 && (
                <optgroup label="Séances manquées (absences)">
                  {missed.map((item) => (
                    <option key={item.id} value={`abs:${item.id}`}>
                      {`${item.module} · ${item.type} · ${item.group} — ${dayLabel(item.day)} ${formatIsoDate(item.date)}`}
                    </option>
                  ))}
                </optgroup>
              )}
              {teachings.length > 0 && (
                <optgroup label="Mes enseignements">
                  {teachings.map((item, index) => (
                    <option key={`${item.module}|${item.type}|${item.group}`} value={`own:${index}`}>
                      {`${item.module} · ${item.type} · ${item.promo} · ${item.group}`}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {selected ? (
              <p className="mt-1 text-[11px] text-slate-500">
                {`${selected.module} · ${selected.type} · ${selected.promo} · ${selected.group}`}
                {absence ? ` — séance manquée du ${dayLabel(absence.day)} ${formatIsoDate(absence.date)}` : ""}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="rat-date" className={labelClasses}>
              Date proposée
            </label>
            <input
              id="rat-date"
              type="date"
              min={TODAY_ISO}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className={inputClasses}
            />
            {date ? (
              <p className={`mt-1 text-[11px] ${workingDay ? "text-slate-500" : "text-[#B91C1C]"}`}>
                {workingDay ? dayLabel(day) : "Jour non ouvré (vendredi / samedi)"}
              </p>
            ) : null}
          </div>

          <div className="sm:col-span-1 lg:col-span-2">
            <label htmlFor="rat-slot" className={labelClasses}>
              Créneau horaire souhaité
            </label>
            <select
              id="rat-slot"
              value={slot}
              onChange={(event) => setSlot(event.target.value)}
              className={inputClasses}
            >
              {slotOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.start} – {item.end}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3">
          <label htmlFor="rat-reason" className={labelClasses}>
            Motif
          </label>
          <textarea
            id="rat-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            placeholder="Ex. : Séance annulée pour indisponibilité du laboratoire."
            className={inputClasses}
          />
        </div>

        <div className="mt-3">
          <button type="submit" disabled={!wishReady} className={primaryButtonClasses}>
            <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Envoyer la demande à N1
          </button>
        </div>

        {feedback && (
          <div className="mt-3">
            <Notice tone={feedback.tone}>{feedback.text}</Notice>
          </div>
        )}
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Demandes soumises
        </h3>

        {myRequests.length > 0 ? (
          <div className="mt-3 space-y-2.5">
            {myRequests.map((request) => {
              const roomLabel = request.assignedRoom ?? request.room;
              return (
                <article
                  key={request.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[13px] font-semibold text-night">
                        {request.module}
                      </p>
                      <TypeBadge type={request.type} />
                    </div>
                    <StatusPill status={request.status} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {request.promo} · {request.group} · {dayLabel(request.day)} (
                    {formatIsoDate(request.date)}) ·{" "}
                    {request.slotLabel ?? request.slot}
                    {roomLabel ? ` · Salle ${roomLabel}` : " · Salle à attribuer"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {request.reason}
                  </p>

                  {request.status === "approved" && (
                    <div className="mt-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-2 text-[11px] text-[#166534]">
                      <span className="font-semibold">
                        Confirmé — Salle attribuée : {roomLabel}
                      </span>
                      {request.decisionNote ? ` · ${request.decisionNote}` : ""}
                    </div>
                  )}

                  {(request.status === "no_room" ||
                    request.status === "rejected") && (
                    <div className="mt-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-[11px] text-[#991B1B]">
                      <span className="font-semibold">
                        {request.status === "no_room"
                          ? "Aucune salle disponible sur ce créneau"
                          : "Demande refusée"}
                      </span>
                      {request.decisionNote ? ` · ${request.decisionNote}` : ""}
                    </div>
                  )}

                  <p className="mt-1.5 text-[10px] text-slate-500">
                    Soumise le {request.createdAt}
                    {request.reviewedAt ? ` · Traitée le ${request.reviewedAt}` : ""}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            Aucune demande de rattrapage pour le moment.
          </p>
        )}
      </div>
    </section>
  );
}

const SUGGESTED_EDT_BADGES = {
  sent: {
    label: "Envoyé à N1",
    cls: "bg-[#FEF3C7] text-[#92400E]",
  },
  received: {
    label: "Réception confirmée par N1",
    cls: "border border-brand-200 bg-brand-50 text-brand-700",
  },
  feasible: {
    label: "Validé & intégré par N1",
    cls: "bg-[#DCFCE7] text-[#166534]",
  },
  conflict: {
    label: "Non réalisable",
    cls: "bg-[#FEE2E2] text-[#991B1B]",
  },
};

function SuggestedEdtSection({ user, onGoToWishes }) {
  const {
    academicLevels,
    rooms,
    suggestedEdts,
    submitSuggestedEdt,
    teacherHasValidWish,
  } = useAppData();
  const wishReady = teacherHasValidWish(user?.matricule);
  const [promo, setPromo] = useState(user?.promo ?? "Licence 3");
  const selectedLvl =
    academicLevels.find((lvl) => lvl.name === promo) ?? academicLevels[0];
  const levelGroups = selectedLvl?.groups ?? GROUPS;
  const levelModules = selectedLvl?.modules ?? MODULES.map((m) => m.name);

  const [group, setGroup] = useState(levelGroups[0] ?? "Groupe 1");
  const [module, setModule] = useState(levelModules[0] ?? "Algorithmique");
  const [type, setType] = useState("CM");
  const [day, setDay] = useState("dimanche");
  const [slot, setSlot] = useState(TIME_SLOTS[0].id);
  const [preferredRoom, setPreferredRoom] = useState("Automatique");
  const [draftSlots, setDraftSlots] = useState([]);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState(null);

  const slotOptions = TIME_SLOTS.filter((item) => !item.isBreak);
  const teacherName = user?.name ?? "Dr. Amine Benali";
  const mySuggestions = suggestedEdts.filter(
    (item) => item.teacher === teacherName,
  );

  function handlePromoChange(nextPromo) {
    setPromo(nextPromo);
    const nextLvl = academicLevels.find((lvl) => lvl.name === nextPromo);
    if (nextLvl?.groups?.length) setGroup(nextLvl.groups[0]);
    if (nextLvl?.modules?.length) setModule(nextLvl.modules[0]);
  }

  function addDraftSlot() {
    setFeedback(null);
    const duplicate = draftSlots.some(
      (item) => item.day === day && item.slot === slot,
    );
    if (duplicate) {
      setFeedback({
        tone: "error",
        text: `Vous avez déjà ajouté une séance sur ${dayLabel(day)} · ${slotRangeLabel(slot)} dans cette proposition.`,
      });
      return;
    }

    setDraftSlots((current) => [
      ...current,
      {
        tempId: `${day}-${slot}-${Date.now()}`,
        promo,
        group,
        module,
        type,
        day,
        slot,
        preferredRoom,
      },
    ]);
  }

  function removeDraftSlot(tempId) {
    setDraftSlots((current) => current.filter((item) => item.tempId !== tempId));
  }

  function handleSendProposal(event) {
    event.preventDefault();
    if (!wishReady) {
      setFeedback({
        tone: "error",
        text: "Veuillez d'abord soumettre votre proposition d'au moins 3 modules et créneaux au chef de département.",
      });
      return;
    }
    if (draftSlots.length === 0) {
      setFeedback({
        tone: "error",
        text: "Ajoutez au moins une séance avant d'envoyer votre EDT suggéré à N1.",
      });
      return;
    }

    submitSuggestedEdt({
      teacher: teacherName,
      department: user?.department ?? "Département Informatique",
      slots: draftSlots,
      note,
    });
    setDraftSlots([]);
    setNote("");
    setFeedback({
      tone: "success",
      text: "EDT suggéré envoyé au chef de département (N1). Vous serez notifié dès confirmation de réception et vérification de faisabilité.",
    });
  }

  return (
    <section
      aria-labelledby="suggested-edt-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="suggested-edt-title"
            className="inline-flex items-center gap-2 text-base font-semibold text-night"
          >
            <CalendarDays
              aria-hidden="true"
              className="h-4 w-4 text-accent"
              strokeWidth={1.8}
            />
            Proposer un EDT suggéré (→ N1)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Composez votre proposition complète (Promo, Groupe, Module, Type,
            Jour, Créneau) et transmettez-la au chef de département.
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
          {mySuggestions.length} proposition{mySuggestions.length > 1 ? "s" : ""}
        </span>
      </div>

      {!wishReady && <WishGateNotice onGoToWishes={onGoToWishes} />}

      <form onSubmit={handleSendProposal} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="sedt-promo" className={labelClasses}>
              Promo / Niveau
            </label>
            <select
              id="sedt-promo"
              value={promo}
              onChange={(e) => handlePromoChange(e.target.value)}
              className={inputClasses}
            >
              {academicLevels.map((lvl) => (
                <option key={lvl.id} value={lvl.name}>
                  {lvl.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-group" className={labelClasses}>
              Groupe
            </label>
            <select
              id="sedt-group"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className={inputClasses}
            >
              {levelGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-module" className={labelClasses}>
              Module enseigné
            </label>
            <select
              id="sedt-module"
              value={module}
              onChange={(e) => setModule(e.target.value)}
              className={inputClasses}
            >
              {[...new Set([...levelModules, ...TEACHER_MODULES.map((m) => m.name)])].map(
                (m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ),
              )}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-type" className={labelClasses}>
              Type
            </label>
            <select
              id="sedt-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className={inputClasses}
            >
              {["CM", "TD", "TP"].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-day" className={labelClasses}>
              Jour
            </label>
            <select
              id="sedt-day"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              className={inputClasses}
            >
              {DAYS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-slot" className={labelClasses}>
              Créneau
            </label>
            <select
              id="sedt-slot"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              className={inputClasses}
            >
              {slotOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.start} – {s.end}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sedt-room" className={labelClasses}>
              Salle souhaitée
            </label>
            <select
              id="sedt-room"
              value={preferredRoom}
              onChange={(e) => setPreferredRoom(e.target.value)}
              className={inputClasses}
            >
              <option value="Automatique">Attribution par N1 (Automatique)</option>
              {rooms
                .filter((r) => r.status === "available")
                .map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} ({r.type})
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={addDraftSlot}
              className={`${secondaryButtonClasses} w-full`}
            >
              <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Ajouter ce créneau
            </button>
          </div>
        </div>

        {draftSlots.length > 0 && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Séances dans votre proposition ({draftSlots.length})
            </p>
            <ul className="mt-2 space-y-2">
              {draftSlots.map((item) => (
                <li
                  key={item.tempId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-night">
                      {item.module}
                    </span>{" "}
                    <TypeBadge type={item.type} />{" "}
                    <span className="text-slate-600">
                      · {item.promo} · {item.group} · {dayLabel(item.day)} (
                      {slotRangeLabel(item.slot)}) · Salle : {item.preferredRoom}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeDraftSlot(item.tempId)}
                    aria-label="Retirer ce créneau"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#991B1B] hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-3">
          <label htmlFor="sedt-note" className={labelClasses}>
            Remarque / Disponibilités pour N1
          </label>
          <textarea
            id="sedt-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Ex. : Préférence pour regrouper mes séances le dimanche et mardi."
            className={inputClasses}
          />
        </div>

        <div className="mt-3">
          <button type="submit" disabled={!wishReady} className={primaryButtonClasses}>
            <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Envoyer l'EDT suggéré à N1
          </button>
        </div>

        {feedback && (
          <div className="mt-3">
            <Notice tone={feedback.tone}>{feedback.text}</Notice>
          </div>
        )}
      </form>

      {mySuggestions.length > 0 && (
        <div className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            Propositions d'EDT envoyées à N1
          </h3>
          <div className="mt-3 space-y-2.5">
            {mySuggestions.map((item) => {
              const badge =
                SUGGESTED_EDT_BADGES[item.status] ?? SUGGESTED_EDT_BADGES.sent;
              return (
                <article
                  key={item.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-night">
                      Proposition du {item.createdAt} ({item.slots.length}{" "}
                      séance{item.slots.length > 1 ? "s" : ""})
                    </p>
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
                    {item.slots.map((s) => (
                      <li key={s.id}>
                        • {s.promo} · {s.group} · {s.module} ({s.type}) —{" "}
                        {dayLabel(s.day)} {s.slotLabel} (Salle :{" "}
                        {s.assignedRoom ?? s.preferredRoom})
                      </li>
                    ))}
                  </ul>
                  {item.receivedAt && (
                    <p className="mt-1.5 text-[10px] text-brand-700">
                      Réception confirmée par N1 le {item.receivedAt}
                    </p>
                  )}
                  {item.n1Feedback && (
                    <p className="mt-1 text-[11px] font-medium text-night">
                      Réponse N1 : {item.n1Feedback}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function QrPanel({
  session,
  qrToken,
  secondsLeft,
  onRegenerate,
  onSimulateScan,
  disabled,
  windowClosed = false,
}) {
  const progress = Math.round((secondsLeft / QR_TTL_SECONDS) * 100);
  const fallbackCode = `${session.id.toUpperCase()}-${qrToken}`;

  return (
    <section
      aria-labelledby="qr-title"
      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="qr-title"
          className="inline-flex items-center gap-2 text-sm font-semibold text-night"
        >
          <QrCode aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
          QR code de présence
        </h2>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
          Rotation 20 s
        </span>
      </div>

      {windowClosed ? (
        <p role="status" className="mt-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
          Fenêtre de scan terminée (RG-09 : 15 min après l'ouverture de l'appel). Corrigez
          manuellement les présences puis clôturez l'appel.
        </p>
      ) : null}

      <div className={`mt-4 flex justify-center ${windowClosed ? "hidden" : ""}`}>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <QRCodeSVG
            value={`PUI-R2|${session.id}|${qrToken}`}
            size={168}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#0F172A"
            title={`QR code de présence — ${session.module} — ${session.group}`}
          />
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>Nouveau code dans</span>
          <span className="font-mono text-sm font-semibold text-night">
            {String(secondsLeft).padStart(2, "0")}s
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Temps avant régénération du QR code"
          aria-valuemin={0}
          aria-valuemax={QR_TTL_SECONDS}
          aria-valuenow={secondsLeft}
          className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Code de secours
        </p>
        <p className="mt-1 break-all font-mono text-sm font-semibold tracking-[0.16em] text-night">
          {fallbackCode}
        </p>
      </div>

      <div className="mt-4 grid gap-2">
        <button
          type="button"
          onClick={onSimulateScan}
          disabled={disabled}
          className={secondaryButtonClasses}
        >
          <ScanLine aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Simuler un scan étudiant
        </button>
        <button
          type="button"
          onClick={onRegenerate}
          disabled={disabled}
          className={secondaryButtonClasses}
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Régénérer maintenant
        </button>
      </div>
    </section>
  );
}

function PresencesTab({ teacherSessions, sessionId, onSessionChange }) {
  const {
    qrSessions,
    liveAttendance,
    closedSessions,
    ensureQrSession,
    rotateQrSession,
    markStudentAttendance,
    mergeRemoteAttendance,
    finalizeSessionAttendance,
  } = useAppData();

  const session =
    teacherSessions.find((item) => item.id === sessionId) ??
    teacherSessions[0];
  const [secondsLeft, setSecondsLeft] = useState(QR_TTL_SECONDS);
  const [scanNotice, setScanNotice] = useState("");
  const [closeNotice, setCloseNotice] = useState("");
  const [remote, setRemote] = useState({
    sessionId: null,
    roster: [],
    closedAt: null,
  });
  const mergeRef = useRef(mergeRemoteAttendance);
  mergeRef.current = mergeRemoteAttendance;
  const knownPresentRef = useRef({ sessionId: null, ids: null });

  const remoteRoster =
    remote.sessionId === session?.id ? remote.roster : [];
  // Liste d'appel : celle du serveur dès qu'elle est connue (promotion, CM de
  // section, étudiants endettés) ; la liste locale de démo ne sert qu'à
  // conserver les identifiants locaux et en mode hors ligne (Licence 3).
  const demoRoster =
    !session?.promo || session.promo === "Licence 3" ? GROUP_ROSTERS[session?.group] ?? [] : [];
  const localStudents =
    remoteRoster.length > 0
      ? demoRoster.filter((student) => remoteRoster.some((entry) => entry.id === student.id || entry.matricule === student.matricule))
      : demoRoster;
  // Étudiants inscrits côté serveur mais absents du référentiel local de démo.
  const extraStudents = remoteRoster
    .filter(
      (entry) =>
        !localStudents.some(
          (student) =>
            student.id === entry.id || student.matricule === entry.matricule,
        ),
    )
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      matricule: entry.matricule,
    }));
  const students = [...localStudents, ...extraStudents];

  const isClosed =
    session && Object.prototype.hasOwnProperty.call(closedSessions, session.id);
  const remoteClosed =
    remote.sessionId === session?.id && Boolean(remote.closedAt);
  // Avec le backend, on attend le premier état serveur de la séance avant
  // d'émettre un QR (évite de demander un QR pour un appel déjà clôturé).
  const remoteKnown = !isBackendConnected() || remote.sessionId === session?.id;
  const activeQr = session ? qrSessions[session.id] : null;
  // RG-09 : plus de QR au-delà de 15 min après l'ouverture de l'appel.
  const scanWindowClosed =
    Boolean(activeQr?.windowClosed) ||
    Boolean(activeQr?.openedAt && Date.now() > activeQr.openedAt + SCAN_WINDOW_MS);
  const qrToken = activeQr?.token ?? "INIT0000";
  const sessionKey = session?.id;
  const sessionGroup = session?.group;

  // Synchronisation en temps réel avec le backend (scans depuis les téléphones).
  useEffect(() => {
    if (!sessionKey || isClosed || remoteClosed || !isBackendConnected()) {
      return undefined;
    }
    let active = true;

    async function poll() {
      try {
        const data = await api.attendance.getSession(sessionKey);
        if (!active || !data) return;
        const roster = Array.isArray(data.roster) ? data.roster : [];
        setRemote({
          sessionId: sessionKey,
          roster,
          closedAt: data.closedAt ?? null,
        });

        const local = GROUP_ROSTERS[sessionGroup] ?? [];
        const statuses = {};
        const presentNow = [];
        roster.forEach((entry) => {
          const match = local.find(
            (student) =>
              student.id === entry.id || student.matricule === entry.matricule,
          );
          const key = match?.id ?? entry.id;
          statuses[key] = entry.status;
          if (entry.status === "present") presentNow.push({ key, entry, match });
        });
        mergeRef.current(sessionKey, statuses);

        const known = knownPresentRef.current;
        if (known.sessionId === sessionKey && known.ids) {
          const fresh = presentNow.filter((item) => !known.ids.has(item.key));
          if (fresh.length > 0) {
            const names = fresh
              .map((item) => item.match?.name ?? item.entry.name)
              .join(", ");
            setScanNotice(
              fresh.length > 1
                ? `${names} ont scanné le QR code — Présents.`
                : `${names} a scanné le QR code — Présent.`,
            );
          }
        }
        knownPresentRef.current = {
          sessionId: sessionKey,
          ids: new Set(presentNow.map((item) => item.key)),
        };
      } catch {
        // API momentanément indisponible : le QR local reste utilisable,
        // nouvel essai au prochain cycle.
        if (active) {
          setRemote((current) =>
            current.sessionId === sessionKey
              ? current
              : { sessionId: sessionKey, roster: [], closedAt: null },
          );
        }
      }
    }

    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sessionKey, sessionGroup, isClosed, remoteClosed]);

  useEffect(() => {
    // ensureQrSession réutilise le QR encore valide, sinon en émet un nouveau.
    if (session && remoteKnown && !isClosed && !remoteClosed && !scanWindowClosed) {
      ensureQrSession(session);
    }
  }, [session, remoteKnown, activeQr, isClosed, remoteClosed, scanWindowClosed, ensureQrSession]);

  useEffect(() => {
    if (!session || !remoteKnown || isClosed || remoteClosed || scanWindowClosed) return undefined;

    if (secondsLeft <= 0) {
      rotateQrSession(session.id);
      setSecondsLeft(QR_TTL_SECONDS);
      return undefined;
    }

    const timer = window.setTimeout(
      () => setSecondsLeft((value) => value - 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [secondsLeft, remoteKnown, isClosed, remoteClosed, scanWindowClosed, session, rotateQrSession]);

  if (!session) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Aucune séance assignée à cet enseignant.
      </p>
    );
  }

  const sessionAttendance = liveAttendance[session.id] ?? {};
  const getStatus = (studentId) => sessionAttendance[studentId] ?? "pending";
  const presentCount = students.filter(
    (student) => getStatus(student.id) === "present",
  ).length;
  const absentCount = students.filter(
    (student) => getStatus(student.id) === "absent",
  ).length;
  const pendingCount = students.length - presentCount - absentCount;

  function regenerate() {
    if (!remoteKnown || isClosed || remoteClosed) return;
    rotateQrSession(session.id);
    setSecondsLeft(QR_TTL_SECONDS);
  }

  function handleSessionChange(event) {
    const nextId = event.target.value;
    onSessionChange(nextId);
    setSecondsLeft(QR_TTL_SECONDS);
    setScanNotice("");
    setCloseNotice("");
  }

  function setStatus(studentId, status) {
    if (isClosed) return;
    markStudentAttendance(session.id, studentId, status);
    const student = students.find((item) => item.id === studentId);
    if (student && isBackendConnected()) {
      sync(() =>
        api.attendance.mark(session.id, student.matricule ?? student.id, status),
      );
    }
    setScanNotice("");
    setCloseNotice("");
  }

  function simulateScan() {
    if (isClosed || students.length === 0) return;

    const pending = students.filter(
      (student) => getStatus(student.id) === "pending",
    );
    const notPresent = students.filter(
      (student) => getStatus(student.id) !== "present",
    );
    const target = pending[0] ?? notPresent[0];

    if (!target) {
      setScanNotice("Tous les étudiants de ce groupe sont déjà marqués présents.");
      return;
    }

    markStudentAttendance(session.id, target.id, "present");
    setScanNotice(`${target.name} a scanné le QR code — Présent.`);
    setCloseNotice("");
  }

  function closeRollCall() {
    if (isClosed) return;
    const { absents } = finalizeSessionAttendance(session, students);
    setCloseNotice(
      absents > 0
        ? `Appel clôturé — ${absents} absence${
            absents > 1 ? "s" : ""
          } enregistrée${absents > 1 ? "s" : ""} pour ${
            session.module
          } (étudiants non pointés marqués absents et seuils recalculés).`
        : `Appel clôturé — aucun absent pour ${session.module}.`,
    );
    setScanNotice("");
  }

  return (
    <section aria-labelledby="presences-title">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Appel & présence
        </p>
        <h1
          id="presences-title"
          className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]"
        >
          Présences
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Sélectionnez une séance, affichez le QR code dynamique puis clôturez
          l'appel pour signaler les absences.
        </p>
      </div>

      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <label htmlFor="presence-session" className={labelClasses}>
          Session à appeler
        </label>
        <select
          id="presence-session"
          value={session.id}
          onChange={handleSessionChange}
          className={inputClasses}
        >
          {teacherSessions.map((item) => (
            <option key={item.id} value={item.id}>
              {sessionDayLabel(item)} · {sessionTimeRange(item)} ·{" "}
              {item.module} · {item.type} · {item.group}
            </option>
          ))}
        </select>
        <p className="mt-2 text-[11px] text-slate-500">
          {session.module} · {session.type} · {session.promo} · {session.group}{" "}
          · {session.room}
        </p>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <QrPanel
          session={session}
          qrToken={qrToken}
          secondsLeft={secondsLeft}
          onRegenerate={regenerate}
          onSimulateScan={simulateScan}
          disabled={isClosed}
          windowClosed={scanWindowClosed && !isClosed}
        />

        <section
          aria-labelledby="attendance-title"
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2
                id="attendance-title"
                className="inline-flex items-center gap-2 text-sm font-semibold text-night"
              >
                <UserCheck
                  aria-hidden="true"
                  className="h-4 w-4 text-accent"
                  strokeWidth={1.8}
                />
                Liste des étudiants
              </h2>
              <p className="mt-1 text-[11px] text-slate-500">
                {session.group} · {students.length} étudiants
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[10px] font-semibold text-[#166534]">
                {presentCount} présents
              </span>
              <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
                {absentCount} absents
              </span>
              {pendingCount > 0 && (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                  {pendingCount} non pointé{pendingCount > 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>

          <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
            {students.map((student) => {
              const status = getStatus(student.id);

              return (
                <li
                  key={student.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-night">
                      {student.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {student.matricule}
                      {status === "pending" && " · Non pointé"}
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label={`Statut de ${student.name}`}
                    className="inline-flex w-fit rounded-lg border border-slate-200 bg-slate-50 p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setStatus(student.id, "present")}
                      disabled={isClosed}
                      aria-pressed={status === "present"}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        status === "present"
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : "text-slate-500 hover:text-night"
                      }`}
                    >
                      Présent
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(student.id, "absent")}
                      disabled={isClosed}
                      aria-pressed={status === "absent"}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        status === "absent"
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "text-slate-500 hover:text-night"
                      }`}
                    >
                      Absent
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 space-y-2">
            {scanNotice && <Notice tone="success">{scanNotice}</Notice>}
            {closeNotice && <Notice tone="success">{closeNotice}</Notice>}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={closeRollCall}
              disabled={isClosed}
              className={primaryButtonClasses}
            >
              <CheckCircle2
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.8}
              />
              {isClosed ? "Appel clôturé" : "Clôturer l'appel"}
            </button>
            {isClosed && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-600">
                <CheckCircle2
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-[#166534]"
                  strokeWidth={1.8}
                />
                {closedSessions[session.id]} absence
                {closedSessions[session.id] > 1 ? "s" : ""} synchronisée
                {closedSessions[session.id] > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}

function TeacherScheduleCell({ session }) {
  if (!session) {
    return (
      <span
        aria-hidden="true"
        className="block min-h-[66px] rounded-md bg-slate-50"
      />
    );
  }

  const styles = TYPE_STYLES[session.type] ?? FALLBACK_TYPE_STYLE;

  return (
    <div
      className={`min-h-[66px] rounded-md border border-slate-200 border-s-4 bg-white p-2 ${styles.accent}`}
    >
      <p className="text-[11px] font-semibold leading-snug text-night">
        {session.module}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <TypeBadge type={session.type} />
        <span className="text-[10px] text-slate-500">
          {promoShort(session.promo)} · {session.group}
        </span>
      </div>
      <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-slate-500">
        <MapPin aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={1.8} />
        {session.room}
      </p>
    </div>
  );
}

function TeacherScheduleTab({ user, teacherSessions, view, onViewChange, onGoToWishes }) {
  const [selectedDay, setSelectedDay] = useState(DAYS[0].id);
  const [exportNotice, setExportNotice] = useState("");
  const sessionMap = new Map(
    teacherSessions.map((session) => [`${session.day}:${session.slot}`, session]),
  );
  const daySessions = teacherSessions
    .filter((session) => session.day === selectedDay)
    .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));

  const selected = DAYS.find((day) => day.id === selectedDay) ?? DAYS[0];

  async function handleExport(kind) {
    const teacher = teacherSessions[0]?.teacher;
    if (!teacher) return;
    const query = `?teacher=${encodeURIComponent(teacher)}`;
    try {
      if (kind === "pdf") await api.exports.edtPdf(query);
      else await api.exports.edtIcs(query);
      setExportNotice(
        kind === "pdf" ? "PDF téléchargé." : "Fichier .ics téléchargé.",
      );
    } catch (error) {
      setExportNotice(`Export impossible : ${error.message}`);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Année universitaire 2026 — 2027
          </p>
          <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
            Emploi du temps
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            {view === "week"
              ? "Vue hebdomadaire — Dimanche au jeudi, 08:00 – 17:30, pause 12:30 – 13:00."
              : "Vue semestrielle — volume horaire et séances programmées par module."}
          </p>
        </div>

        <div
          role="group"
          aria-label="Période d'affichage"
          className="inline-flex rounded-lg border border-slate-200 bg-white p-1"
        >
          {[
            { id: "week", label: "Vue Semaine" },
            { id: "semester", label: "Vue Semestre" },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onViewChange(option.id)}
              aria-pressed={view === option.id}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                view === option.id
                  ? "bg-brand text-white"
                  : "text-slate-600 hover:bg-slate-50 hover:text-night"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => handleExport("pdf")}
          className={secondaryButtonClasses}
        >
          <Download aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Exporter en PDF
        </button>
        <button
          type="button"
          onClick={() => handleExport("ics")}
          className={secondaryButtonClasses}
        >
          <CalendarDays
            aria-hidden="true"
            className="h-4 w-4"
            strokeWidth={1.8}
          />
          Exporter .ics
        </button>
      </div>

      {exportNotice && (
        <div className="mt-3">
          <Notice
            tone={exportNotice.startsWith("Export impossible") ? "error" : "success"}
          >
            {exportNotice}
          </Notice>
        </div>
      )}

      {view === "week" ? (
        <>
          <div
            role="group"
            aria-label="Sélection du jour"
            className="mt-6 grid grid-cols-5 gap-1 rounded-xl border border-slate-200 bg-white p-1 lg:hidden"
          >
            {DAYS.map((day) => (
              <button
                key={day.id}
                type="button"
                onClick={() => setSelectedDay(day.id)}
                aria-pressed={selectedDay === day.id}
                className={`rounded-lg px-1 py-2 text-[11px] font-medium transition-colors ${
                  selectedDay === day.id
                    ? "bg-brand text-white"
                    : "text-slate-600 hover:bg-slate-50 hover:text-night"
                }`}
              >
                {day.short}
              </button>
            ))}
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white lg:hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                {selected.label} {selected.numeric}
              </p>
              <span className="text-[11px] text-slate-500">
                {daySessions.length} séance{daySessions.length > 1 ? "s" : ""}
              </span>
            </div>

            {daySessions.length > 0 ? (
              daySessions.map((session) => (
                <TeacherSessionRow key={session.id} session={session} />
              ))
            ) : (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                Aucune séance ce jour.
              </p>
            )}
          </div>

          <div className="mt-6 hidden overflow-x-auto rounded-xl border border-slate-200 bg-white lg:block">
            <table className="w-full min-w-[840px] border-collapse text-start">
              <thead>
                <tr className="bg-slate-50">
                  <th
                    scope="col"
                    className="w-[104px] border-b border-slate-200 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500"
                  >
                    Horaire
                  </th>
                  {DAYS.map((day) => (
                    <th
                      key={day.id}
                      scope="col"
                      className="border-b border-s border-slate-200 px-2 py-2.5 text-[11px] font-semibold text-night"
                    >
                      {day.label}
                      <span className="ms-1 font-normal text-slate-500">
                        {day.numeric}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TIME_SLOTS.map((slot) =>
                  slot.isBreak ? (
                    <tr key={slot.id} className="bg-slate-50">
                      <th
                        scope="row"
                        className="border-t border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600"
                      >
                        {slot.start} – {slot.end}
                      </th>
                      <td
                        colSpan={DAYS.length}
                        className="border-t border-s border-slate-200 px-3 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500"
                      >
                        Pause
                      </td>
                    </tr>
                  ) : (
                    <tr key={slot.id}>
                      <th
                        scope="row"
                        className="border-t border-slate-200 px-3 py-2 align-top text-[11px] font-semibold text-slate-600"
                      >
                        {slot.start}
                        <span className="block text-[10px] font-normal text-slate-500">
                          {slot.end}
                        </span>
                      </th>
                      {DAYS.map((day) => (
                        <td
                          key={`${day.id}-${slot.id}`}
                          className="border-s border-t border-slate-200 p-1.5 align-top"
                        >
                          <TeacherScheduleCell
                            session={sessionMap.get(`${day.id}:${slot.id}`)}
                          />
                        </td>
                      ))}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {TEACHER_MODULES.map((mod) => {
            const list = teacherSessions.filter(
              (session) => session.module === mod.name,
            );
            const groups = [...new Set(list.map((item) => item.group))];

            return (
              <section
                key={mod.name}
                className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-night">
                    <BookOpen aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} />
                  </span>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-500">
                    {mod.code}
                  </span>
                </div>

                <h2 className="mt-3 text-[15px] font-semibold text-night">
                  {mod.name}
                </h2>
                <p className="mt-1 text-[11px] text-slate-500">
                  {mod.hours} h / semestre · {list.length} séances
                </p>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {mod.types.map((type) => (
                    <TypeBadge key={type} type={type} />
                  ))}
                  {groups.map((group) => (
                    <span
                      key={group}
                      className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                    >
                      {group}
                    </span>
                  ))}
                </div>

                <ul className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                  {list.map((session) => (
                    <li
                      key={session.id}
                      className="flex items-start justify-between gap-2 text-[11px]"
                    >
                      <span className="min-w-0 text-slate-600">
                        <span className="font-medium text-night">
                          {sessionDayLabel(session)}
                        </span>{" "}
                        · {sessionTimeRange(session)}
                        <span className="block text-[10px] text-slate-500">
                          {session.group} · {session.room}
                        </span>
                      </span>
                      <TypeBadge type={session.type} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <SuggestedEdtSection user={user} onGoToWishes={onGoToWishes} />
    </>
  );
}

function ResourceCard({ resource, onNewVersion }) {
  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-night">
          <FileText aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} />
        </span>
        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-500">
          v{resource.version}
        </span>
      </div>

      <h3 translate="no" dir="auto" className="mt-4 text-[15px] font-semibold text-night">
        {resource.title}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        {resource.module} · {resource.type} · {resource.size}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600">
          {resource.promo}
        </span>
        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600">
          {resource.group}
        </span>
        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600">
          {resource.fileName}
        </span>
      </div>

      <p className="mt-3 text-[10px] text-slate-500">
        Déposé le {resource.createdAt}
      </p>

      <div className="mt-auto pt-4">
        <button
          type="button"
          onClick={() => onNewVersion(resource.id)}
          className={secondaryButtonClasses}
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Nouvelle version
        </button>
      </div>

      <details className="mt-3 border-t border-slate-200 pt-3">
        <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
          <History aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
          Historique des versions
        </summary>
        <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
          {[...resource.history]
            .sort((a, b) => b.version - a.version)
            .map((entry) => (
              <li key={entry.version}>
                v{entry.version} — {entry.date}
              </li>
            ))}
        </ul>
      </details>
    </article>
  );
}

function TeacherResourcesTab({ user }) {
  const { resources, publishResource, addResourceVersion } = useAppData();
  const [title, setTitle] = useState("");
  const [module, setModule] = useState(TEACHER_MODULES[0].name);
  const [type, setType] = useState("PDF");
  const [promo, setPromo] = useState(user?.promo ?? "Licence 3");
  const [group, setGroup] = useState("Tous les groupes");
  const [file, setFile] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [filterPromo, setFilterPromo] = useState("Toutes les promos");
  const [filterGroup, setFilterGroup] = useState("Tous les groupes");
  const fileRef = useRef(null);

  function handleSubmit(event) {
    event.preventDefault();
    setFeedback(null);

    if (title.trim().length < 3) {
      setFeedback({
        tone: "error",
        text: "Le titre du document doit contenir au moins 3 caractères.",
      });
      return;
    }

    const fileError = validateResourceFile(file);
    if (fileError) {
      setFeedback({ tone: "error", text: fileError });
      return;
    }

    publishResource({
      title: title.trim(),
      module,
      promo,
      group,
      type,
      size: formatFileSize(file.size),
      fileName: file.name,
      author: user?.name ?? "Dr. Amine Benali",
      file,
    });

    setTitle("");
    setFile(null);
    if (fileRef.current) {
      fileRef.current.value = "";
    }
    setFeedback({
      tone: "success",
      text: `Ressource déposée pour ${promo} · ${group} — elle apparaît immédiatement dans l'onglet Ressources des étudiants ciblés.`,
    });
  }

  const visible = resources.filter((resource) => {
    const promoOk =
      filterPromo === "Toutes les promos" ||
      resource.promo === filterPromo ||
      resource.promo === "Toutes les promos";
    const groupOk =
      filterGroup === "Tous les groupes" ||
      resource.group === filterGroup ||
      resource.group === "Tous les groupes";
    return promoOk && groupOk;
  });

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Supports pédagogiques
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Ressources
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Déposez un document pour une promo et un groupe, puis gérez ses
          versions.
        </p>
      </div>

      <section
        aria-labelledby="upload-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="upload-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <FileUp aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
          Déposer un document
        </h2>

        <form onSubmit={handleSubmit} className="mt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="res-title" className={labelClasses}>
                Titre du document
              </label>
              <input
                id="res-title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex. : Cours 4 — Arbres de recherche"
                className={inputClasses}
              />
            </div>

            <div>
              <label htmlFor="res-module" className={labelClasses}>
                Module
              </label>
              <select
                id="res-module"
                value={module}
                onChange={(event) => setModule(event.target.value)}
                className={inputClasses}
              >
                {TEACHER_MODULES.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="res-type" className={labelClasses}>
                Type de document
              </label>
              <select
                id="res-type"
                value={type}
                onChange={(event) => setType(event.target.value)}
                className={inputClasses}
              >
                {RESOURCE_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="res-promo" className={labelClasses}>
                Promo / Niveau
              </label>
              <select
                id="res-promo"
                value={promo}
                onChange={(event) => setPromo(event.target.value)}
                className={inputClasses}
              >
                {PROMOS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
                <option value="Toutes les promos">Toutes les promos</option>
              </select>
            </div>

            <div>
              <label htmlFor="res-group" className={labelClasses}>
                Groupe
              </label>
              <select
                id="res-group"
                value={group}
                onChange={(event) => setGroup(event.target.value)}
                className={inputClasses}
              >
                {TARGET_GROUPS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="res-file" className={labelClasses}>
                Fichier (PDF, PPT, DOC, MP4 — 20 Mo max.)
              </label>
              <input
                id="res-file"
                type="file"
                ref={fileRef}
                accept=".pdf,.ppt,.pptx,.doc,.docx,.mp4,.mov"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 file:me-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-night"
              />
            </div>
          </div>

          <div className="mt-3">
            <button type="submit" className={primaryButtonClasses}>
              <FileUp aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Publier la ressource
            </button>
          </div>

          {feedback && (
            <div className="mt-3">
              <Notice tone={feedback.tone}>{feedback.text}</Notice>
            </div>
          )}
        </form>
      </section>

      <section aria-labelledby="resources-list-title" className="mt-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2
              id="resources-list-title"
              className="text-base font-semibold text-night"
            >
              Documents déposés
            </h2>
            <p className="mt-1 text-[11px] text-slate-500">
              {visible.length} document{visible.length > 1 ? "s" : ""} affiché
              {visible.length > 1 ? "s" : ""}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filtrer par promo"
              value={filterPromo}
              onChange={(event) => setFilterPromo(event.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="Toutes les promos">Toutes les promos</option>
              {PROMOS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrer par groupe"
              value={filterGroup}
              onChange={(event) => setFilterGroup(event.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="Tous les groupes">Tous les groupes</option>
              {GROUPS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </div>

        {visible.length > 0 ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((resource) => (
              <ResourceCard
                key={resource.id}
                resource={resource}
                onNewVersion={addResourceVersion}
              />
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-12 text-center">
            <p className="text-sm font-semibold text-night">
              Aucun document pour ce filtre
            </p>
          </div>
        )}
      </section>
    </>
  );
}

function TeacherProfileTab({ user, onLogout }) {
  const totalHours = TEACHER_MODULES.reduce(
    (total, module) => total + module.hours,
    0,
  );

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Compte enseignant
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Profil
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Informations du compte, modules assurés et accès à la plateforme.
        </p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-night">Identité</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Nom complet
              </dt>
              <dd className="mt-1 text-sm font-medium text-night">
                {user?.name ?? "Dr. Amine Benali"}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Matricule
              </dt>
              <dd className="mt-1 font-mono text-sm text-night">
                {user?.matricule ?? "ENS-2026-01"}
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
                Grade
              </dt>
              <dd className="mt-1 text-sm text-night">
                {user?.grade ?? "Maître de Conférences"}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Rôle
              </dt>
              <dd className="mt-1 inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                Enseignant (A2)
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-night">Modules assurés</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            {TEACHER_MODULES.length} modules · {totalHours} h / semestre
          </p>
          <ul className="mt-3 space-y-2.5">
            {TEACHER_MODULES.map((module) => (
              <li
                key={module.name}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
              >
                <p className="text-[13px] font-semibold text-night">
                  {module.name}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {module.code} · {module.hours} h · {module.types.join(" / ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <p className="text-xs leading-relaxed text-slate-600">
          Le suivi et la saisie des notes relèvent exclusivement de PROGRES.
          Aucune note n'est gérée dans ce portail pédagogique.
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

export default function TeacherDashboard({ user, onLogout }) {
  const { sessions } = useAppData();
  const [activeTab, setActiveTab] = useState("home");
  const [scheduleView, setScheduleView] = useState("week");
  useNotificationNavigation(
    ["home", ...TEACHER_TABS.map((tab) => tab.id)],
    setActiveTab,
    { edt: "schedule", emd: "schedule", wishes: "schedule", rattrapages: "schedule", pilotage: "schedule", absences: "presences" },
  );

  const teacherName = user?.name ?? "Dr. Amine Benali";
  const teacherSessions = sessions.filter(
    (item) => item.teacher === teacherName,
  );
  const now = new Date();
  const todayDayId = JS_DAY_IDS[now.getDay()];
  const todaySessions = teacherSessions
    .filter((item) => item.day === todayDayId)
    .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));
  const todayDateLabel = capitalizeLabel(
    new Intl.DateTimeFormat(currentLocale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(now),
  );
  const nextMatch = findNextTeacherSession(teacherSessions, now);
  const nextSession = nextMatch?.session ?? teacherSessions[0];
  const whenLabel = formatNextWhen(nextMatch, now);

  const [selectedSessionId, setSelectedSessionId] = useState(
    nextSession?.id ?? "ses-1",
  );

  function goHome() {
    setActiveTab("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goToWishes() {
    setActiveTab("schedule");
    window.requestAnimationFrame(() =>
      document.getElementById("teacher-wishes")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function launchCall(sessionId) {
    setSelectedSessionId(sessionId);
    setActiveTab("presences");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Espace enseignant"
        roleLabel="Enseignant · A2"
        mobileMeta="Semestre 1"
        onGoHome={goHome}
        onLogout={onLogout}
        nav={{ tabs: TEACHER_TABS, activeTab: activeTab, onSelect: setActiveTab }}
      />

      <PortalLayout
        tabs={TEACHER_TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        strip={
          <>
              <TeacherInfoStrip user={user} />
          </>
        }
      >
        <div className={activeTab === "home" ? "" : "hidden"}>
          <TeacherTodayPlan
            todaySessions={todaySessions}
            todayDateLabel={todayDateLabel}
          />
          <TeacherNextSession
            nextSession={nextSession}
            whenLabel={whenLabel}
            onLaunchCall={launchCall}
          />
          <AnnouncementSection user={user} />
          <TeacherWeeklySummaryCard user={user} />
        </div>

        <div className={activeTab === "presences" ? "" : "hidden"}>
          <PresencesTab
            teacherSessions={teacherSessions}
            sessionId={selectedSessionId}
            onSessionChange={setSelectedSessionId}
          />
        </div>

        <div className={activeTab === "schedule" ? "" : "hidden"}>
          <div id="teacher-wishes">
            <TeacherWishSection user={user} />
          </div>
          <TeacherScheduleTab
            user={user}
            teacherSessions={teacherSessions}
            view={scheduleView}
            onViewChange={setScheduleView}
            onGoToWishes={goToWishes}
          />
          <MakeupSection user={user} onGoToWishes={goToWishes} />
          <TeacherAbsencesPanel user={user} mode="teacher" />
          <ExamsSection user={user} />
        </div>

        <div className={activeTab === "resources" ? "" : "hidden"}>
          <TeacherResourcesTab user={user} />
        </div>

        {activeTab === "notes" && <TeacherGradesView user={user} />}

        {activeTab === "messages" && <MessagesTab user={user} />}

        <div className={activeTab === "profil" ? "" : "hidden"}>
          <TeacherProfileTab user={user} onLogout={onLogout} />
        </div>
      </PortalLayout>
    </div>
  );
}
