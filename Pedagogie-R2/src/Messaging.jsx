import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Inbox,
  Paperclip,
  Reply,
  Send,
  X,
} from "lucide-react";
import { MESSAGING_DIRECTORY, useAppData } from "./AppData";
import {
  Notice,
  inputClasses,
  labelClasses,
  primaryButtonClasses,
  secondaryButtonClasses,
} from "./PortalShared";
import { api, isBackendConnected } from "./services/api";

/* -------------------------------------------------------------------------- */
/*  Messagerie hiérarchique N3 → N2 → N1 → A2                                  */
/*  Descendant : envoi libre. Ascendant : réponse uniquement.                  */
/*  Les mêmes règles sont appliquées côté serveur (403 hors hiérarchie).      */
/* -------------------------------------------------------------------------- */

const DOWNWARD = { N3: "N2", N2: "N1", N1: "A2" };
const UPWARD = { N2: "N3", N1: "N2", A2: "N1" };
const HIERARCHY = ["N3", "N2", "N1", "A2"];

export const ROLE_LABELS = {
  N3: "Recteur",
  N2: "Doyen",
  N1: "Chef de département",
  A2: "Enseignant",
};

const ROLE_BADGES = {
  N3: "border-brand bg-brand text-white",
  N2: "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]",
  N1: "border-brand-200 bg-brand-50 text-brand-700",
  A2: "border-slate-300 bg-slate-100 text-slate-700",
};

const ALL_TEACHERS = "__all__";
const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPTED_EXT = [".pdf", ".doc", ".docx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png"];
const ACCEPT_ATTR = ACCEPTED_EXT.join(",");
const POLL_MS = 15000;

function canReplyTo(message, user) {
  if (message.senderMatricule === user.matricule) return false;
  return (
    DOWNWARD[user.role] === message.senderRole ||
    UPWARD[user.role] === message.senderRole
  );
}

function visibleTo(message, user) {
  return (
    message.senderMatricule === user.matricule ||
    (message.recipientRole === user.role &&
      (!message.recipientMatricule || message.recipientMatricule === user.matricule))
  );
}

function fileExtension(name) {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
}

function isImage(attachment) {
  return /^image\//.test(attachment?.mimeType ?? "") ||
    [".jpg", ".jpeg", ".png"].includes(fileExtension(attachment?.fileName ?? ""));
}

