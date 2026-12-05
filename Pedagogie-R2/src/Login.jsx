import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  IdCard,
  Info,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import UniversityEmblem from "./UniversityEmblem";
import { LanguageSwitcher } from "./i18n";

/* -------------------------------------------------------------------------- */
/*  Configuration                                                             */
/* -------------------------------------------------------------------------- */

/** Comptes de démonstration — miroir local de l'API (fallback hors-ligne). */
export const MOCK_ACCOUNTS = [
  {
    matricule: "202331045891",
    password: "demo1234",
    shortLabel: "Étudiant (A1) — Groupe 1",
    user: {
      role: "A1",
      profile: "Étudiant",
      name: "Sadaoui Mohamed Chafik",
      level: "Licence 3 — Informatique",
      promo: "Licence 3",
      group: "Groupe 1",
      department: "Département Informatique",
    },
  },
  {
    matricule: "202331045892",
    password: "demo1234",
    shortLabel: "Étudiant (A1) — Groupe 2",
    user: {
      role: "A1",
      profile: "Étudiant",
      name: "Amrani Sofiane",
      level: "Licence 3 — Informatique",
      promo: "Licence 3",
      group: "Groupe 2",
      department: "Département Informatique",
    },
  },
  {
    matricule: "202331045912",
    password: "demo1234",
    shortLabel: "Étudiante endettée (A1)",
    user: {
      role: "A1",
      profile: "Étudiant",
      name: "Cherif Salima",
      level: "Licence 3 — Informatique",
      promo: "Licence 3",
      group: "Groupe 1",
      department: "Département Informatique",
      indebted: true,
      debts: [{ module: "Structures de données", promo: "Licence 2", group: "Groupe 1", sessionId: "ses-l2-1" }],
    },
  },
  {
    matricule: "202331047001",
    password: "demo1234",
    shortLabel: "Étudiant Maths (A1)",
    user: {
      role: "A1",
      profile: "Étudiant",
      name: "Brahimi Rayan",
      level: "Licence 3 Mathématiques",
      promo: "Licence 3 Mathématiques",
      group: "Groupe 1",
      department: "Département Mathématiques",
    },
  },
  {
    matricule: "ENS-2026-01",
    password: "demo1234",
    shortLabel: "Enseignant (A2)",
    user: {
      role: "A2",
      profile: "Enseignant",
      name: "Dr. Amine Benali",
      department: "Département Informatique",
      grade: "Maître de Conférences",
      promo: "Licence 3",
      group: "Groupe 1",
    },
  },
  {
    matricule: "ENS-2026-05",
    password: "demo1234",
    shortLabel: "Enseignant 2 dép. (A2)",
    user: {
      role: "A2",
      profile: "Enseignant",
      name: "Pr. Yacine Boudjema",
      department: "Département Informatique",
      departments: ["Département Informatique", "Département Mathématiques"],
      promo: "Licence 3",
      group: "Tous les groupes",
    },
  },
  {
    matricule: "DEPT-2026-01",
    password: "demo1234",
    shortLabel: "Chef Dép. (N1)",
    user: {
      role: "N1",
      profile: "Chef de département",
      name: "Pr. Karim Mansouri",
      department: "Département Informatique",
      faculty: "Faculté des Sciences",
    },
  },
  {
    matricule: "DEPT-2026-02",
    password: "demo1234",
    shortLabel: "Chef Dép. Maths (N1)",
    user: {
      role: "N1",
      profile: "Chef de département",
      name: "Pr. Leila Hamdi",
      department: "Département Mathématiques",
      faculty: "Faculté des Sciences",
    },
  },
  {
    matricule: "FAC-2026-01",
    password: "demo1234",
    shortLabel: "Doyen / Faculté (N2)",
    user: {
      role: "N2",
      profile: "Doyen",
      name: "Pr. Samira Boudiaf",
      faculty: "Faculté de Technologie / Sciences",
      department: "Décanat — N2",
    },
  },
  {
    matricule: "REC-2026-01",
    password: "demo1234",
    shortLabel: "Recteur (N3)",
    user: {
      role: "N3",
      profile: "Recteur",
      name: "Pr. Abdelkader Belkacem",
      institution: "Rectorat de l'Université",
      department: "Rectorat de l'Université",
    },
  },
];

