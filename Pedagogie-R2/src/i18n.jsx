import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const LANGS = [
  { id: "fr", label: "FR", name: "Français", dir: "ltr" },
  { id: "ar", label: "AR", name: "العربية", dir: "rtl" },
  { id: "en", label: "EN", name: "English", dir: "ltr" },
];

const DICT = {
  fr: {
    brand: "PUI — R2 Pédagogie",
    notifications: "Notifications",
    noNotifications: "Aucune notification pour votre profil.",
    readAll: "Tout lire",
    logout: "Déconnexion",
    logoutAria: "Déconnexion",
    home: "Retour à l'accueil",
    language: "Langue",
    close: "Fermer",
    search: "Rechercher",
    loading: "Chargement…",
    student: "Étudiant",
    teacher: "Enseignant",
    department: "Chef de département",
    dean: "Doyen",
    semester: "Semestre 1",
    academicYear: "Année universitaire 2026 — 2027",
  },
  en: {
    brand: "PUI — R2 Pedagogy",
    notifications: "Notifications",
    noNotifications: "No notification for your profile.",
    readAll: "Mark all read",
    logout: "Sign out",
    logoutAria: "Sign out",
    home: "Back to home",
    language: "Language",
    close: "Close",
    search: "Search",
    loading: "Loading…",
    student: "Student",
    teacher: "Teacher",
    department: "Department head",
    dean: "Dean",
    semester: "Semester 1",
    academicYear: "Academic year 2026 — 2027",
  },
  ar: {
    brand: "PUI — R2 البيداغوجيا",
    notifications: "الإشعارات",
    noNotifications: "لا يوجد إشعار لحسابك.",
    readAll: "قراءة الكل",
    logout: "تسجيل الخروج",
    logoutAria: "تسجيل الخروج",
    home: "العودة إلى الرئيسية",
    language: "اللغة",
    close: "إغلاق",
    search: "بحث",
    loading: "جارٍ التحميل…",
    student: "طالب",
    teacher: "أستاذ",
    department: "رئيس القسم",
    dean: "العميد",
    semester: "السداسي 1",
    academicYear: "السنة الجامعية 2026 — 2027",
  },
};

const LanguageContext = createContext(null);

function applyDocumentLanguage(lang) {
  const meta = LANGS.find((item) => item.id === lang) ?? LANGS[0];
  document.documentElement.lang = meta.id;
  document.documentElement.dir = meta.dir;
  document.body?.classList.toggle("lang-ar", meta.dir === "rtl");
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      return localStorage.getItem("pui-r2-lang") || "fr";
    } catch {
      return "fr";
    }
  });

  useEffect(() => {
    applyDocumentLanguage(lang);
  }, [lang]);

  const setLang = useCallback((next) => {
    const normalized = LANGS.some((item) => item.id === next) ? next : "fr";
    setLangState(normalized);
    try {
      localStorage.setItem("pui-r2-lang", normalized);
    } catch {
      /* stockage indisponible */
    }
  }, []);

  const t = useCallback(
    (key, fallback) => DICT[lang]?.[key] ?? DICT.fr[key] ?? fallback ?? key,
    [lang],
  );

  const value = useMemo(
    () => ({ lang, setLang, t, languages: LANGS, dir: lang === "ar" ? "rtl" : "ltr" }),
    [lang, setLang, t],
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
}

const FALLBACK = {
  lang: "fr",
  setLang: () => {},
  t: (key, fallback) => DICT.fr[key] ?? fallback ?? key,
  languages: LANGS,
  dir: "ltr",
};

export function useLanguage() {
  return useContext(LanguageContext) ?? FALLBACK;
}

export function LanguageSwitcher({ compact = false }) {
  const { lang, setLang, languages, t } = useLanguage();

  return (
    <div
      role="group"
      aria-label={t("language")}
      title={t("language")}
      className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5"
    >
      {languages.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => setLang(item.id)}
          aria-pressed={lang === item.id}
          title={item.name}
          className={`rounded-md px-1.5 py-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            lang === item.id
              ? "bg-night text-white"
              : "text-slate-500 hover:bg-slate-50 hover:text-night"
          }`}
        >
          {compact ? item.label : `${item.label}`}
        </button>
      ))}
    </div>
  );
}
