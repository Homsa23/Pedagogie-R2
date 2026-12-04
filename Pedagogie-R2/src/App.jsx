import { useEffect, useState } from "react";
import Login, { MOCK_ACCOUNTS } from "./Login";
import Dashboard from "./Dashboard";
import TeacherDashboard from "./TeacherDashboard";
import DepartmentDashboard from "./DepartmentDashboard";
import DeanDashboard from "./DeanDashboard";
import RectorDashboard from "./RectorDashboard";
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

  if (user.role === "A2") {
    return <TeacherDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === "N1") {
    return <DepartmentDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === "N2") {
    return <DeanDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === "N3") {
    return <RectorDashboard user={user} onLogout={handleLogout} />;
  }

  return <Dashboard user={user} onLogout={handleLogout} />;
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