function isPdf(attachment) {
  return attachment?.mimeType === "application/pdf" ||
    fileExtension(attachment?.fileName ?? "") === ".pdf";
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

function RoleBadge({ role }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
        ROLE_BADGES[role] ?? "border-slate-200 bg-slate-50 text-slate-600"
      }`}
    >
      {ROLE_LABELS[role] ?? role} · {role}
    </span>
  );
}

function HierarchyStrip({ role }) {
  return (
    <ol
      aria-label="Hiérarchie de la messagerie"
      className="mt-4 flex flex-wrap items-center gap-1.5 text-[11px]"
    >
      {HIERARCHY.map((item, index) => {
        const isMe = item === role;
        const linked = DOWNWARD[role] === item || UPWARD[role] === item;
        return (
          <li key={item} className="inline-flex items-center gap-1.5">
            <span
              className={`rounded-full border px-2.5 py-1 font-medium ${
                isMe
                  ? "border-brand bg-brand text-white"
                  : linked
                    ? "border-accent bg-brand-50 text-accent"
                    : "border-slate-200 bg-white text-slate-400"
              }`}
            >
              {ROLE_LABELS[item]} ({item})
            </span>
            {index < HIERARCHY.length - 1 && (
              <ArrowRight
                aria-hidden="true"
                className="h-3 w-3 text-slate-300"
                strokeWidth={2}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function AttachmentBlock({ message, onFeedback }) {
  const attachment = message.attachment;
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const createdUrl = useRef(null);

  useEffect(
    () => () => {
      if (createdUrl.current) URL.revokeObjectURL(createdUrl.current);
    },
    [],
  );

  if (!attachment) return null;
  const previewable = isImage(attachment) || isPdf(attachment);
  const available = attachment.available !== false;

  async function resolveUrl() {
    if (attachment.localUrl) return attachment.localUrl;
    if (createdUrl.current) return createdUrl.current;
    const blob = await api.messages.attachmentBlob(message.id);
    createdUrl.current = URL.createObjectURL(blob);
    return createdUrl.current;
  }

  async function handleDownload() {
    setBusy(true);
    try {
      if (attachment.localUrl) {
        const link = document.createElement("a");
        link.href = attachment.localUrl;
        link.download = attachment.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        await api.messages.download(message.id, attachment.fileName);
      }
    } catch (error) {
      onFeedback({ tone: "error", text: `Téléchargement impossible : ${error.message}` });
    } finally {
      setBusy(false);
    }
  }

  async function togglePreview() {
    if (preview) {
      setPreview(null);
      return;
    }
    setBusy(true);
    try {
      setPreview(await resolveUrl());
    } catch (error) {
      onFeedback({ tone: "error", text: `Aperçu impossible : ${error.message}` });
    } finally {
      setBusy(false);
    }
  }

  const Icon = isImage(attachment) ? ImageIcon : FileText;

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex min-w-0 flex-1 items-center gap-2 text-[12px] text-night">
          <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.8} />
          <span className="truncate font-medium">{attachment.fileName}</span>
          <span className="shrink-0 font-mono text-[10px] text-slate-500">
            {attachment.size}
          </span>
        </span>
        {available ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {previewable && (
              <button
                type="button"
                onClick={togglePreview}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-night disabled:opacity-50"
              >
                {preview ? (
                  <EyeOff aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                ) : (
                  <Eye aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
                )}
                {preview ? "Masquer" : "Aperçu"}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-night disabled:opacity-50"
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.8} />
              Télécharger
            </button>
          </div>
        ) : (
          <span className="text-[10px] text-slate-500">Fichier non disponible</span>
        )}
      </div>

      {preview && (
        <div className="mt-2.5 overflow-hidden rounded-md border border-slate-200 bg-white">
          {isImage(attachment) ? (
            <img
              src={preview}
              alt={`Aperçu de ${attachment.fileName}`}
              className="mx-auto max-h-80 w-auto object-contain"
            />
          ) : (
            <>
              <iframe
                src={preview}
                title={`Aperçu de ${attachment.fileName}`}
                className="hidden h-96 w-full sm:block"
              />
              <a
                href={preview}
                target="_blank"
                rel="noreferrer"
                className="block px-3 py-2 text-[11px] font-medium text-accent hover:underline"
              >
                Ouvrir le PDF dans un nouvel onglet
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MessageCard({ message, user, onReply, onFeedback }) {
  const sent = message.senderMatricule === user.matricule;
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-[13px] font-semibold text-night">
              {sent ? "Vous" : message.senderName}
            </p>
            <RoleBadge role={message.senderRole} />
          </div>
          <p className="mt-1 inline-flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
            <ArrowRight aria-hidden="true" className="h-3 w-3" strokeWidth={2} />
            {message.recipientLabel}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              sent ? "bg-slate-100 text-slate-600" : "bg-brand-50 text-accent"
            }`}
          >
            {sent ? "Envoyé" : "Reçu"}
          </span>
          <time className="text-[10px] text-slate-500" dateTime={message.createdAtIso}>
            {message.createdAt}
          </time>
        </div>
      </div>

      <h3 className="mt-3 text-[13px] font-semibold text-night">
        {message.parentId ? "RE : " : ""}
        {message.subject}
      </h3>
      <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-slate-700">
        {message.body}
      </p>

      <AttachmentBlock message={message} onFeedback={onFeedback} />

      {canReplyTo(message, user) && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => onReply(message)}
            className={secondaryButtonClasses}
          >
            <Reply aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
            Répondre
          </button>
        </div>
      )}
    </article>
  );
}

