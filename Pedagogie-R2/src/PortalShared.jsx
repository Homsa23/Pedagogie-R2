import { useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  CheckCheck,
  CheckCircle2,
  LogOut,
  UserRound,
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
}) {
  const { notifications, markNotificationsRead } = useAppData();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  const visibleNotifications = notifications.filter((item) => notificationVisibleTo(item, user));

  function openNotification(notif) {
    if (!notif.targetTab) return;
    setOpen(false);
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
      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <div className="flex h-16 items-center justify-between gap-3">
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
    </header>
  );
}

const GRID_COLS = {
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
  7: "grid-cols-7",
};

/* Classes complètes (non concaténées) pour que Tailwind les détecte. */
const TAB_LAYOUT = {
  // ≤ 5 onglets : grille sur mobile, ligne centrée dès 640 px.
  standard: {
    track: "sm:mx-auto sm:flex sm:w-fit sm:gap-1",
    button:
      "sm:flex-row sm:gap-2 sm:px-5 sm:py-2 sm:text-[13px] sm:tracking-normal",
    label: "sm:[overflow-wrap:normal]",
    shortOnly: "sm:hidden",
    fullOnly: "hidden sm:inline",
  },
  // 6 onglets : grille pleine largeur jusqu'à 1024 px (libellés courts).
  wide: {
    track: "lg:mx-auto lg:flex lg:w-fit lg:gap-1",
    button:
      "sm:text-[11px] lg:flex-row lg:gap-2 lg:px-4 lg:py-2 lg:text-[13px] lg:tracking-normal",
    label: "lg:[overflow-wrap:normal]",
    shortOnly: "lg:hidden",
    fullOnly: "hidden lg:inline",
  },
};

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

export function BottomTabBar({ tabs, activeTab, onSelect }) {
  const isCompact = tabs.length >= 5;
  const isDense = tabs.length >= 7;
  // 7 onglets à 360 px : libellé sur une ligne (jamais coupé au milieu d'un mot).
  const wrap = isDense ? "truncate" : "[overflow-wrap:anywhere]";
  const layout = tabs.length >= 6 ? TAB_LAYOUT.wide : TAB_LAYOUT.standard;

  return (
    <nav
      aria-label="Sections du portail"
      className="fixed bottom-0 start-0 end-0 z-40 border-t border-slate-200 bg-white"
    >
      <div className="mx-auto w-full max-w-5xl px-2 py-2 sm:px-6">
        <div
          className={`grid rounded-xl border border-slate-200 bg-slate-50 p-1 ${layout.track} ${
            isCompact ? "gap-0.5" : "gap-1"
          } ${GRID_COLS[tabs.length] ?? "grid-cols-4"}`}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const hasShort = Boolean(tab.shortLabel) && tab.shortLabel !== tab.label;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelect(tab.id)}
                aria-current={isActive ? "page" : undefined}
                aria-label={hasShort ? tab.label : undefined}
                title={tab.label}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg py-2 font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-white ${layout.button} ${
                  isDense
                    ? "px-0 text-[9px] tracking-tighter"
                    : isCompact
                    ? "px-0.5 text-[10px] tracking-tight"
                    : "px-2 text-[11px]"
                } ${
                  isActive
                    ? "bg-brand text-white"
                    : "text-slate-600 hover:bg-white hover:text-night"
                }`}
              >
                <Icon
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.8}
                />
                {hasShort ? (
                  <>
                    <span
                      className={`max-w-full text-center ${wrap} ${layout.shortOnly}`}
                    >
                      {tab.shortLabel}
                    </span>
                    <span className={`text-center ${layout.fullOnly}`}>
                      {tab.label}
                    </span>
                  </>
                ) : (
                  <span
                    className={`max-w-full text-center ${wrap} ${layout.label}`}
                  >
                    {tab.label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

