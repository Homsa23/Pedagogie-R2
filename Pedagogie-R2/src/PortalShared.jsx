import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  CheckCheck,
  CheckCircle2,
  LogOut,
  Menu,
  UserRound,
  X,
} from "lucide-react";
import { useAppData } from "./AppData";
import { LanguageSwitcher, useLanguage } from "./i18n";
import UniversityEmblem from "./UniversityEmblem";

export const TYPE_STYLES = {
  CM: {
    accent: "border-s-brand",
    badge: "border-brand-200 bg-brand-50 text-brand-700",
  },
  TD: {
    accent: "border-s-slate-500",
    badge: "border-slate-300 bg-slate-100 text-slate-700",
  },
  TP: {
    accent: "border-s-[#3D9A6A]",
    badge: "border-brand-200 bg-white text-brand-700",
  },
};

export const FALLBACK_TYPE_STYLE = {
  accent: "border-s-slate-400",
  badge: "border-slate-200 bg-slate-50 text-slate-600",
};

export const labelClasses =
  "block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500";
export const inputClasses =
  "mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-night transition-colors placeholder:text-slate-400 focus-visible:border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/30";
export const primaryButtonClasses =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClasses =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50";

export function BrandMark() {
  return <UniversityEmblem shape="circle" className="h-10 w-10 shrink-0" />;
}

export function TypeBadge({ type }) {
  const styles = TYPE_STYLES[type] ?? FALLBACK_TYPE_STYLE;

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${styles.badge}`}
    >
      {type}
    </span>
  );
}

export function Notice({ tone, children }) {
  if (!children) return null;

  const isError = tone === "error";
  const Icon = isError ? AlertCircle : CheckCircle2;

  return (
    <p
      role={isError ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${
        isError
          ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
          : "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
      }`}
    >
      <Icon
        aria-hidden="true"
        className="mt-0.5 h-4 w-4 shrink-0"
        strokeWidth={1.8}
      />
      <span>{children}</span>
    </p>
  );
}