export function MessagesTab({ user, initialRecipient = null, initialSubject = "" }) {
  const { messages: localMessages, sendLocalMessage } = useAppData();
  const online = isBackendConnected();
  const [remoteMessages, setRemoteMessages] = useState(null);
  const [filter, setFilter] = useState("received");
  const [feedback, setFeedback] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  // Destinataire / objet pré-remplis (ex. doyen → chef de département d'un module sans enseignant).
  const [recipient, setRecipient] = useState(initialRecipient ?? "");
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState("");
  const [file, setFile] = useState(null);
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef(null);
  const formRef = useRef(null);

  const targetRole = DOWNWARD[user.role];
  const canCompose = Boolean(targetRole);
  const recipientOptions = targetRole
    ? MESSAGING_DIRECTORY.filter((item) => item.role === targetRole)
    : [];

  useEffect(() => {
    if (!recipient && recipientOptions.length > 0) {
      setRecipient(targetRole === "A2" ? ALL_TEACHERS : recipientOptions[0].matricule);
    }
  }, [recipient, recipientOptions, targetRole]);

  useEffect(() => {
    if (!online) return undefined;
    let active = true;
    async function load() {
      try {
        const data = await api.messages.list();
        if (active && Array.isArray(data)) setRemoteMessages(data);
      } catch {
        /* API indisponible : affichage des messages locaux */
      }
    }
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [online, user.matricule]);

  const allMessages = (
    online && remoteMessages ? remoteMessages : localMessages.filter((m) => visibleTo(m, user))
  )
    .slice()
    .sort((a, b) => String(b.createdAtIso).localeCompare(String(a.createdAtIso)));
  const received = allMessages.filter((m) => m.senderMatricule !== user.matricule);
  const sent = allMessages.filter((m) => m.senderMatricule === user.matricule);
  const shown = filter === "received" ? received : filter === "sent" ? sent : allMessages;

  function resetForm() {
    setSubject("");
    setBody("");
    setFile(null);
    setReplyTo(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFile(event) {
    const picked = event.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      return;
    }
    if (!ACCEPTED_EXT.includes(fileExtension(picked.name))) {
      setFeedback({
        tone: "error",
        text: "Format non autorisé. Formats acceptés : PDF, DOC/DOCX, PPT/PPTX, JPG, PNG.",
      });
      event.target.value = "";
      setFile(null);
      return;
    }
    if (picked.size > MAX_BYTES) {
      setFeedback({ tone: "error", text: "Pièce jointe trop volumineuse : 20 Mo maximum." });
      event.target.value = "";
      setFile(null);
      return;
    }
    setFeedback(null);
    setFile(picked);
  }

  function startReply(message) {
    setReplyTo(message);
    setSubject(message.subject.replace(/^RE\s*:\s*/i, ""));
    setBody("");
    setFeedback(null);
    window.requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function resolveRecipient() {
    if (replyTo) {
      const entry = MESSAGING_DIRECTORY.find(
        (item) => item.matricule === replyTo.senderMatricule,
      );
      return {
        recipientRole: replyTo.senderRole,
        recipientMatricule: replyTo.senderMatricule,
        recipientLabel: `${entry?.name ?? replyTo.senderName} (${ROLE_LABELS[replyTo.senderRole]})`,
      };
    }
    if (recipient === ALL_TEACHERS) {
      return {
        recipientRole: "A2",
        recipientMatricule: null,
        recipientLabel: "Tous les enseignants",
      };
    }
    const entry = recipientOptions.find((item) => item.matricule === recipient);
    return {
      recipientRole: targetRole,
      recipientMatricule: entry?.matricule ?? null,
      recipientLabel: entry
        ? `${entry.name} (${ROLE_LABELS[targetRole]})`
        : ROLE_LABELS[targetRole],
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const cleanSubject = subject.trim();
    const cleanBody = body.trim();
    if (!cleanSubject || !cleanBody) {
      setFeedback({ tone: "error", text: "Renseignez l'objet et le contenu du message." });
      return;
    }
    if (!replyTo && !canCompose) {
      setFeedback({ tone: "error", text: "Vous pouvez uniquement répondre aux messages reçus." });
      return;
    }
    const target = resolveRecipient();
    const payload = {
      ...target,
      subject: cleanSubject,
      body: cleanBody,
      parentId: replyTo?.id ?? null,
      file,
    };

    setSending(true);
    setFeedback(null);
    try {
      if (online) {
        try {
          const created = await api.messages.send(payload);
          setRemoteMessages((current) => [created, ...(current ?? [])]);
        } catch (error) {
          if (error?.status !== 0) throw error;
          sendLocalMessage({ sender: user, ...payload });
          setFeedback({
            tone: "success",
            text: "API indisponible : message conservé localement (mode hors ligne).",
          });
          resetForm();
          return;
        }
      } else {
        sendLocalMessage({ sender: user, ...payload });
      }
      setFeedback({
        tone: "success",
        text: `Message envoyé à ${target.recipientLabel}${file ? " avec pièce jointe" : ""}.`,
      });
      setFilter("sent");
      resetForm();
    } catch (error) {
      setFeedback({ tone: "error", text: error.message });
    } finally {
      setSending(false);
    }
  }

  const showForm = canCompose || replyTo;

  return (
    <section aria-labelledby="messages-title">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          Messagerie hiérarchique
        </p>
        <h1
          id="messages-title"
          className="mt-1.5 text-[1.4rem] font-semibold tracking-[-0.02em] text-night sm:text-[1.65rem]"
        >
          Messages
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
          {canCompose
            ? `Écrivez à ${targetRole === "A2" ? "un enseignant ou à tous les enseignants" : `votre ${ROLE_LABELS[targetRole].toLowerCase()}`} et joignez des documents (PDF, Word, PowerPoint, images — 20 Mo max).`
            : "Consultez les messages de votre chef de département et répondez-y avec des documents si nécessaire."}
          {UPWARD[user.role] &&
            ` Vers votre ${ROLE_LABELS[UPWARD[user.role]].toLowerCase()}, seules les réponses sont autorisées.`}
        </p>
        <HierarchyStrip role={user.role} />
      </div>

      {showForm ? (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="mt-5 scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-night">
              {replyTo ? (
                <Reply aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
              ) : (
                <Send aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
              )}
              {replyTo ? "Répondre" : "Nouveau message"}
            </h2>
            {replyTo && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-night"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
                Annuler la réponse
              </button>
            )}
          </div>

          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="msg-recipient" className={labelClasses}>
                Destinataire
              </label>
              {replyTo ? (
                <p className="mt-1.5 flex min-h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-night">
                  <span className="truncate">{replyTo.senderName}</span>
                  <RoleBadge role={replyTo.senderRole} />
                </p>
              ) : (
                <select
                  id="msg-recipient"
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  className={inputClasses}
                >
                  {targetRole === "A2" && (
                    <option value={ALL_TEACHERS}>Tous les enseignants</option>
                  )}
                  {recipientOptions.map((item) => (
                    <option key={item.matricule} value={item.matricule}>
                      {item.name} — {ROLE_LABELS[item.role]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label htmlFor="msg-subject" className={labelClasses}>
                Objet
              </label>
              <input
                id="msg-subject"
                type="text"
                value={subject}
                maxLength={160}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Ex. : Bilan d'assiduité du semestre"
                className={inputClasses}
              />
            </div>
          </div>

          <div className="mt-3">
            <label htmlFor="msg-body" className={labelClasses}>
              Message
            </label>
            <textarea
              id="msg-body"
              rows={4}
              value={body}
              maxLength={5000}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Rédigez votre message…"
              className={`${inputClasses} resize-y`}
            />
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <input
                ref={fileInputRef}
                id="msg-attachment"
                type="file"
                accept={ACCEPT_ATTR}
                onChange={handleFile}
                className="sr-only"
              />
              {file ? (
                <span className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-night">
                  <Paperclip aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.8} />
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    {formatSize(file.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    aria-label="Retirer la pièce jointe"
                    className="shrink-0 text-slate-400 hover:text-night"
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </span>
              ) : (
                <label htmlFor="msg-attachment" className={`${secondaryButtonClasses} cursor-pointer`}>
                  <Paperclip aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
                  Joindre un fichier
                </label>
              )}
              <p className="mt-1 text-[10px] text-slate-500">
                PDF, DOC/DOCX, PPT/PPTX, JPG, PNG · 20 Mo maximum
              </p>
            </div>
            <button type="submit" disabled={sending} className={primaryButtonClasses}>
              <Send aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              {sending ? "Envoi…" : "Envoyer"}
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-5 rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-600">
          Vous ne pouvez pas initier de message : utilisez « Répondre » sur un
          message reçu de votre {ROLE_LABELS[UPWARD[user.role]]?.toLowerCase() ?? "responsable"}.
        </p>
      )}

      {feedback && (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Filtrer les messages"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
        >
          {[
            { id: "received", label: `Reçus (${received.length})` },
            { id: "sent", label: `Envoyés (${sent.length})` },
            { id: "all", label: `Tous (${allMessages.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                filter === item.id ? "bg-brand text-white" : "text-slate-600 hover:text-night"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">
          {online ? "Synchronisé avec le serveur" : "Mode hors ligne (local)"}
        </span>
      </div>

      {shown.length > 0 ? (
        <div className="mt-3 space-y-3">
          {shown.map((message) => (
            <MessageCard
              key={message.id}
              message={message}
              user={user}
              onReply={startReply}
              onFeedback={setFeedback}
            />
          ))}
        </div>
      ) : (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500">
          <Inbox aria-hidden="true" className="h-6 w-6 text-slate-300" strokeWidth={1.6} />
          Aucun message dans cette vue.
        </div>
      )}
    </section>
  );
}
