import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  Coffee,
  Code2,
  Database,
  Download,
  ExternalLink,
  FileCheck,
  FileText,
  FileUp,
  FolderOpen,
  GraduationCap,
  History,
  Home,
  Languages,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessagesSquare,
  Network,
  QrCode,
  ScanLine,
  ShieldAlert,
  UserRound,
  XCircle,
} from "lucide-react";
import {
  DAYS,
  JS_DAY_IDS,
  MODULES,
  SLOT_INDEX,
  TIME_SLOTS,
  canAccessResource,
  useAppData,
} from "./AppData";
import { weekStart } from "./analytics";
import { TEACHING_WEEK_RANGE, TEACHING_WEEK_START } from "./AppData";
import {
  PortalLayout,
  useNotificationNavigation,
  Notice,
  PortalHeader,
  TYPE_STYLES,
  FALLBACK_TYPE_STYLE,
  TypeBadge,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { currentLocale } from "./i18n";
import { StudentGradesView, StudentProgresSummary } from "./ProgresGrades";
import { ExamsSection } from "./ReportsPanels";

const TABS = [
  { id: "home", label: "Accueil", icon: Home },
  { id: "justificatifs", label: "Justificatifs", shortLabel: "Justifs", icon: FileCheck },
  { id: "schedule", label: "Emploi du temps", shortLabel: "EDT", icon: CalendarDays },
  { id: "resources", label: "Ressources", icon: FolderOpen },
  { id: "notes", label: "Mes notes", shortLabel: "Notes", icon: GraduationCap },
  { id: "profil", label: "Profil", icon: UserRound },
];

const MODULE_ICONS = {
  Algorithmique: BookOpen,
  "Bases de Données": Database,
  Réseaux: Network,
  "Génie Logiciel": Code2,
  "Anglais technique": Languages,
  "Communication professionnelle": MessagesSquare,
};

function slotStartMinutes(slotId) {
  const [hours, minutes] = slotId.split(":").map(Number);
  return hours * 60 + minutes;
}

function capitalizeLabel(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function findNextSessionFor(list, now) {
  if (list.length === 0) return null;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  for (let offset = 0; offset <= 7; offset += 1) {
    const dayId = JS_DAY_IDS[(now.getDay() + offset) % 7];
    const dayList = list
      .filter((session) => session.day === dayId)
      .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));
    const upcoming = dayList.filter(
      (session) => offset > 0 || slotStartMinutes(session.slot) > nowMinutes,
    );
    if (upcoming.length > 0) {
      return { session: upcoming[0], offset };
    }
  }

  return { session: list[0], offset: 0 };
}

function formatWhenLabel(match, now) {
  if (!match) return "Aucune séance";
  const { session, offset } = match;
  const slot =
    TIME_SLOTS.find((item) => item.id === session.slot) ?? TIME_SLOTS[0];
  const day = DAYS.find((item) => item.id === session.day) ?? DAYS[0];
  const range = `${slot.start} – ${slot.end}`;

  if (offset === 0) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const diff = slotStartMinutes(session.slot) - nowMinutes;
    if (diff > 0 && diff <= 90) {
      return `Dans ${diff} min · ${range}`;
    }
    return `Aujourd'hui · ${range}`;
  }

  if (offset === 1) return `Demain · ${range}`;
  return `${day.label} · ${range}`;
}

function EdtStatusBadge({ status }) {
  const published = status === "publie";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
        published
          ? "bg-[#DCFCE7] text-[#166534]"
          : "bg-[#FEF3C7] text-[#92400E]"
      }`}
    >
      {published ? (
        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
      ) : (
        <Clock aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
      )}
      {published ? "Publié & verrouillé" : "Brouillon (N1)"}
    </span>
  );
}

function getAbsenceTone(count, threshold) {
  if (count === 0) {
    return {
      pill: "bg-[#DCFCE7] text-[#166534]",
      bar: "bg-brand",
    };
  }
  // RG-12 : orange jusqu'au seuil (préavis), rouge au-delà (alerte).
  if (count <= threshold) {
    return {
      pill: "bg-[#FEF3C7] text-[#92400E]",
      bar: "bg-amber-500",
    };
  }
  return {
    pill: "bg-[#FEE2E2] text-[#991B1B]",
    bar: "bg-red-600",
  };
}

function AbsenceBadge({ count, rate, threshold }) {
  const tone = getAbsenceTone(count, threshold);

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${tone.pill}`}
    >
      {count} abs.{typeof rate === "number" ? ` (${rate}%)` : ""}
    </span>
  );
}

/** AE-04 : absence d'enseignant (déclarée ou présumée, non levée) la semaine affichée. */
function useCancellation(session) {
  const { teacherAbsences } = useAppData();
  return (teacherAbsences ?? []).find(
    (item) =>
      item.sessionId === session.id &&
      item.status !== "levee" &&
      item.date &&
      weekStart(item.date) === TEACHING_WEEK_START,
  );
}