const MOCK_DELAY_MS = 950;

/** Simule un appel réseau. Rejette avec `INVALID_CREDENTIALS` si besoin. */
function mockAuthenticate({ matricule, password }) {
  return new Promise((resolve, reject) => {
    window.setTimeout(() => {
      const normalizedMatricule = matricule.trim().toUpperCase();
      const account = MOCK_ACCOUNTS.find(
        (item) =>
          item.matricule.toUpperCase() === normalizedMatricule &&
          item.password === password,
      );

      if (account) {
        resolve({ ...account.user, matricule: account.matricule });
      } else {
        reject(new Error("INVALID_CREDENTIALS"));
      }
    }, MOCK_DELAY_MS);
  });
}

const INPUT_BASE =
  "h-12 w-full rounded-xl border bg-white ps-11 text-[15px] text-night outline-none transition placeholder:text-slate-500 focus:border-focus focus:ring-4 focus:ring-focus/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

/* -------------------------------------------------------------------------- */
/*  Petits composants internes                                                */
/* -------------------------------------------------------------------------- */

function FieldError({ id, children }) {
  return (
    <p
      id={id}
      className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-danger"
    >
      <AlertCircle
        aria-hidden="true"
        className="mt-px h-3.5 w-3.5 shrink-0"
        strokeWidth={2}
      />
      <span>{children}</span>
    </p>
  );
}

const UNIVERSITY_AR = "جامعة باجي مختار — عنابة";
const UNIVERSITY_FR = "Université Badji Mokhtar — Annaba";

/** Identité bilingue (l'arabe reste affiché quelle que soit la langue choisie). */
function UniversityIdentity({ inverted = false, compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <UniversityEmblem
        inverted={inverted}
        shape="circle"
        className={compact ? "h-12 w-12 shrink-0" : "h-16 w-16 shrink-0"}
      />
      <div className="min-w-0">
        <p
          lang="ar"
          dir="rtl"
          translate="no"
          className={`font-semibold leading-snug ${compact ? "text-[15px]" : "text-lg"} ${
            inverted ? "text-white" : "text-night"
          }`}
          style={{ fontFamily: '"Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif' }}
        >
          {UNIVERSITY_AR}
        </p>
        <p
          lang="fr"
          translate="no"
          className={`mt-0.5 text-xs leading-snug ${
            inverted ? "text-white/85" : "text-slate-600"
          }`}
        >
          {UNIVERSITY_FR}
        </p>
      </div>
    </div>
  );
}

function ModuleBadge({ inverted = false }) {
  return (
    <span
      translate="no"
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
        inverted
          ? "border-white/30 bg-white/10 text-white"
          : "border-brand-200 bg-brand-50 text-brand-700"
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-alert" />
      <span lang="fr">R2 — Pédagogie</span> /{" "}
      <span lang="ar">
        البيداغوجيا
      </span>
    </span>
  );
}

