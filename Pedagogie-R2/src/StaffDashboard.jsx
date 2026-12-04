import { useState } from "react";
import { CalendarDays, LogOut, UserRound } from "lucide-react";
import { BottomTabBar, PortalHeader, secondaryButtonClasses } from "./PortalShared";
import { StaffPedagogy } from "./r2/SupervisionR2";

const STAFF_TABS = [
  { id: "pedagogie", label: "Pédagogie", icon: CalendarDays },
  { id: "profil", label: "Profil", icon: UserRound },
];

/** Espace A3 (personnel administratif) : consultation seule. */
export default function StaffDashboard({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState("pedagogie");
  return (
    <div className="min-h-[100dvh] bg-canvas">
      <PortalHeader
        user={user}
        subtitle="Personnel administratif (A3)"
        roleLabel="Administration • A3"
        mobileMeta="Consultation"
        onGoHome={() => setActiveTab("pedagogie")}
        onLogout={onLogout}
      />
      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-24 sm:px-6 lg:pt-8">
        {activeTab === "pedagogie" && <StaffPedagogy />}
        {activeTab === "profil" && (
          <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
            <h1 className="text-base font-semibold text-night">{user?.name}</h1>
            <p className="mt-1 text-xs text-slate-600">Matricule {user?.matricule} · Personnel administratif (A3) — lecture seule des EDT publiés et des éditions.</p>
            <button type="button" onClick={onLogout} className={`${secondaryButtonClasses} mt-4`}>
              <LogOut aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
              Déconnexion
            </button>
          </section>
        )}
      </main>
      <BottomTabBar tabs={STAFF_TABS} activeTab={activeTab} onSelect={setActiveTab} />
    </div>
  );
}