function SessionCard({ session, isNext = false, statsByModule, threshold }) {
  const cancelled = useCancellation(session);
  const styles = TYPE_STYLES[session.type] ?? FALLBACK_TYPE_STYLE;
  const stat = statsByModule.get(session.module);
  const absences = stat?.unjustified ?? 0;
  const rate = stat?.rate ?? 0;
  const borderStyles = cancelled
    ? "border-[#FECACA] border-s-[#DC2626]"
    : isNext
      ? "border-brand border-s-brand"
      : `border-slate-200 ${styles.accent}`;

  return (
    <article
      className={`flex min-h-[104px] flex-col rounded-lg border border-s-4 p-3 ${cancelled ? "bg-[#FEF2F2]" : "bg-white"} ${borderStyles}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`text-[13px] font-semibold leading-snug ${cancelled ? "text-slate-500 line-through" : "text-night"}`}>
            {session.module}
          </p>
          {cancelled && (
            <span
              title={`Séance du ${cancelled.date} annulée — absence de l'enseignant`}
              className="mt-1 inline-flex items-center rounded bg-[#FEE2E2] px-1.5 py-0.5 text-[9px] font-semibold text-[#991B1B]"
            >
              Annulée · enseignant absent
            </span>
          )}
          {session.status === "rattrapage" && (
            <span className="mt-1 inline-flex items-center rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[9px] font-semibold text-[#92400E]">
              Rattrapage
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <TypeBadge type={session.type} />
          <AbsenceBadge count={absences} rate={rate} threshold={threshold} />
        </div>
      </div>
      <div className="mt-auto space-y-1.5 pt-3 text-[11px] leading-snug text-slate-500">
        <p className="flex items-start gap-1.5">
          <MapPin
            aria-hidden="true"
            className="mt-px h-3.5 w-3.5 shrink-0"
            strokeWidth={1.8}
          />
          <span>{session.room}</span>
        </p>
        <p className="flex items-start gap-1.5">
          <UserRound
            aria-hidden="true"
            className="mt-px h-3.5 w-3.5 shrink-0"
            strokeWidth={1.8}
          />
          <span>{session.teacher}</span>
        </p>
      </div>
    </article>
  );
}

function ScheduleLegend() {
  const items = [
    { label: "CM · Cours magistral", color: "bg-brand" },
    { label: "TD · Travaux dirigés", color: "bg-slate-500" },
    { label: "TP · Travaux pratiques", color: "bg-[#3D9A6A]" },
  ];

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-500">
      <span className="font-medium text-slate-600">Légende</span>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${item.color}`}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function HomeSessionRow({ session }) {
  const slot =
    TIME_SLOTS.find((item) => item.id === session.slot) ?? TIME_SLOTS[0];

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
            <MapPin
              aria-hidden="true"
              className="h-3 w-3 shrink-0"
              strokeWidth={1.8}
            />
            {session.room}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            •
          </span>
          <span className="inline-flex items-center gap-1">
            <UserRound
              aria-hidden="true"
              className="h-3 w-3 shrink-0"
              strokeWidth={1.8}
            />
            {session.teacher}
          </span>
        </p>
      </div>
    </div>
  );
}

function HomePauseRow() {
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

function StudentAnnouncements({ promo, group }) {
  const { announcements } = useAppData();
  const visible = announcements.filter(
    (announcement) =>
      (announcement.promo === promo ||
        announcement.promo === "Toutes les promos") &&
      (announcement.group === group ||
        announcement.group === "Tous les groupes"),
  );

  if (visible.length === 0) return null;

  return (
    <section
      aria-label="Annonces des enseignants"
      className="mb-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
        <Megaphone aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
        Annonces
      </div>

      <div className="mt-3 space-y-3">
        {visible.map((announcement) => (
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
              {announcement.author} · {announcement.promo} · {announcement.group}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

const QR_PAYLOAD_PATTERN = /^(PUI-R2\|[A-Z0-9-]+\|[A-Z0-9.]+|SES-\d+-[A-Z0-9.]+)$/i;
const SCAN_INTERVAL_MS = 120;
const SCAN_MAX_WIDTH = 640;

function cameraErrorMessage(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Accès à la caméra refusé. Autorisez la caméra dans les paramètres du navigateur puis réessayez.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Aucune caméra disponible sur cet appareil.";
    case "NotReadableError":
    case "AbortError":
      return "La caméra est déjà utilisée par une autre application. Fermez-la puis réessayez.";
    default:
      return "Impossible d'ouvrir la caméra. Réessayez ou utilisez le code de secours.";
  }
}

function StudentQrCheckIn({ student }) {
  const { qrSessions, scanQrAsStudent } = useAppData();
  const [code, setCode] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [unknownQr, setUnknownQr] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const frameRef = useRef(0);
  const lastScanRef = useRef(0);
  const lockRef = useRef(false);
  const submitRef = useRef(null);

  const liveEntries = Object.values(qrSessions).filter(
    (item) => item.expiresAt > Date.now(),
  );

  function releaseCamera() {
    if (frameRef.current) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function closeCamera() {
    releaseCamera();
    setCameraOn(false);
    setUnknownQr(false);
  }

  async function openCamera() {
    setCameraError("");
    setFeedback(null);
    setUnknownQr(false);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "La caméra n'est accessible que via une connexion sécurisée (HTTPS) ou localhost. Ouvrez le portail en HTTPS ou utilisez le code de secours.",
      );
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      lockRef.current = false;
      setCameraOn(true);
    } catch (error) {
      releaseCamera();
      setCameraError(cameraErrorMessage(error));
    } finally {
      setCameraStarting(false);
    }
  }

  async function submitCode(rawCode) {
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await scanQrAsStudent({ code: rawCode, student });
      if (res.ok) {
        setFeedback({ tone: "success", text: res.message });
        setCode("");
      } else {
        setFeedback({ tone: "error", text: res.error });
      }
    } catch {
      setFeedback({
        tone: "error",
        text: "Vérification impossible pour le moment. Réessayez.",
      });
    } finally {
      setSubmitting(false);
      lockRef.current = false;
    }
  }
  submitRef.current = submitCode;

  // Branche le flux vidéo et lance la boucle de détection jsQR.
  useEffect(() => {
    if (!cameraOn) return undefined;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const stream = streamRef.current;
    if (!video || !canvas || !stream) return undefined;

    video.srcObject = stream;
    video.setAttribute("playsinline", "true");
    video.play().catch(() => {
      /* lecture relancée automatiquement par le navigateur */
    });

    const context = canvas.getContext("2d", { willReadFrequently: true });

    const tick = (now) => {
      frameRef.current = window.requestAnimationFrame(tick);
      if (lockRef.current) return;
      if (now - lastScanRef.current < SCAN_INTERVAL_MS) return;
      if (video.readyState < video.HAVE_ENOUGH_DATA || !video.videoWidth) return;
      lastScanRef.current = now;

      const scale = Math.min(1, SCAN_MAX_WIDTH / video.videoWidth);
      const width = Math.round(video.videoWidth * scale);
      const height = Math.round(video.videoHeight * scale);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(video, 0, 0, width, height);
      const image = context.getImageData(0, 0, width, height);
      const result = jsQR(image.data, width, height, {
        inversionAttempts: "dontInvert",
      });
      if (!result?.data) return;

      const payload = result.data.trim();
      if (!QR_PAYLOAD_PATTERN.test(payload)) {
        setUnknownQr(true);
        return;
      }

      // QR valide détecté : verrou anti-doublon, arrêt caméra, envoi immédiat.
      lockRef.current = true;
      releaseCamera();
      setCameraOn(false);
      setUnknownQr(false);
      submitRef.current?.(payload);
    };

    frameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
    };
  }, [cameraOn]);

  // Libère la caméra si l'étudiant quitte la page.
  useEffect(() => () => releaseCamera(), []);

  function handleManualSubmit(event) {
    event.preventDefault();
    submitCode(code);
  }

  return (
    <section
      aria-labelledby="student-qr-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="student-qr-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <QrCode
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.8}
          />
          Pointer ma présence (QR Code)
        </h2>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600">
          {liveEntries.length > 0
            ? `${liveEntries.length} appel${liveEntries.length > 1 ? "s" : ""} QR actif${liveEntries.length > 1 ? "s" : ""}`
            : "En attente d'un QR enseignant"}
        </span>
      </div>

      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
        Ouvrez la caméra et visez le QR code affiché par l'enseignant (renouvelé
        toutes les 20 s, scan possible jusqu'à 15 min après l'ouverture de l'appel).
        Un code expiré, un second scan ou une séance d'un autre groupe est
        automatiquement refusé.
      </p>

      <div className="mt-3">
        <div
          className={`relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 ${
            cameraOn ? "" : "hidden"
          }`}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            aria-label="Aperçu de la caméra"
            className="h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[14%] rounded-lg border-2 border-white/90"
          />
          <p className="absolute inset-x-0 bottom-0 bg-night/80 px-3 py-1.5 text-center text-[11px] font-medium text-white">
            {unknownQr
              ? "QR code non reconnu — visez le QR de l'enseignant."
              : "Recherche du QR code…"}
          </p>
        </div>
        <canvas ref={canvasRef} aria-hidden="true" className="hidden" />

        {!cameraOn && (
          <div className="flex aspect-[2/1] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 text-center sm:mx-auto sm:max-w-[320px]">
            <ScanLine
              aria-hidden="true"
              className="h-6 w-6 text-slate-400"
              strokeWidth={1.6}
            />
            <p className="text-[11px] leading-relaxed text-slate-500">
              {submitting
                ? "Vérification de votre présence…"
                : "Caméra fermée. Ouvrez-la pour scanner le QR code."}
            </p>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {cameraOn ? (
            <button
              type="button"
              onClick={closeCamera}
              className={secondaryButtonClasses}
            >
              <XCircle aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Fermer la caméra
            </button>
          ) : (
            <button
              type="button"
              onClick={openCamera}
              disabled={cameraStarting || submitting}
              className={primaryButtonClasses}
            >
              <Camera aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              {cameraStarting ? "Ouverture…" : "Ouvrir la caméra"}
            </button>
          )}
        </div>

        {cameraError && (
          <div className="mt-3">
            <Notice tone="error">{cameraError}</Notice>
          </div>
        )}
      </div>

      <form
        onSubmit={handleManualSubmit}
        className="mt-4 border-t border-slate-200 pt-3"
      >
        <label htmlFor="student-qr-input" className={labelClasses}>
          Code de secours (si la caméra est indisponible)
        </label>
        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
          <input
            id="student-qr-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Ex. : SES-1-AB12CD34"
            className={`${inputClasses} mt-0 flex-1 font-mono uppercase`}
          />
          <button
            type="submit"
            disabled={submitting || !code.trim()}
            className={secondaryButtonClasses}
          >
            Valider le code
          </button>
        </div>
      </form>

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}
    </section>
  );
}

function TodayPlan({ todaySessions, todayLabel }) {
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

  const countLabel = `${todaySessions.length} ${
    todaySessions.length > 1 ? "séances" : "séance"
  }`;

  return (
    <section aria-labelledby="today-program-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Aujourd'hui
          </p>
          <h1
            id="today-program-title"
            className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]"
          >
            Programme d'aujourd'hui
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            {todayLabel}
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600">
          {countLabel}
        </span>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {rows.length > 0 ? (
          rows.map((row, index) =>
            row.kind === "pause" ? (
              <HomePauseRow key="pause" />
            ) : (
              <HomeSessionRow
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

function HomeNextSession({ nextSession, whenLabel }) {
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

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-snug text-slate-500 sm:text-xs">
        <span className="inline-flex items-center gap-1">
          <MapPin
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={1.8}
          />
          {nextSession.room}
        </span>
        <span aria-hidden="true" className="text-slate-300">
          •
        </span>
        <span className="inline-flex items-center gap-1">
          <UserRound
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={1.8}
          />
          {nextSession.teacher}
        </span>
      </div>
    </section>
  );
}

function HomeAbsencesCard({ studentMatricule, focusModule, onOpenJustificatifs }) {
  const { absenceRecords, absenceThreshold, exclusions, getStudentModuleStats } =
    useAppData();
  const stats = getStudentModuleStats(studentMatricule);
  const focusStat =
    stats.find((item) => item.name === focusModule) ?? stats[0];
  const overThreshold = stats.filter((item) => item.overThreshold);
  const atThreshold = stats.filter((item) => item.atThreshold);
  const studentExclusions = exclusions.filter(
    (item) => item.studentMatricule === studentMatricule,
  );
  const submittedJustifs = absenceRecords.filter(
    (item) => item.studentMatricule === studentMatricule && item.justificatif !== null,
  );

  const absences = focusStat?.unjustified ?? 0;
  const rate = focusStat?.rate ?? 0;
  const tone = getAbsenceTone(absences, absenceThreshold);
  const progress = Math.min((absences / absenceThreshold) * 100, 100);

  return (
    <section
      aria-labelledby="home-absences-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          id="home-absences-title"
          className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500"
        >
          Absences — {focusStat?.name ?? "Module"}
        </p>
        <button
          type="button"
          onClick={onOpenJustificatifs}
          className="text-xs font-medium text-accent hover:underline"
        >
          Déposer un justificatif →
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-2xl font-semibold tracking-tight text-night sm:text-3xl">
            {absences} {absences > 1 ? "absences" : "absence"}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Taux d'absentéisme : <span className="font-semibold text-night">{rate} %</span>
            {focusStat?.justified > 0 && ` · ${focusStat.justified} justifiée(s)`}
          </p>
        </div>
        <AbsenceBadge count={absences} rate={rate} threshold={absenceThreshold} />
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
          <span>Seuil d'alerte configurable</span>
          <span className="font-medium text-slate-600">
            {absences} / {absenceThreshold} absences autorisées
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={`Absences de ${focusStat?.name}`}
          aria-valuemin={0}
          aria-valuemax={absenceThreshold}
          aria-valuenow={absences}
          className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100"
        >
          <div
            className={`h-full rounded-full ${tone.bar}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {overThreshold.length > 0 && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={1.8}
          />
          <div>
            <p className="font-semibold">
              Seuil d'absences dépassé (P-06)
            </p>
            <p className="mt-0.5">
              Plus de {absenceThreshold} absences non justifiées en{" "}
              {overThreshold.map((item) => `${item.name} (${item.unjustified})`).join(", ")}.
              Le département (N1) a été alerté.
            </p>
          </div>
        </div>
      )}

      {atThreshold.length > 0 && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} />
          <div>
            <p className="font-semibold">Préavis : seuil d'absences atteint (P-05)</p>
            <p className="mt-0.5">
              {absenceThreshold} absences non justifiées en{" "}
              {atThreshold.map((item) => item.name).join(", ")} : une absence de plus
              alertera le chef de département.
            </p>
          </div>
        </div>
      )}

      {submittedJustifs.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Décisions sur vos justificatifs (N1)
            </p>
            <button
              type="button"
              onClick={onOpenJustificatifs}
              className="text-xs font-medium text-accent hover:underline"
            >
              Voir tout →
            </button>
          </div>
          <div className="mt-2.5 space-y-2">
            {submittedJustifs.map((record) => {
              const badge =
                JUSTIFICATIF_BADGES[record.status] ??
                JUSTIFICATIF_BADGES.en_attente;
              return (
                <div
                  key={record.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-night">
                      {record.module} · {record.date}
                    </p>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  {record.status === "justifiee" && record.justificatif?.reviewedAt && (
                    <p className="mt-1 text-[11px] text-[#166534]">
                      Accepté par {record.justificatif.reviewer} le{" "}
                      {record.justificatif.reviewedAt}
                      {record.justificatif.reviewReason
                        ? ` — ${record.justificatif.reviewReason}`
                        : ""}
                    </p>
                  )}
                  {record.status === "refusee" && record.justificatif?.reviewedAt && (
                    <p className="mt-1 text-[11px] text-[#991B1B]">
                      Refusé par {record.justificatif.reviewer} le{" "}
                      {record.justificatif.reviewedAt} — Motif :{" "}
                      {record.justificatif.reviewReason}
                    </p>
                  )}
                  {record.status === "en_attente" && (
                    <p className="mt-1 text-[11px] text-[#92400E]">
                      En cours d'examen par le Chef de département (N1).
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {studentExclusions.map((exc) => (
        <div
          key={exc.id}
          className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
        >
          <p className="font-semibold text-night">
            Procédure W3 ({exc.module}) —{" "}
            {exc.status === "confirmed"
              ? "Exclusion confirmée par le Doyen (N2)"
              : exc.status === "rejected"
                ? "Proposition rejetée par le Doyen (N2)"
                : "Proposition transmise au Doyen (N2)"}
          </p>
          <p className="mt-1 text-[11px] text-slate-600">
            Réf. PV : <span className="font-mono">{exc.verificationCode}</span>
          </p>
        </div>
      ))}
    </section>
  );
}

function HomeView({
  student,
  todaySessions,
  todayLabel,
  nextSession,
  whenLabel,
  onOpenJustificatifs,
}) {
  return (
    <>
      <StudentAnnouncements promo={student.promo} group={student.group} />
      <TodayPlan todaySessions={todaySessions} todayLabel={todayLabel} />
      <HomeNextSession nextSession={nextSession} whenLabel={whenLabel} />
      <StudentQrCheckIn student={student} />
      <HomeAbsencesCard
        studentMatricule={student.matricule}
        focusModule={nextSession?.module ?? "Algorithmique"}
        onOpenJustificatifs={onOpenJustificatifs}
      />
    </>
  );
}

function NextSessionBanner({ nextSession, statsByModule, threshold }) {
  if (!nextSession) return null;
  const slot =
    TIME_SLOTS.find((item) => item.id === nextSession.slot) ?? TIME_SLOTS[0];
  const stat = statsByModule.get(nextSession.module);
  const absences = stat?.unjustified ?? 0;
  const rate = stat?.rate ?? 0;

  return (
    <section
      aria-label="Prochaine séance"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold text-white">
              <Clock aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
              Prochaine séance
            </span>
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
              À {slot.start}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-night sm:text-lg">
              {nextSession.module}
            </h2>
            <TypeBadge type={nextSession.type} />
          </div>

          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 sm:text-xs">
            {slot.start} – {slot.end} · {nextSession.room} · {nextSession.teacher}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 lg:shrink-0">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Absences du module
            </p>
            <p className="mt-0.5 text-xs font-semibold text-night">
              {absences} ({rate}%) sur le semestre
            </p>
          </div>
          <AbsenceBadge count={absences} rate={rate} threshold={threshold} />
        </div>
      </div>
    </section>
  );
}

function WeekSchedule({
  studentSessions,
  nextSession,
  statsByModule,
  threshold,
}) {
  const [selectedDayId, setSelectedDayId] = useState(DAYS[0].id);
  const sessionMap = new Map(
    studentSessions.map((session) => [`${session.day}:${session.slot}`, session]),
  );
  const nextKey = nextSession ? `${nextSession.day}:${nextSession.slot}` : "";

  const selectedDay =
    DAYS.find((day) => day.id === selectedDayId) ?? DAYS[0];
  const selectedSessions = studentSessions.filter(
    (session) => session.day === selectedDayId,
  );
  const countLabel = `${selectedSessions.length} ${
    selectedSessions.length > 1 ? "séances" : "séance"
  }`;

  return (
    <>
      <NextSessionBanner
        nextSession={nextSession}
        statsByModule={statsByModule}
        threshold={threshold}
      />

      <div className="mt-6 hidden lg:block">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full table-fixed border-collapse">
            <caption className="sr-only">
              Emploi du temps de la semaine du {TEACHING_WEEK_RANGE}
            </caption>
            <colgroup>
              <col className="w-[100px]" />
              {DAYS.map((day) => (
                <col key={day.id} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="border-b border-e border-slate-200 bg-slate-50 px-3 py-3 text-start text-[11px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  Horaire
                </th>
                {DAYS.map((day) => (
                  <th
                    key={day.id}
                    scope="col"
                    className="border-b border-e border-slate-200 bg-slate-50 px-3 py-3 text-start last:border-e-0"
                  >
                    <span className="block text-[13px] font-semibold text-night">
                      {day.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                      {day.numeric} {day.monthShort}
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
                      className="whitespace-nowrap border-t border-e border-slate-200 px-3 py-2 text-start text-[11px] font-semibold text-slate-600"
                    >
                      {slot.start} – {slot.end}
                    </th>
                    <td
                      colSpan={5}
                      className="border-t border-slate-200 px-3 py-2 text-center"
                    >
                      <span className="inline-flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
                        <Coffee
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                          strokeWidth={1.8}
                        />
                        Pause
                      </span>
                    </td>
                  </tr>
                ) : (
                  <tr key={slot.id}>
                    <th
                      scope="row"
                      className="h-[112px] whitespace-nowrap border-t border-e border-slate-200 bg-slate-50 px-3 py-3 text-start align-top text-[11px] font-medium text-slate-600"
                    >
                      {slot.start} – {slot.end}
                    </th>
                    {DAYS.map((day) => {
                      const sessionKey = `${day.id}:${slot.id}`;
                      const session = sessionMap.get(sessionKey);
                      return (
                        <td
                          key={day.id}
                          className="h-[112px] border-t border-e border-slate-200 p-1.5 align-top last:border-e-0"
                        >
                          {session ? (
                            <SessionCard
                              session={session}
                              isNext={sessionKey === nextKey}
                              statsByModule={statsByModule}
                              threshold={threshold}
                            />
                          ) : (
                            <div className="flex h-[100px] items-center justify-center text-[11px] text-slate-500">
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
      </div>

      <div className="mt-6 lg:hidden">
        <div className="rounded-xl border border-slate-200 bg-white p-1.5">
          <div
            role="group"
            aria-label="Sélection du jour"
            className="grid grid-cols-5 gap-1"
          >
            {DAYS.map((day) => {
              const isSelected = day.id === selectedDayId;

              return (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setSelectedDayId(day.id)}
                  aria-pressed={isSelected}
                  className={`flex flex-col items-center justify-center rounded-lg px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white ${
                    isSelected
                      ? "bg-brand text-white"
                      : "text-slate-600 hover:bg-slate-50 hover:text-night"
                  }`}
                >
                  <span className="text-[11px] font-semibold">{day.short}</span>
                  <span
                    className={`mt-0.5 text-[10px] ${
                      isSelected ? "text-slate-300" : "text-slate-500"
                    }`}
                  >
                    {day.numeric}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-night">
                {selectedDay.label}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {selectedDay.numeric} {selectedDay.monthLong} · {countLabel}
              </p>
            </div>
          </div>

          {TIME_SLOTS.map((slot) => {
            const sessionKey = `${selectedDayId}:${slot.id}`;
            const session = sessionMap.get(sessionKey);

            return slot.isBreak ? (
              <div
                key={slot.id}
                className="flex items-center justify-between border-t border-slate-200 bg-[#F1F5F9] px-3 py-3"
              >
                <span className="text-[11px] font-semibold text-slate-600">
                  {slot.start} – {slot.end}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">
                  <Coffee
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                    strokeWidth={1.8}
                  />
                  Pause
                </span>
              </div>
            ) : (
              <div
                key={slot.id}
                className="flex gap-3 border-t border-slate-200 px-3 py-3 first:border-t-0"
              >
                <div className="w-12 shrink-0 pt-0.5">
                  <p className="text-[11px] font-semibold text-night">
                    {slot.start}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {slot.end}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  {session ? (
                    <SessionCard
                      session={session}
                      isNext={sessionKey === nextKey}
                      statsByModule={statsByModule}
                      threshold={threshold}
                    />
                  ) : (
                    <div className="flex min-h-[64px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 text-[11px] text-slate-500">
                      Aucun cours
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ScheduleLegend />
    </>
  );
}

function SemesterOverview({ studentSessions, statsByModule, threshold }) {
  const totalHours = MODULES.reduce((total, mod) => total + mod.hours, 0);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-night">
            Modules du semestre
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {MODULES.length} modules · {totalHours} heures
          </p>
        </div>
        <p className="text-xs text-slate-500">Semestre 1 · 2026 — 2027</p>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {MODULES.map((mod) => {
          const Icon = MODULE_ICONS[mod.name] ?? BookOpen;
          const modSessions = studentSessions.filter(
            (item) => item.module === mod.name,
          );
          const stat = statsByModule.get(mod.name);
          const teachers = [
            ...new Set(modSessions.map((item) => item.teacher)),
          ].join(" · ");
          const rooms = [
            ...new Set(modSessions.map((item) => item.room)),
          ].join(" · ");

          return (
            <article
              key={mod.code}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-night">
                  <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} />
                </span>
                <div className="flex items-center gap-1.5">
                  <AbsenceBadge
                    count={stat?.unjustified ?? 0}
                    rate={stat?.rate ?? 0}
                    threshold={threshold}
                  />
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold tracking-wide text-slate-500">
                    {mod.code}
                  </span>
                </div>
              </div>

              <h3 className="mt-4 text-[15px] font-semibold text-night">
                {mod.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {teachers || "Équipe pédagogique"}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {mod.types.map((type) => (
                  <TypeBadge key={type} type={type} />
                ))}
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-200 pt-4 text-[11px]">
                <div>
                  <dt className="font-medium uppercase tracking-wide text-slate-500">
                    Volume
                  </dt>
                  <dd className="mt-1 font-medium text-slate-700">
                    {mod.hours} h
                  </dd>
                </div>
                <div>
                  <dt className="font-medium uppercase tracking-wide text-slate-500">
                    Absentéisme
                  </dt>
                  <dd className="mt-1 font-medium text-slate-700">
                    {stat?.rate ?? 0} % ({stat?.unjustified ?? 0}/{threshold})
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="font-medium uppercase tracking-wide text-slate-500">
                    Salles
                  </dt>
                  <dd className="mt-1 text-slate-600">{rooms || "—"}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>
    </div>
  );
}

const JUSTIFICATIF_BADGES = {
  non_justifiee: {
    label: "Non justifiée",
    cls: "bg-[#FEE2E2] text-[#991B1B]",
  },
  en_attente: {
    label: "En attente (N1)",
    cls: "bg-[#FEF3C7] text-[#92400E]",
  },
  justifiee: {
    label: "Justificatif accepté",
    cls: "bg-[#DCFCE7] text-[#166534]",
  },
  refusee: {
    label: "Justificatif refusé",
    cls: "bg-[#FEE2E2] text-[#991B1B]",
  },
};

function StudentJustificatifsTab({ student }) {
  const {
    absenceRecords,
    absenceThreshold,
    getStudentModuleStats,
    submitJustificatif,
  } = useAppData();
  const [selectedId, setSelectedId] = useState("");
  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState(null);
  const fileInputRef = useRef(null);
  const uploadSectionRef = useRef(null);

  const myAbsences = absenceRecords.filter(
    (record) => record.studentMatricule === student.matricule,
  );
  const submittedJustifs = myAbsences.filter(
    (record) => record.justificatif !== null,
  );
  const acceptedCount = submittedJustifs.filter(
    (record) => record.status === "justifiee",
  ).length;
  const pendingCount = submittedJustifs.filter(
    (record) => record.status === "en_attente",
  ).length;
  const refusedCount = submittedJustifs.filter(
    (record) => record.status === "refusee",
  ).length;
  const stats = getStudentModuleStats(student.matricule);
  const eligibleAbsences = myAbsences.filter(
    (item) => item.status === "non_justifiee" || item.status === "refusee",
  );
  const activeTarget =
    eligibleAbsences.find((item) => item.id === selectedId) ??
    eligibleAbsences[0];

  function handleResubmit(absenceId) {
    setSelectedId(absenceId);
    setFeedback(null);
    uploadSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!activeTarget) {
      setFeedback({
        tone: "error",
        text: "Aucune absence à justifier n'est sélectionnée.",
      });
      return;
    }
    if (!file) {
      setFeedback({
        tone: "error",
        text: "Veuillez joindre un justificatif (PDF, JPG ou PNG).",
      });
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const fileProblem = validateJustificatifFile(file);
    if (fileProblem) {
      setFeedback({ tone: "error", text: fileProblem });
      return;
    }

    const receiptTs = submitJustificatif({
      absenceId: activeTarget.id,
      fileName: file.name,
      fileType: ext.toUpperCase(),
      note: note || "Certificat médical / pièce justificative",
      file,
    });

    setSelectedId("");
    setFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setNote("");
    setFeedback({
      tone: "success",
      text: `Justificatif transmis au département (N1). Accusé de réception horodaté : ${receiptTs}.`,
    });
  }

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Suivi d'assiduité · Workflow W2
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Justificatifs & Absentéisme
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Consultez vos taux d'absentéisme par module et déposez vos
          justificatifs pour validation par le chef de département (N1).
        </p>
      </div>

      {/* Taux d'absentéisme par module (P-04) */}
      <section
        aria-labelledby="rates-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2 id="rates-title" className="text-base font-semibold text-night">
          Taux d'absentéisme par module
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stats.map((mod) => {
            const tone = getAbsenceTone(mod.unjustified, absenceThreshold);
            return (
              <div
                key={mod.code}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[13px] font-semibold text-night">
                    {mod.name}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone.pill}`}
                  >
                    {mod.rate} %
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {mod.unjustified} non justifiée(s) · {mod.justified} justifiée(s)
                  {" · "}seuil {absenceThreshold}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Suivi des justificatifs déposés & décisions du Chef de département (N1) */}
      <section
        aria-labelledby="submitted-justifs-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="submitted-justifs-title"
              className="text-base font-semibold text-night"
            >
              Mes justificatifs déposés ({submittedJustifs.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Suivez en direct la décision du chef de département (Accepté ou
              Refusé).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[10px] font-semibold text-[#166534]">
              {acceptedCount} accepté{acceptedCount > 1 ? "s" : ""}
            </span>
            <span className="inline-flex items-center rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[10px] font-semibold text-[#92400E]">
              {pendingCount} en attente
            </span>
            <span className="inline-flex items-center rounded-full bg-[#FEE2E2] px-2.5 py-1 text-[10px] font-semibold text-[#991B1B]">
              {refusedCount} refusé{refusedCount > 1 ? "s" : ""}
            </span>
          </div>
        </div>

        {submittedJustifs.length > 0 ? (
          <div className="mt-4 space-y-3">
            {submittedJustifs.map((record) => {
              const badge =
                JUSTIFICATIF_BADGES[record.status] ??
                JUSTIFICATIF_BADGES.en_attente;

              return (
                <article
                  key={`sub-${record.id}`}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-night">
                        {record.module}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Absence du {record.date} · {record.slot}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Pièce jointe :{" "}
                        <span className="font-medium text-night">
                          {record.justificatif.fileName}
                        </span>{" "}
                        · Déposé le {record.justificatif.submittedAt}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.cls}`}
                    >
                      {record.status === "justifiee" && (
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      {record.status === "refusee" && (
                        <XCircle className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      {record.status === "en_attente" && (
                        <Clock className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      {badge.label}
                    </span>
                  </div>

                  {record.status === "justifiee" && (
                    <div className="mt-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#166534]">
                      <p className="font-semibold">
                        Accepté par {record.justificatif.reviewer ?? "Chef de département (N1)"}
                        {record.justificatif.reviewedAt
                          ? ` le ${record.justificatif.reviewedAt}`
                          : ""}
                      </p>
                      {record.justificatif.reviewReason && (
                        <p className="mt-1">
                          Observation : {record.justificatif.reviewReason}
                        </p>
                      )}
                      <p className="mt-1 text-[11px]">
                        Cette absence a été retirée de votre taux d'absentéisme.
                      </p>
                    </div>
                  )}

                  {record.status === "refusee" && (
                    <div className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                      <p className="font-semibold">
                        Refusé par {record.justificatif.reviewer ?? "Chef de département (N1)"}
                        {record.justificatif.reviewedAt
                          ? ` le ${record.justificatif.reviewedAt}`
                          : ""}
                      </p>
                      <p className="mt-1">
                        Motif du refus :{" "}
                        {record.justificatif.reviewReason || "Non précisé"}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleResubmit(record.id)}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#991B1B] transition-colors hover:bg-slate-50"
                      >
                        <FileUp className="h-3.5 w-3.5" strokeWidth={1.8} />
                        Déposer un nouveau justificatif
                      </button>
                    </div>
                  )}

                  {record.status === "en_attente" && (
                    <div className="mt-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                      <p className="font-semibold">
                        En attente de validation par le Chef de département (N1)
                      </p>
                      <p className="mt-1 text-[11px]">
                        Note transmise : {record.justificatif.note}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
            Vous n'avez encore déposé aucun justificatif. Utilisez le formulaire
            ci-dessous pour justifier une absence.
          </p>
        )}
      </section>

      {/* Formulaire dépôt justificatif (P-03) */}
      <section
        ref={uploadSectionRef}
        aria-labelledby="upload-justif-title"
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <h2
          id="upload-justif-title"
          className="inline-flex items-center gap-2 text-base font-semibold text-night"
        >
          <FileUp
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.8}
          />
          Déposer un justificatif d'absence
        </h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="justif-absence" className={labelClasses}>
                Absence concernée
              </label>
              <select
                id="justif-absence"
                value={activeTarget?.id ?? ""}
                onChange={(event) => setSelectedId(event.target.value)}
                disabled={eligibleAbsences.length === 0}
                className={inputClasses}
              >
                {eligibleAbsences.length > 0 ? (
                  eligibleAbsences.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.module} · {item.date} ({item.slot})
                      {item.status === "refusee" ? " — Refusé (à renvoyer)" : ""}
                    </option>
                  ))
                ) : (
                  <option value="">Aucune absence à justifier</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="justif-file" className={labelClasses}>
                Pièce justificative (PDF, JPG, PNG)
              </label>
              <input
                ref={fileInputRef}
                id="justif-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 file:me-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-night"
              />
            </div>
          </div>

          <div>
            <label htmlFor="justif-note" className={labelClasses}>
              Précision / Motif
            </label>
            <input
              id="justif-note"
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Ex. : Certificat médical délivré le 02/12/2026"
              className={inputClasses}
            />
          </div>

          <button
            type="submit"
            disabled={!activeTarget}
            className={primaryButtonClasses}
          >
            <FileCheck aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Envoyer à N1 (Chef de département)
          </button>

          {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
        </form>
      </section>

      {/* Liste des absences + timeline W2 */}
      <section aria-labelledby="my-absences-title" className="mt-6">
        <h2
          id="my-absences-title"
          className="text-base font-semibold text-night"
        >
          Historique des absences ({myAbsences.length})
        </h2>

        <div className="mt-3 space-y-3">
          {myAbsences.map((record) => {
            const badge =
              JUSTIFICATIF_BADGES[record.status] ??
              JUSTIFICATIF_BADGES.non_justifiee;
            return (
              <article
                key={record.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-night">
                      {record.module}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {record.date} · {record.slot}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Timeline W2 horodatée */}
                <ol className="mt-3 space-y-1.5 border-t border-slate-200 pt-3 text-[11px] text-slate-600">
                  <li>
                    1. Absence enregistrée (« non justifiée ») — {record.date}
                  </li>
                  <li>
                    2. Dépôt justificatif :{" "}
                    {record.justificatif
                      ? `${record.justificatif.fileName} (${record.justificatif.submittedAt})`
                      : "En attente de dépôt"}
                  </li>
                  <li>
                    3. Validation N1 :{" "}
                    {record.justificatif?.reviewedAt
                      ? `${record.status === "justifiee" ? "Accepté" : "Refusé"} le ${record.justificatif.reviewedAt}${
                          record.justificatif.reviewReason
                            ? ` — ${record.justificatif.reviewReason}`
                            : ""
                        }`
                      : "En attente"}
                  </li>
                </ol>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}

/* Validation W2 côté client — miroir de backend/src/upload.js (justificatifUpload). */
const JUSTIFICATIF_MAX_BYTES = 10 * 1024 * 1024;
const JUSTIFICATIF_TYPES = {
  pdf: ["application/pdf"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  png: ["image/png"],
};

function validateJustificatifFile(file) {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mimes = JUSTIFICATIF_TYPES[ext];
  if (!mimes || (file.type && !mimes.includes(file.type))) {
    return "Format non accepté. Formats autorisés : PDF, JPG, JPEG, PNG.";
  }
  if (file.size === 0) return "Fichier vide refusé (0 octet).";
  if (file.size > JUSTIFICATIF_MAX_BYTES) {
    return "Fichier trop volumineux : 10 Mo maximum pour un justificatif.";
  }
  return "";
}

/** Identifiant de ressource transmis par lien direct (?resource=<id>). */
function readResourceDeepLink() {
  if (typeof window === "undefined") return "";
  const id = new URLSearchParams(window.location.search).get("resource") ?? "";
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : "";
}

function ResourceDeepLinkNotice({ resourceId, onDismiss }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let cancelled = false;
    api.resources.checkAccess(resourceId).then((result) => {
      if (!cancelled) setState({ loading: false, ...result });
    });
    return () => {
      cancelled = true;
    };
  }, [resourceId]);

  function dismiss() {
    const url = new URL(window.location.href);
    url.searchParams.delete("resource");
    window.history.replaceState(null, "", url.toString());
    onDismiss();
  }

  return (
    <section
      aria-live="polite"
      aria-labelledby="m3-deeplink-title"
      className={`mt-4 rounded-xl border p-4 sm:p-5 ${
        state.loading
          ? "border-slate-200 bg-white"
          : state.ok
            ? "border-[#BBF7D0] bg-[#F0FDF4]"
            : "border-[#FECACA] bg-[#FEF2F2]"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="m3-deeplink-title"
            className={`inline-flex items-center gap-2 text-sm font-semibold ${
              state.loading ? "text-night" : state.ok ? "text-[#166534]" : "text-[#991B1B]"
            }`}
          >
            <ShieldAlert aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            {state.loading
              ? "Vérification du lien direct…"
              : state.ok
                ? "Accès autorisé"
                : state.status === 403
                  ? "403 Accès refusé"
                  : `Lien inaccessible (HTTP ${state.status || "—"})`}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
            Ressource <span className="font-mono text-[11px]">{resourceId}</span>
            {state.loading ? "" : ` — ${state.message}`}
          </p>
          {!state.loading && state.status === 403 && (
            <p className="mt-1 text-xs text-slate-600">
              Le serveur a vérifié votre promotion et votre groupe : cette
              tentative est consignée dans le journal d'audit.
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {state.ok && (
            <button
              type="button"
              onClick={() => api.resources.download(resourceId, `${resourceId}.pdf`)}
              className={secondaryButtonClasses}
            >
              Télécharger
            </button>
          )}
          <button type="button" onClick={dismiss} className={secondaryButtonClasses}>
            Fermer
          </button>
        </div>
      </div>
    </section>
  );
}

function StudentResources({ user, deepLinkId = "", onDeepLinkDone = () => {} }) {
  const { resources } = useAppData();
  const [selectedModule, setSelectedModule] = useState("Tous les modules");
  const [accessError, setAccessError] = useState("");
  const [accessTest, setAccessTest] = useState(null);
  const [testingAccess, setTestingAccess] = useState(false);

  async function runDirectLinkTest() {
    setTestingAccess(true);
    const result = await api.resources.checkAccess("res-1");
    setAccessTest(result);
    setTestingAccess(false);
  }

  const accessible = resources.filter((resource) =>
    canAccessResource(resource, user),
  );
  const restricted = resources.filter(
    (resource) => !canAccessResource(resource, user),
  );

  const moduleNames = [
    "Tous les modules",
    ...new Set(accessible.map((item) => item.module)),
  ];
  const visible = accessible.filter(
    (item) =>
      selectedModule === "Tous les modules" || item.module === selectedModule,
  );

  function tryOpenResource(resource) {
    if (!canAccessResource(resource, user)) {
      setAccessError(
        `Accès refusé (R-03) : la ressource « ${resource.title} » est réservée au ${resource.group}. Vous êtes inscrit dans ${user.group}.`,
      );
      return;
    }
    setAccessError("");
  }

  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Informatique → {user.promo} → {user.group}
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Ressources pédagogiques
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Organisation par spécialité, niveau et module. L'accès est réservé
          aux étudiants inscrits dans le groupe ciblé.
        </p>
      </div>

      {deepLinkId && (
        <ResourceDeepLinkNotice resourceId={deepLinkId} onDismiss={onDeepLinkDone} />
      )}

      <section
        aria-labelledby="m3-access-test-title"
        className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="m3-access-test-title"
              className="inline-flex items-center gap-2 text-sm font-semibold text-night"
            >
              <ShieldAlert
                aria-hidden="true"
                className="h-4 w-4 text-accent"
                strokeWidth={1.8}
              />
              Test M3 — Accès direct protégé
            </h2>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-600">
              Ce bouton appelle directement{" "}
              <span className="font-mono text-[11px]">
                GET /api/resources/res-1/download
              </span>{" "}
              (ressource du Groupe 1) avec votre jeton actuel. Connecté en{" "}
              {user.group}, le serveur doit répondre <strong>403</strong> avec le
              message d'inscription au module.
            </p>
          </div>
          <button
            type="button"
            onClick={runDirectLinkTest}
            disabled={testingAccess}
            className={secondaryButtonClasses}
          >
            <ShieldAlert
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.8}
            />
            {testingAccess ? "Vérification…" : "Tester l'accès direct"}
          </button>
        </div>

        {accessTest && (
          <div className="mt-3 space-y-2">
            <p className="font-mono text-[11px] text-slate-600">
              HTTP {accessTest.status} —{" "}
              {accessTest.ok ? "accès autorisé" : "accès refusé"}
            </p>
            <Notice tone={accessTest.ok ? "success" : "error"}>
              {accessTest.message}
            </Notice>
          </div>
        )}
      </section>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {moduleNames.map((mod) => (
          <button
            key={mod}
            type="button"
            onClick={() => setSelectedModule(mod)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              selectedModule === mod
                ? "border-brand bg-brand text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-night"
            }`}
          >
            {mod}
          </button>
        ))}
      </div>

      {accessError && (
        <div className="mt-4">
          <Notice tone="error">{accessError}</Notice>
        </div>
      )}

      {visible.length > 0 ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((resource) => (
            <article
              key={resource.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-night">
                  <FileText
                    aria-hidden="true"
                    className="h-5 w-5"
                    strokeWidth={1.8}
                  />
                </span>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-500">
                  v{resource.version}
                </span>
              </div>

              <h2 translate="no" dir="auto" className="mt-4 text-[15px] font-semibold text-night">
                {resource.title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {resource.specialty ?? "Informatique"} · {resource.module} ·{" "}
                {resource.type} · {resource.size}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600">
                  {resource.promo}
                </span>
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600">
                  {resource.group}
                </span>
              </div>

              <p className="mt-3 text-[10px] text-slate-500">
                Mis à jour le {resource.createdAt}
              </p>

              <details className="mt-4 border-t border-slate-200 pt-3">
                <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
                  <History
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                    strokeWidth={1.8}
                  />
                  Historique des versions
                </summary>
                <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                  {resource.history.map((entry) => (
                    <li key={entry.version}>
                      v{entry.version} — {entry.date}
                    </li>
                  ))}
                </ul>
              </details>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500">
          Aucune ressource disponible pour ce filtre.
        </div>
      )}

      {/* Contrôle d'accès par lien direct (R-03) */}
      {restricted.length > 0 && (
        <section
          aria-labelledby="restricted-test-title"
          className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <h2
            id="restricted-test-title"
            className="inline-flex items-center gap-2 text-sm font-semibold text-night"
          >
            <ShieldAlert
              aria-hidden="true"
              className="h-4 w-4 text-amber-600"
              strokeWidth={1.8}
            />
            Ressources d'autres groupes — Vérification lien direct (R-03)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Tenter d'ouvrir un support destiné à un autre groupe déclenche un
            refus explicite.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {restricted.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => tryOpenResource(res)}
                className={secondaryButtonClasses}
              >
                <Lock aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                Ouvrir « <span translate="no">{res.title}</span> » ({res.group})
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function StudentProfileTab({ user, onLogout, onOpenGrades }) {
  return (
    <>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Compte étudiant (A1)
        </p>
        <h1 className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]">
          Profil & PROGRES (lecture seule)
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          Informations académiques, consultation des résultats PROGRES en
          lecture seule et accès CEIL.
        </p>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-night">Identité</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Nom complet
              </dt>
              <dd className="mt-1 text-sm font-medium text-night">
                {user.name}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Matricule
              </dt>
              <dd className="mt-1 font-mono text-sm text-night">
                {user.matricule}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Filière / Niveau
              </dt>
              <dd className="mt-1 text-sm text-night">{user.level}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Groupe
              </dt>
              <dd className="mt-1 text-sm text-night">{user.group}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-night">
              Relevé PROGRES
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
              <Lock className="h-3 w-3" strokeWidth={1.8} />
              Lecture seule
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Les notes sont saisies exclusivement sur PROGRES. Aucune modification
            n'est possible dans R2.
          </p>
          <StudentProgresSummary user={user} onOpenGrades={onOpenGrades} />
          <a
            href="#ceil"
            onClick={(e) => e.preventDefault()}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
            CEIL — Centre d'Enseignement Intensif des Langues
          </a>
        </section>
      </div>

      <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <p className="text-xs text-slate-600">
          Profil étudiant ({user.role}) · Session sécurisée.
        </p>
        <button type="button" onClick={onLogout} className={secondaryButtonClasses}>
          <LogOut aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          Déconnexion
        </button>
      </div>
    </>
  );
}

export default function Dashboard({ user, onLogout }) {
  const {
    sessions,
    edtStatus,
    absenceThreshold,
    getStudentModuleStats,
  } = useAppData();
  const [resourceDeepLink, setResourceDeepLink] = useState(readResourceDeepLink);
  const [activeTab, setActiveTab] = useState(() =>
    readResourceDeepLink() ? "resources" : "home",
  );
  const [view, setView] = useState("week");
  useNotificationNavigation(
    TABS.map((tab) => tab.id),
    setActiveTab,
    { edt: "schedule", emd: "schedule", rattrapages: "schedule", absences: "justificatifs", exclusions: "home" },
  );
  const [exportNotice, setExportNotice] = useState("");

  async function handleExport(kind) {
    if (!studentPromo || !studentGroup) return;
    const query = `?promo=${encodeURIComponent(studentPromo)}&group=${encodeURIComponent(studentGroup)}`;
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

  const studentName = user?.name ?? "Sadaoui Mohamed Chafik";
  const studentLevel = user?.level ?? "Licence 3 — Informatique";
  const studentPromo = user?.promo ?? "Licence 3";
  const studentGroup = user?.group ?? "Groupe 1";
  const student = {
    ...user,
    name: studentName,
    level: studentLevel,
    promo: studentPromo,
    group: studentGroup,
    matricule: user?.matricule ?? "202331045891",
  };

  const studentSessions = sessions.filter(
    (item) => item.promo === studentPromo && item.group === studentGroup,
  );
  const now = new Date();
  const todayDayId = JS_DAY_IDS[now.getDay()];
  const todaySessions = studentSessions
    .filter((item) => item.day === todayDayId)
    .sort((a, b) => SLOT_INDEX.get(a.slot) - SLOT_INDEX.get(b.slot));
  const todayLabel = capitalizeLabel(
    new Intl.DateTimeFormat(currentLocale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(now),
  );
  const nextMatch = findNextSessionFor(studentSessions, now);
  const nextSession = nextMatch?.session ?? null;
  const whenLabel = formatWhenLabel(nextMatch, now);

  const statsList = getStudentModuleStats(student.matricule);
  const statsByModule = new Map(statsList.map((item) => [item.name, item]));

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={student}
        subtitle="Portail Universitaire Interactif"
        roleLabel={`${student.profile ?? "Étudiant"} • ${studentGroup}`}
        mobileMeta="Semestre 1"
        onGoHome={() => setActiveTab("home")}
        onLogout={onLogout}
        nav={{ tabs: TABS, activeTab: activeTab, onSelect: setActiveTab }}
      />

      <PortalLayout
        tabs={TABS}
        activeTab={activeTab}
        onSelect={setActiveTab}
        strip={
          <>
              <section
                aria-label="Informations étudiant"
                className="border-b border-slate-200 bg-white"
              >
                <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-night">
                      <UserRound
                        aria-hidden="true"
                        className="h-4 w-4"
                        strokeWidth={1.8}
                      />
                    </span>
                    <p className="truncate text-sm font-semibold tracking-tight text-night sm:text-[15px]">
                      {studentName}
                    </p>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                      <GraduationCap
                        aria-hidden="true"
                        className="h-3 w-3 text-slate-500"
                        strokeWidth={1.8}
                      />
                      {studentLevel}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                      <UserRound
                        aria-hidden="true"
                        className="h-3 w-3 text-slate-500"
                        strokeWidth={1.8}
                      />
                      {studentGroup}
                    </span>
                  </div>
                </div>
              </section>
          </>
        }
      >
        {activeTab === "home" && (
          <HomeView
            student={student}
            todaySessions={todaySessions}
            todayLabel={todayLabel}
            nextSession={nextSession}
            whenLabel={whenLabel}
            onOpenJustificatifs={() => setActiveTab("justificatifs")}
          />
        )}

        {activeTab === "schedule" && (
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
                    ? `Semaine du ${TEACHING_WEEK_RANGE} · Semestre 1.`
                    : "Vue d'ensemble du semestre 1 · 6 modules, 225 heures."}
                </p>
              </div>

              <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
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
                      onClick={() => setView(option.id)}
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
                <EdtStatusBadge status={edtStatus} />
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
                  <CalendarDays
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.8}
                  />
                  .ics
                </button>
              </div>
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
              <WeekSchedule
                studentSessions={studentSessions}
                nextSession={nextSession}
                statsByModule={statsByModule}
                threshold={absenceThreshold}
              />
            ) : (
              <SemesterOverview
                studentSessions={studentSessions}
                statsByModule={statsByModule}
                threshold={absenceThreshold}
              />
            )}
          </>
        )}

        {activeTab === "schedule" && <ExamsSection user={{ ...student, role: "A1" }} />}

        {activeTab === "justificatifs" && (
          <StudentJustificatifsTab student={student} />
        )}

        {activeTab === "resources" && (
          <StudentResources
            user={student}
            deepLinkId={resourceDeepLink}
            onDeepLinkDone={() => setResourceDeepLink("")}
          />
        )}

        {activeTab === "notes" && <StudentGradesView user={student} />}

        {activeTab === "profil" && (
          <StudentProfileTab
            user={student}
            onLogout={onLogout}
            onOpenGrades={() => {
              setActiveTab("notes");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}
      </PortalLayout>
    </div>
  );
}
