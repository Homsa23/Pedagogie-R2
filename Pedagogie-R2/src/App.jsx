import { Suspense, lazy, useEffect, useState } from "react";
import Login, { MOCK_ACCOUNTS } from "./Login";
import { AppDataProvider } from "./AppData";
import { LanguageProvider, translatePhrase, useLanguage } from "./i18n";
import {
  api,
  clearSession,
  getCurrentUser,
  getToken,
  setSession,
} from "./services/api";

const ROLE_TITLES = {
  A1: "Espace étudiant — PUI R2 Pédagogie",
  A2: "Espace enseignant — PUI R2 Pédagogie",
  N1: "Chef de département (N1) — PUI R2 Pédagogie",
  N2: "Doyen / Faculté (N2) — PUI R2 Pédagogie",
  N3: "Recteur — Supervision globale (N3) — PUI R2 Pédagogie",
  A3: "Personnel administratif (A3) — PUI R2 Pédagogie",
};

const OFFLINE_ACCOUNTS = new Map(
  MOCK_ACCOUNTS.map((account) => [account.matricule, account]),
);

function AppShell() {
  // Abonnement à la langue : tout l'arbre se re-rend (dates, formats) sans
  // perdre l'état (onglet actif, formulaires) lors d'un changement FR/AR/EN.
  const { lang } = useLanguage();
  const [user, setUser] = useState(() =>
    getToken() ? getCurrentUser() : null,
  );

  useEffect(() => {
    document.title = translatePhrase(
      user
        ? ROLE_TITLES[user.role] ?? "PUI R2 Pédagogie"
        : "Connexion — PUI R2 Pédagogie",
      lang,
    );
  }, [user, lang]);

  useEffect(() => {
    if (!getToken()) return;
    let active = true;
    api
      .me()
      .then((freshUser) => {
        if (active && freshUser) setUser(freshUser);
      })
      .catch(() => {
        /* API indisponible : on conserve la session locale */
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(credentials) {
    try {
      return await api.login(credentials.matricule, credentials.password);
    } catch (error) {
      if (error?.status === 401) {
        throw new Error("INVALID_CREDENTIALS");
      }
      if (error?.status === 0) {
        const account = OFFLINE_ACCOUNTS.get(
          String(credentials.matricule).trim().toUpperCase(),
        );
        if (account && account.password === credentials.password) {
          const offlineUser = { ...account.user, matricule: account.matricule };
          setSession("offline-demo", offlineUser);
          return offlineUser;
        }
        throw new Error("INVALID_CREDENTIALS");
      }
      throw error;
    }
  }

  function handleLogout() {
    api.logout();
    if (getToken()) clearSession();
    setUser(null);
  }

  if (!user) {
    return <Login onSubmit={handleLogin} onSuccess={setUser} />;
  }

  const RoleDashboard = DASHBOARDS[user.role] ?? DASHBOARDS.A1;
  return (
    <Suspense fallback={<DashboardLoading />}>
      <RoleDashboard user={user} onLogout={handleLogout} />
    </Suspense>
  );
}

/* Chaque espace est chargé à la demande : un rôle ne télécharge que son tableau de bord. */
const DASHBOARDS = {
  A1: lazy(() => import("./Dashboard")),
  A2: lazy(() => import("./TeacherDashboard")),
  N1: lazy(() => import("./DepartmentDashboard")),
  N2: lazy(() => import("./DeanDashboard")),
  N3: lazy(() => import("./RectorDashboard")),
  A3: lazy(() => import("./StaffDashboard")),
};

function DashboardLoading() {
  return (
    <div
      role="status"
      className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-slate-500"
    >
      Chargement…
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AppDataProvider>
        <AppShell />
      </AppDataProvider>
    </LanguageProvider>
  );
}