function BrandPanel() {
  const features = [
    {
      icon: BookOpen,
      title: "Notes et relevés",
      description: "Consultez vos résultats semestriels en temps réel.",
    },
    {
      icon: TrendingUp,
      title: "Suivi pédagogique",
      description: "Gardez un œil sur votre progression et vos objectifs.",
    },
    {
      icon: FileText,
      title: "Documents académiques",
      description: "Retrouvez vos attestations et justificatifs en un clic.",
    },
  ];

  return (
    <aside
      aria-label="Présentation du portail"
      className="relative hidden flex-col justify-between gap-8 bg-brand p-8 lg:flex xl:p-10"
    >
      {/* Liseré rouge institutionnel (plat, sans dégradé). */}
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-alert" />

      <UniversityIdentity inverted />

      <div>
        <ModuleBadge inverted />
        <p className="mt-5 text-[1.9rem] font-semibold leading-[1.15] tracking-[-0.02em] text-white xl:text-[2.15rem]">
          Votre parcours pédagogique, à portée de main.
        </p>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-white/85">
          Un accès unique à vos notes, votre progression et vos documents
          académiques, pensé pour le module R2 — Pédagogie.
        </p>

        <ul className="mt-8 space-y-4">
          {features.map(({ icon: Icon, title, description }) => (
            <li key={title} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-white text-brand"
              >
                <Icon className="h-4 w-4" strokeWidth={1.8} />
              </span>
              <div>
                <p className="text-sm font-semibold text-white">{title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-white/80">
                  {description}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-white/20 pt-5">
        <p className="text-xs text-white/80">
          Année universitaire 2026 — 2027 · © 2026 PUI — R2 Pédagogie. Tous droits réservés.
        </p>
      </div>
    </aside>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page de connexion                                                         */
/* -------------------------------------------------------------------------- */

export default function Login({ onSubmit, onSuccess }) {
  const [form, setForm] = useState({ matricule: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const matriculeRef = useRef(null);
  const passwordRef = useRef(null);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setFormError("");
    setSuccessMessage("");
  }

  function validate() {
    const nextErrors = {};

    if (!form.matricule.trim()) {
      nextErrors.matricule = "Veuillez saisir votre matricule.";
    }

    if (!form.password) {
      nextErrors.password = "Veuillez saisir votre mot de passe.";
    }

    return nextErrors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) return;

    setFormError("");
    setSuccessMessage("");

    const nextErrors = validate();
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.matricule) {
        matriculeRef.current?.focus();
      } else {
        passwordRef.current?.focus();
      }
      return;
    }

    const credentials = {
      matricule: form.matricule.trim(),
      password: form.password,
    };

    setIsSubmitting(true);

    try {
      const user = await (onSubmit
        ? onSubmit(credentials)
        : mockAuthenticate(credentials));

      setSuccessMessage(
        "Connexion réussie. Bienvenue dans votre espace pédagogique.",
      );

      // Branchez ici votre navigation ou conservez le jeton d'authentification.
      onSuccess?.(user);
    } catch (error) {
      setFormError(
        error?.message === "INVALID_CREDENTIALS"
          ? "Matricule ou mot de passe incorrect. Vérifiez vos identifiants puis réessayez."
          : "Une erreur est survenue. Veuillez réessayer dans un instant.",
      );
      matriculeRef.current?.focus();
      matriculeRef.current?.select();
    } finally {
      setIsSubmitting(false);
    }
  }

  const matriculeDescribedBy = `credentials-help${
    errors.matricule ? " matricule-error" : ""
  }`;
  const passwordDescribedBy = `credentials-help${
    errors.password ? " password-error" : ""
  }`;

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-canvas">
      <div className="absolute end-3 top-3 z-10 sm:end-5 sm:top-5">
        <LanguageSwitcher />
      </div>

      <main className="flex flex-1 items-center justify-center px-3 pb-8 pt-16 sm:px-6 sm:pt-20 lg:py-10">
        <div className="grid w-full max-w-md overflow-hidden rounded-2xl border border-line bg-white animate-rise lg:max-w-5xl lg:grid-cols-[1.05fr_1fr]">
          <BrandPanel />

          <div className="flex flex-col">
            {/* Bandeau d'identité mobile / tablette (panneau vert masqué). */}
            <div className="relative border-b border-line bg-brand px-5 py-4 lg:hidden">
              <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-alert" />
              <UniversityIdentity inverted compact />
            </div>

            <section
              aria-labelledby="login-title"
              className="flex-1 p-5 sm:p-8 xl:p-10"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ModuleBadge />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-slate-600">
                  <ShieldCheck
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-accent"
                    strokeWidth={2}
                  />
                  Connexion sécurisée
                </span>
              </div>

              <h1
                id="login-title"
                className="mt-5 text-[1.3rem] font-semibold leading-tight tracking-[-0.02em] text-night sm:text-2xl"
              >
                Portail Universitaire Interactif
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                Université Badji Mokhtar — Annaba · Portail Universitaire Interactif (PUI)
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                Connectez-vous à votre espace académique.
              </p>

              <form
                noValidate
                onSubmit={handleSubmit}
                className="mt-6 space-y-4"
                aria-busy={isSubmitting}
              >
                {/* Matricule */}
                <div>
                  <label
                    htmlFor="matricule"
                    className="mb-1.5 block text-sm font-medium text-night"
                  >
                    Matricule
                  </label>
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3.5 text-slate-400"
                    >
                      <IdCard className="h-[18px] w-[18px]" strokeWidth={1.8} />
                    </span>
                    <input
                      ref={matriculeRef}
                      id="matricule"
                      name="matricule"
                      type="text"
                      value={form.matricule}
                      onChange={(event) =>
                        updateField("matricule", event.target.value)
                      }
                      placeholder="Ex: 202331045892, ENS-2026-01, DEPT-2026-01, FAC-2026-01"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck="false"
                      enterKeyHint="next"
                      required
                      readOnly={isSubmitting}
                      aria-invalid={Boolean(errors.matricule)}
                      aria-describedby={matriculeDescribedBy}
                      className={`${INPUT_BASE} pe-4 ${
                        errors.matricule
                          ? "border-red-400 focus:border-red-500 focus:ring-red-500/15"
                          : "border-line"
                      }`}
                    />
                  </div>
                  {errors.matricule && (
                    <FieldError id="matricule-error">
                      {errors.matricule}
                    </FieldError>
                  )}
                </div>

                {/* Mot de passe */}
                <div>
                  <label
                    htmlFor="password"
                    className="mb-1.5 block text-sm font-medium text-night"
                  >
                    Mot de passe
                  </label>
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3.5 text-slate-400"
                    >
                      <LockKeyhole
                        className="h-[18px] w-[18px]"
                        strokeWidth={1.8}
                      />
                    </span>
                    <input
                      ref={passwordRef}
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      value={form.password}
                      onChange={(event) =>
                        updateField("password", event.target.value)
                      }
                      placeholder="••••••••"
                      autoComplete="current-password"
                      enterKeyHint="go"
                      required
                      readOnly={isSubmitting}
                      aria-invalid={Boolean(errors.password)}
                      aria-describedby={passwordDescribedBy}
                      className={`${INPUT_BASE} ps-11 pe-12 ${
                        errors.password
                          ? "border-red-400 focus:border-red-500 focus:ring-red-500/15"
                          : "border-line"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={
                        showPassword
                          ? "Masquer le mot de passe"
                          : "Afficher le mot de passe"
                      }
                      aria-pressed={showPassword}
                      aria-controls="password"
                      className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-xl text-slate-500 transition-colors hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
                    >
                      {showPassword ? (
                        <EyeOff
                          aria-hidden="true"
                          className="h-[18px] w-[18px]"
                          strokeWidth={1.8}
                        />
                      ) : (
                        <Eye
                          aria-hidden="true"
                          className="h-[18px] w-[18px]"
                          strokeWidth={1.8}
                        />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <FieldError id="password-error">
                      {errors.password}
                    </FieldError>
                  )}
                </div>

                {/* Note d'aide + sélection rapide démo */}
                <div
                  id="credentials-help"
                  className="rounded-xl border border-line bg-canvas px-3.5 py-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Info
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                      strokeWidth={1.8}
                    />
                    <p className="text-xs leading-relaxed text-slate-600">
                      Comptes de démonstration (mot de passe :{" "}
                      <span className="font-medium text-night">demo1234</span>) —
                      cliquez pour pré-remplir :
                    </p>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {MOCK_ACCOUNTS.map((account) => (
                      <button
                        key={account.matricule}
                        type="button"
                        onClick={() => {
                          setForm({
                            matricule: account.matricule,
                            password: account.password,
                          });
                          setErrors({});
                          setFormError("");
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-night transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        {account.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Erreur de connexion */}
                {formError && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-danger-bg px-3.5 py-3 text-sm font-medium text-danger"
                  >
                    <AlertCircle
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                      strokeWidth={2}
                    />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Confirmation */}
                {successMessage && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm font-medium text-emerald-800"
                  >
                    <CheckCircle2
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                      strokeWidth={2}
                    />
                    <span>{successMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                  className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        className="h-4 w-4 motion-safe:animate-spin"
                        strokeWidth={2}
                      />
                      Connexion en cours…
                    </>
                  ) : (
                    <>
                      Se connecter
                      <ArrowRight
                        aria-hidden="true"
                        className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                        strokeWidth={2}
                      />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-5 border-t border-line pt-4">
                <p className="text-xs leading-relaxed text-slate-600">
                  Difficulté d'accès ? Contactez le service de scolarité.
                </p>
              </div>
            </section>
          </div>
        </div>
      </main>

      <p className="px-4 pb-6 text-center text-xs leading-relaxed text-slate-600">
        Accès réservé aux étudiants et personnels de l'université.
      </p>
    </div>
  );
}