export function PortalHeader({
  user,
  subtitle,
  roleLabel,
  mobileMeta,
  onGoHome,
  onLogout,
  nav = null,
}) {
  const { notifications, markNotificationsRead } = useAppData();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);

  const visibleNotifications = notifications.filter((item) => notificationVisibleTo(item, user));

  function openNotification(notif) {
    if (!notif.targetTab) return;
    setOpen(false);
    // Mémorisé pour les vues montées après le changement d'onglet (ex. rapport du doyen).
    window.__puiLastNavigation = { tab: notif.targetTab, id: notif.targetId ?? null, at: Date.now() };
    window.dispatchEvent(
      new CustomEvent("pui:navigate", { detail: { tab: notif.targetTab, id: notif.targetId ?? null } }),
    );
  }

  const unreadCount = visibleNotifications.filter(
    (item) => !item.readBy.includes(user?.role),
  ).length;

  function toggleNotifications() {
    setOpen((prev) => !prev);
  }

  return (
    <header className="relative border-b border-slate-200 bg-white">
      <div className="w-full px-4 sm:px-6">
        <div className="flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
          {nav && (
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
              aria-controls="portal-nav-drawer"
              aria-label="Ouvrir le menu"
              title="Ouvrir le menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white md:hidden"
            >
              <Menu aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.8} />
            </button>
          )}
          <button
            type="button"
            onClick={onGoHome}
            title={t("home")}
            className="flex min-w-0 items-center gap-2.5 rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            <BrandMark />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-night sm:text-[15px]">
                PUI — R2 Pédagogie
              </p>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                {subtitle}
              </p>
            </div>
          </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LanguageSwitcher compact />

            <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 md:inline-flex">
              <UserRound
                aria-hidden="true"
                className="h-3 w-3 text-slate-500"
                strokeWidth={1.8}
              />
              {roleLabel}
            </span>

            <div className="relative">
              <button
                type="button"
                onClick={toggleNotifications}
                aria-expanded={open}
                aria-label={`${t("notifications")}, ${unreadCount} non lue${unreadCount > 1 ? "s" : ""}`}
                title={t("notifications")}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white"
              >
                <Bell
                  aria-hidden="true"
                  className="h-[18px] w-[18px]"
                  strokeWidth={1.8}
                />
                {unreadCount > 0 && (
                  <span className="absolute -end-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {open && (
                <section
                  aria-label="Centre de notifications"
                  className="absolute end-0 top-11 z-50 w-[calc(100vw-2rem)] max-w-[360px] rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <p className="text-xs font-semibold text-night">
                      {t("notifications")} ({visibleNotifications.length})
                    </p>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markNotificationsRead(user?.role)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
                        {t("readAll")}
                      </button>
                    )}
                  </div>

                  {visibleNotifications.length > 0 ? (
                    <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
                      {visibleNotifications.map((notif) => {
                        const isUnread = !notif.readBy.includes(user?.role);
                        return (
                          <li
                            key={notif.id}
                            className={`rounded-lg border p-2.5 ${
                              isUnread
                                ? "border-brand-200 bg-brand-50/50"
                                : "border-slate-200 bg-slate-50"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openNotification(notif)}
                              disabled={!notif.targetTab}
                              className="block w-full rounded text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-default"
                            >
                              <p className="text-xs font-semibold text-night">
                                {notif.title}
                              </p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                                {notif.message}
                              </p>
                              <p className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                                <span>{notif.createdAt}</span>
                                {notif.targetTab ? (
                                  <span className="font-semibold text-brand">Ouvrir →</span>
                                ) : null}
                              </p>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="py-6 text-center text-xs text-slate-500">
                      {t("noNotifications")}
                    </p>
                  )}
                </section>
              )}
            </div>

            <button
              type="button"
              onClick={onLogout}
              aria-label={t("logoutAria")}
              title={t("logoutAria")}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              <LogOut
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.8}
              />
              <span className="hidden sm:inline">{t("logout")}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pb-3 md:hidden">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            <UserRound
              aria-hidden="true"
              className="h-3 w-3 text-slate-500"
              strokeWidth={1.8}
            />
            {roleLabel}
          </span>
          {mobileMeta && (
            <span className="text-[11px] text-slate-500">{mobileMeta}</span>
          )}
        </div>
      </div>
      {nav && menuOpen && (
        <MobileNavDrawer
          {...nav}
          onClose={() => {
            setMenuOpen(false);
            menuButtonRef.current?.focus();
          }}
        />
      )}
    </header>
  );
}

/**
 * Même règle de visibilité que le serveur (backend/src/helpers.js) :
 * rôle, étudiant ciblé, destinataire nominatif, promo / groupe (A1) et
 * enseignant ciblé (A2).
 */
export function notificationVisibleTo(item, user) {
  if (!(item.targetRoles ?? []).includes(user?.role)) return false;
  if (item.targetMatricule && user?.role === "A1" && item.targetMatricule !== user?.matricule) return false;
  if (item.recipientMatricule && item.recipientMatricule !== user?.matricule) return false;
  if (user?.role === "A1" && item.targetPromo && item.targetPromo !== user?.promo) return false;
  if (user?.role === "A1" && item.targetGroup && item.targetGroup !== user?.group) return false;
  if (user?.role === "A2" && item.targetTeacher && item.targetTeacher !== user?.matricule) return false;
  return true;
}

/**
 * Clic sur une notification → ouvre l'onglet ciblé (targetTab), avec une
 * table d'alias propre à chaque tableau de bord.
 */
export function useNotificationNavigation(tabIds, setActiveTab, aliases = {}) {
  const key = tabIds.join("|");
  useEffect(() => {
    function onNavigate(event) {
      const raw = event.detail?.tab;
      if (!raw) return;
      const tab = aliases[raw] ?? raw;
      if (!tabIds.includes(tab)) return;
      setActiveTab(tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.addEventListener("pui:navigate", onNavigate);
    return () => window.removeEventListener("pui:navigate", onNavigate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setActiveTab]);
}

/* ------------------------------------------------------------------------ */
/*  Navigation du portail : barre latérale (≥ 768 px) ou tiroir (mobile)      */
/* ------------------------------------------------------------------------ */

/** Flèches haut/bas, Début/Fin : déplacent le focus entre les onglets. */
function handleNavKeys(event) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const items = [...event.currentTarget.querySelectorAll("button[data-nav-item]")];
  const index = items.indexOf(document.activeElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === "Home" ? 0
    : event.key === "End" ? items.length - 1
    : event.key === "ArrowDown" ? (index + 1) % items.length
    : (index - 1 + items.length) % items.length;
  items[next].focus();
}

function NavList({ tabs, activeTab, onSelect, autoFocus = false }) {
  const listRef = useRef(null);
  useEffect(() => {
    if (!autoFocus) return;
    const items = listRef.current?.querySelectorAll("button[data-nav-item]") ?? [];
    ([...items].find((item) => item.getAttribute("aria-current") === "page") ?? items[0])?.focus();
  }, [autoFocus]);

  return (
    <ul ref={listRef} onKeyDown={handleNavKeys} className="flex flex-col gap-1 p-3">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <li key={tab.id}>
            <button
              type="button"
              data-nav-item
              onClick={() => onSelect(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white ${
                isActive ? "bg-brand text-white" : "text-slate-700 hover:bg-slate-50 hover:text-night"
              }`}
            >
              <Icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 truncate">{tab.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Barre latérale fixe à gauche (à droite en arabe), à partir de 768 px. */
export function SideNavBar({ tabs, activeTab, onSelect }) {
  return (
    <aside
      aria-label="Sections du portail"
      className="hidden w-60 shrink-0 border-e border-slate-200 bg-white md:sticky md:top-0 md:block md:h-[100dvh] md:overflow-y-auto"
    >
      <nav aria-label="Navigation">
        <p className="px-6 pt-5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Navigation
        </p>
        <NavList tabs={tabs} activeTab={activeTab} onSelect={onSelect} />
      </nav>
    </aside>
  );
}

/** Tiroir mobile (< 768 px) : fond cliquable, Échap et choix d'un onglet le ferment. */
function MobileNavDrawer({ tabs, activeTab, onSelect, onClose }) {
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="md:hidden">
      <div aria-hidden="true" onClick={onClose} className="fixed inset-0 z-40 bg-slate-900/30" />
      <aside
        id="portal-nav-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Sections du portail"
        className="fixed inset-y-0 start-0 z-50 flex w-64 max-w-[85vw] flex-col border-e border-slate-200 bg-white"
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            <p className="truncate text-sm font-semibold text-night">Navigation</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le menu"
            title="Fermer le menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <X aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        </div>
        <nav aria-label="Navigation" className="min-h-0 flex-1 overflow-y-auto">
          <NavList
            tabs={tabs}
            activeTab={activeTab}
            autoFocus
            onSelect={(id) => {
              onSelect(id);
              onClose();
            }}
          />
        </nav>
      </aside>
    </div>
  );
}

/**
 * Mise en page commune des tableaux de bord : barre latérale + colonne de
 * contenu (bandeau d'informations puis contenu centré, max-w-5xl).
 */
export function PortalLayout({ tabs, activeTab, onSelect, strip = null, children }) {
  return (
    <div className="md:flex">
      <SideNavBar tabs={tabs} activeTab={activeTab} onSelect={onSelect} />
      <div className="min-w-0 flex-1">
        {strip}
        <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-10 sm:px-6 lg:pt-8">{children}</main>
      </div>
    </div>
  );
}

