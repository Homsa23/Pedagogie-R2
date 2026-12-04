import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  CalendarDays,
  Camera,
  ExternalLink,
  FileCheck,
  FileText,
  FolderOpen,
  GraduationCap,
  History,
  Home,
  Lock,
  LogOut,
  Megaphone,
  QrCode,
  ScanLine,
  ShieldAlert,
  UserRound,
  XCircle,
} from "lucide-react";
import { canAccessResource, useAppData } from "./AppData";
import {
  BottomTabBar,
  Notice,
  PortalHeader,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api } from "./services/api";
import { StudentGradesView } from "./ProgresGrades";
import { r2 } from "./r2/api";
import { StudentHome, StudentPedagogy } from "./r2/StudentR2";

const TABS = [
  { id: "home", label: "Accueil", icon: Home },
  { id: "edt", label: "Emploi du temps", shortLabel: "EDT", icon: CalendarDays },
  { id: "absences", label: "Absences", icon: FileCheck },
  { id: "resources", label: "Ressources", icon: FolderOpen },
  { id: "notes", label: "Mes notes", shortLabel: "Notes", icon: GraduationCap },
  { id: "profil", label: "Profil", icon: UserRound },
];

const PEDAGOGY_SECTIONS = new Set(["edt", "absences", "emd"]);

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

// Code d'appel CDC v2.0 : R2:<séance datée>:<jeton tournant 20 s>.
const QR_PAYLOAD_PATTERN = /^R2:[A-Z0-9_-]+:[A-Z0-9.]+$/i;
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

function StudentQrCheckIn({ onScanned }) {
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
      const res = await r2.rollcall.scan(rawCode.trim());
      setFeedback({ tone: "success", text: `Présence enregistrée — ${res.session}.` });
      setCode("");
      onScanned?.();
    } catch (error) {
      setFeedback({
        tone: "error",
        text: error.status === 0 ? "Vérification impossible pour le moment. Réessayez." : error.message,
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
      </div>

      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
        Ouvrez la caméra et visez le QR code affiché par l'enseignant (nouveau
        code toutes les 20 s). Un code expiré, un second scan, un appel clôturé
        ou une séance où vous n'êtes pas inscrit sont refusés.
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
            placeholder="Ex. : R2:ds-…:AB12CD34.EF56"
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

function StudentProfileTab({ user, onLogout }) {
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
          <ul className="mt-3 space-y-2 text-xs">
            <li className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="font-medium text-night">Algorithmique</span>
              <span className="font-mono font-semibold text-night">14,50 / 20</span>
            </li>
            <li className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="font-medium text-night">Bases de Données</span>
              <span className="font-mono font-semibold text-night">15,25 / 20</span>
            </li>
          </ul>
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
  const [resourceDeepLink, setResourceDeepLink] = useState(readResourceDeepLink);
  const [activeTab, setActiveTab] = useState(() =>
    readResourceDeepLink() ? "resources" : "home",
  );
  const [homeKey, setHomeKey] = useState(0);

  const studentName = user?.name ?? "Étudiant";
  const studentLevel = user?.level ?? "Licence 3";
  const studentGroup = user?.group ?? "";
  const student = { ...user, name: studentName, level: studentLevel, group: studentGroup };

  function open(tab) {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={student}
        subtitle="Portail Universitaire Interactif"
        roleLabel={`${student.profile ?? "Étudiant"}${studentGroup ? ` • ${studentGroup}` : ""}`}
        mobileMeta="Semestre 1"
        onGoHome={() => open("home")}
        onLogout={onLogout}
      />

      <section aria-label="Informations étudiant" className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-night">
              <UserRound aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <p className="truncate text-sm font-semibold tracking-tight text-night sm:text-[15px]">{studentName}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
              <GraduationCap aria-hidden="true" className="h-3 w-3 text-slate-500" strokeWidth={1.8} />
              {studentLevel}
            </span>
            {studentGroup && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                <UserRound aria-hidden="true" className="h-3 w-3 text-slate-500" strokeWidth={1.8} />
                {studentGroup}
              </span>
            )}
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-24 sm:px-6 lg:pt-8">
        {activeTab === "home" && (
          <>
            <StudentAnnouncements promo={user?.promo} group={user?.group} />
            <div className="mt-6">
              <StudentHome
                key={homeKey}
                onOpen={open}
                scanner={<StudentQrCheckIn onScanned={() => setHomeKey((k) => k + 1)} />}
              />
            </div>
          </>
        )}

        {PEDAGOGY_SECTIONS.has(activeTab) && <StudentPedagogy section={activeTab} onSection={open} />}

        {activeTab === "resources" && (
          <StudentResources
            user={student}
            deepLinkId={resourceDeepLink}
            onDeepLinkDone={() => setResourceDeepLink("")}
          />
        )}

        {activeTab === "notes" && <StudentGradesView user={student} />}

        {activeTab === "profil" && <StudentProfileTab user={student} onLogout={onLogout} />}
      </main>

      <BottomTabBar tabs={TABS} activeTab={activeTab === "emd" ? "absences" : activeTab} onSelect={open} />
    </div>
  );
}
