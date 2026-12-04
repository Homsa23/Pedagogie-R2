import { useRef, useState } from "react";
import {
  BookOpen,
  Clock,
  FileText,
  FileUp,
  FolderUp,
  GraduationCap,
  History,
  LogOut,
  Mail,
  Megaphone,
  QrCode,
  RefreshCw,
  Send,
  UserRound,
} from "lucide-react";
import {
  GROUPS,
  MODULES,
  PROMOS,
  useAppData,
} from "./AppData";
import {
  BottomTabBar,
  Notice,
  PortalHeader,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { MessagesTab } from "./Messaging";
import { TeacherGradesView } from "./ProgresGrades";
import { TeacherHome, TeacherPedagogy } from "./r2/TeacherR2";

const TEACHER_MODULES = MODULES.slice(0, 3);

const TEACHER_TABS = [
  { id: "pedagogie", label: "Pédagogie", icon: QrCode },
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
function formatFileSize(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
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
  const [activeTab, setActiveTab] = useState("home");
  const [section, setSection] = useState("appel");

  function goHome() {
    setActiveTab("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openSection(id) {
    setSection(id);
    setActiveTab("pedagogie");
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
      />

      <TeacherInfoStrip user={user} />

      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-24 sm:px-6 lg:pt-8">
        {activeTab === "home" && (
          <>
            <TeacherHome onOpen={openSection} />
            <AnnouncementSection user={user} />
          </>
        )}

        {activeTab === "pedagogie" && <TeacherPedagogy section={section} onSection={setSection} />}

        <div className={activeTab === "resources" ? "" : "hidden"}>
          <TeacherResourcesTab user={user} />
        </div>

        {activeTab === "notes" && <TeacherGradesView user={user} />}

        {activeTab === "messages" && <MessagesTab user={user} />}

        {activeTab === "profil" && <TeacherProfileTab user={user} onLogout={onLogout} />}
      </main>

      <BottomTabBar tabs={TEACHER_TABS} activeTab={activeTab} onSelect={setActiveTab} />
    </div>
  );
}
