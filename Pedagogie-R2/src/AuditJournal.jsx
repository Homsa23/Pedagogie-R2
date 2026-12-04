import { useCallback, useEffect, useMemo, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { api, isBackendConnected } from "./services/api";
import { currentLocale } from "./i18n";
import { Notice, secondaryButtonClasses } from "./PortalShared";

/* -------------------------------------------------------------------------- */
/*  Journal d'audit horodaté — vue en LECTURE SEULE (N1, N2, N3).             */
/*  Source : GET /api/audit (filtrage RBAC côté serveur).                     */
/* -------------------------------------------------------------------------- */

const FLOWS = [
  { id: "all", label: "Tout" },
  { id: "W1", label: "W1 · EDT", match: /^(EDT_|LEVEL_|R13_)/ },
  { id: "W2", label: "W2 · Justificatifs", match: /^JUSTIFICATIF_/ },
  { id: "W3", label: "W3 · Exclusions", match: /^EXCLUSION_/ },
  { id: "W4", label: "W4 · Rattrapages", match: /^MAKEUP_/ },
  { id: "M3", label: "M3 · Accès refusés", match: /^RESOURCE_DENIED$/ },
  { id: "PROGRES", label: "PROGRES", match: /^PROGRES_/ },
];

const ACTION_LABELS = {
  EDT_CREATE: "Séance créée",
  EDT_UPDATE: "Séance modifiée",
  EDT_DELETE: "Séance supprimée",
  EDT_VALIDATE: "EDT validé",
  EDT_SAVE: "EDT enregistré",
  EDT_PUBLISH: "EDT publié et verrouillé",
  LEVEL_CREATE: "Niveau créé",
  LEVEL_ADD_GROUP: "Groupe ajouté",
  R13_ROOM_STATUS: "Statut de salle (R13)",
  JUSTIFICATIF_SUBMIT: "Justificatif déposé",
  JUSTIFICATIF_REVIEW: "Justificatif instruit",
  JUSTIFICATIF_DENIED: "Dépôt refusé (propriété)",
  EXCLUSION_PROPOSE: "Exclusion proposée (N1)",
  EXCLUSION_CONFIRM: "Exclusion confirmée (N2)",
  EXCLUSION_REJECT: "Exclusion rejetée (N2)",
  EXCLUSION_DECIDE: "Exclusion tranchée (N2)",
  MAKEUP_REQUEST: "Rattrapage demandé",
  MAKEUP_APPROVE: "Rattrapage validé — salle affectée",
  MAKEUP_REJECT: "Rattrapage refusé",
  MAKEUP_NO_ROOM: "Aucune salle disponible",
  MAKEUP_CONFLICT: "Conflit de planification",
  MAKEUP_REVIEW: "Rattrapage instruit",
  RESOURCE_DENIED: "Accès direct refusé (403)",
  RESOURCE_PUBLISH: "Ressource publiée",
  PROGRES_TRANSMISSION: "Transmission PROGRES",
  ATTENDANCE_QR_ISSUE: "QR de présence émis",
  ATTENDANCE_SCAN: "Présence scannée",
  AUTH_LOGIN: "Connexion",
};

function toneFor(action) {
  if (/DENIED|REJECT|NO_ROOM|CONFLICT|DELETE/.test(action)) {
    return "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]";
  }
  if (/PUBLISH|CONFIRM|APPROVE|TRANSMISSION/.test(action)) {
    return "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]";
  }
  return "bg-slate-50 text-slate-700 border-slate-200";
}

function formatStamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso ?? "—";
  // Horodatage numérique jj/mm/aaaa hh:mm:ss, lisible dans les trois langues
  // (chiffres latins, sens gauche → droite même en arabe).
  const locale = currentLocale() === "ar-DZ" ? "fr-FR" : currentLocale();
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export default function AuditJournal({ limit = 150 }) {
  const online = isBackendConnected();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(online);
  const [error, setError] = useState("");
  const [flow, setFlow] = useState("all");

  const load = useCallback(async () => {
    if (!online) return;
    setLoading(true);
    setError("");
    try {
      const rows = await api.audit.list(limit);
      setEntries(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setError(err.message || "Impossible de charger le journal d'audit.");
    } finally {
      setLoading(false);
    }
  }, [online, limit]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const rule = FLOWS.find((item) => item.id === flow);
    const relevant = entries.filter((entry) => entry.action !== "AUTH_LOGIN");
    return rule?.match ? relevant.filter((entry) => rule.match.test(entry.action)) : relevant;
  }, [entries, flow]);

  return (
    <section
      aria-labelledby="audit-journal-title"
      className="mt-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="audit-journal-title"
            className="inline-flex items-center gap-2 text-sm font-semibold text-night"
          >
            <History aria-hidden="true" className="h-4 w-4 text-accent" strokeWidth={1.8} />
            Journal d'audit horodaté
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-600">
            Consultation seule. Chaque action W1–W4, chaque refus d'accès M3 et
            chaque transmission PROGRES est consigné avec son auteur, son rôle
            et l'horodatage serveur (ISO 8601).
          </p>
        </div>
        {online && (
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className={secondaryButtonClasses}
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.8}
            />
            Actualiser
          </button>
        )}
      </div>

      {!online ? (
        <div className="mt-4">
          <Notice tone="info">
            Mode démonstration hors ligne : le journal d'audit est conservé par
            le serveur. Connectez-vous avec l'API démarrée pour le consulter.
          </Notice>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrer par flux">
            {FLOWS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={flow === item.id}
                onClick={() => setFlow(item.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  flow === item.id
                    ? "border-brand bg-brand text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-night"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mt-4">
              <Notice tone="error">{error}</Notice>
            </div>
          )}

          {loading && entries.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">Chargement du journal…</p>
          ) : visible.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
              Aucune entrée pour ce filtre.
            </p>
          ) : (
            <ol className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {visible.map((entry) => (
                <li key={entry.id} className="grid gap-1.5 px-3 py-3 sm:grid-cols-[150px_1fr] sm:gap-4">
                  <time
                    dateTime={entry.createdAt}
                    title={entry.createdAt}
                    className="font-mono text-[11px] text-slate-500"
                  >
                    {formatStamp(entry.createdAt)}
                  </time>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${toneFor(entry.action)}`}
                      >
                        {ACTION_LABELS[entry.action] ?? entry.action}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">{entry.action}</span>
                      {entry.target && (
                        <span className="font-mono text-[10px] text-slate-500">→ {entry.target}</span>
                      )}
                    </div>
                    {/* Détail produit par le serveur : conservé tel quel (trace d'audit). */}
                    <p
                      lang="fr"
                      dir="auto"
                      translate="no"
                      className="mt-1 break-words text-xs leading-relaxed text-slate-700"
                    >
                      {entry.detail}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {entry.actorName} · {entry.actorRole} ·{" "}
                      <span className="font-mono">{entry.actor}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
