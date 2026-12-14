import React from 'react';
import { LayoutDashboard, UtensilsCrossed, CalendarDays, ChefHat, Database, Loader2 } from 'lucide-react';

// Navigasi bawah Lomeal (Fase 5): Dashboard · Catat · Kalender · Rencana · Database
// Pola sama kayak BottomNav Logym: tab non-aktif cuma ikon (w-[52px]), tab aktif melebar
// (flex-1) dan labelnya muncul lewat animasi max-width/opacity, bukan selalu tampil.
const BottomNav = ({ t, lang, activeTab, setActiveTab, soundEnabled, playSoundEffect, aiBusy = false, hasPendingAiResult = false }) => {
  const tr = (key, fallback) => (lang?.tr ? lang.tr(key, fallback) : fallback);
  const tabs = [
    { id: 'dashboard', icon: LayoutDashboard,  label: tr('dashboard', 'Dasbor') },
    { id: 'log',       icon: UtensilsCrossed,  label: tr('log', 'Catat') },
    { id: 'history',   icon: CalendarDays,     label: tr('calendar', 'Kalender') },
    { id: 'program',   icon: ChefHat,          label: tr('program', 'Program') },
    { id: 'fooddb',    icon: Database,         label: tr('database', 'Database') },
  ];

  return (
    <div id="bottom-nav" className="fixed bottom-0 left-0 right-0 z-40 pb-safe px-3 pointer-events-none select-none">
      <div className={`pointer-events-auto flex items-center gap-1 max-w-2xl mx-auto mb-3 px-1.5 py-1.5 rounded-[28px] border ${t.border} ${t.navBg} shadow-lg shadow-black/20 touch-manipulation`}>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const showBusySpinner = tab.id === 'log' && !isActive && aiBusy;
          const showPendingDot = tab.id === 'log' && !isActive && !aiBusy && hasPendingAiResult;
          return (
            <button
              key={tab.id}
              type="button"
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => { playSoundEffect?.('click', soundEnabled); setActiveTab(tab.id); }}
              className={`relative flex items-center justify-center h-[46px] rounded-[22px] border touch-manipulation overflow-hidden transition-[flex-grow,background-color,border-color,padding] duration-300 ease-out ${
                isActive ? `flex-1 min-w-0 ${t.bgAccentSoft} ${t.navBorderActive || t.borderAccentSoft} px-2.5` : 'w-[44px] shrink-0 bg-transparent border-transparent'
              }`}
            >
              <span className={`flex items-center transition-colors duration-300 ${isActive ? t.navIconActive : t.navIconInactive}`}>
                {showBusySpinner ? (
                  <Loader2 size={20} strokeWidth={2.4} className="shrink-0 animate-spin text-emerald-500" />
                ) : (
                  <tab.icon size={20} strokeWidth={isActive ? 2.4 : 1.9} className="shrink-0" />
                )}
                <span className={`text-sm font-black uppercase tracking-tight leading-none whitespace-nowrap overflow-hidden transition-[max-width,opacity,margin] duration-300 ease-out ${
                  isActive ? 'max-w-[130px] opacity-100 ml-2' : 'max-w-0 opacity-0 ml-0'
                }`}>
                  {tab.label}
                </span>
              </span>
              {showPendingDot && (
                <span aria-hidden="true" className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default BottomNav;
