import React, { useMemo, useState, useEffect } from 'react';
import { Flame, Activity, AlertTriangle, Pencil, Check, X, Settings, ChevronUp, ChevronDown, Scale } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, ReferenceLine, ResponsiveContainer, Tooltip, Cell } from 'recharts';
import RingChart from '../components/RingChart';
import NutritionChart from '../components/NutritionChart';
import TargetSettingsModal from '../components/TargetSettingsModal';
import BiometricSettingsModal from '../components/BiometricSettingsModal';
import LabResultsCard from '../components/LabResultsCard';
import { nutrientSources } from '../utils/nutrientSources';
import { NUTRIENTS, DIET_PROFILES, computeDayTotals, getSmartWarnings, getEnergyBalance, MINIMUM_TARGETS, calcTEF, calcDynamicTarget, computeDaySummary } from '../data/nutrition';
import { STATUS, statusFor, MACRO_COLORS } from '../theme';
import { MEAL_SESSIONS, getLocalYMD, getMonthKey } from '../data/constants';
import { pushActivityOverrideToLogym } from '../utils/biometricSync';
import SwipeInput from '../components/SwipeInput';
import useBackClose from '../hooks/useBackClose';

/**
 * TAB 1: DASHBOARD — Pusat Pantau Imersif (Fase 5 blueprint).
 * Murni panel pemantauan; tidak ada aksi input/edit di sini.
 */
const DashboardTab = ({ 
  t, theme, lang, language, user, logymUser, profile, daysMap, lyfitToday, lyfitYearData, saveProfilePatch, todayYmd = getLocalYMD(),
  showAlert, showToast, showConfirm, aiKey, ensureMonth
}) => {
  const [showAiModal, setShowAiModal] = useState(false);
  const [showProfileInfo, setShowProfileInfo] = useState(false);
  const [showCalorieModal, setShowCalorieModal] = useState(false);

  // === Pastikan data 7 hari terakhir dimuat ===
  useEffect(() => {
    if (!ensureMonth) return;
    const monthsToLoad = new Set();
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      monthsToLoad.add(getMonthKey(getLocalYMD(d)));
    }
    monthsToLoad.forEach(m => ensureMonth(m));
  }, [ensureMonth]);

  const targets = useMemo(() => profile?.targets || {}, [profile?.targets]);
  const dietProfile = profile?.dietProfile;

  // State accordion untuk Tren Kalori
  const [isChartExpanded, setIsChartExpanded] = useState(() => {
      try {
          const saved = localStorage.getItem('lomeal_chart_expanded');
          if (saved !== null) return JSON.parse(saved);
      } catch(e) {}
      return false;
  });

  const [showWarnings, setShowWarnings] = useState(false);
  const [selectedNutrientForBreakdown, setSelectedNutrientForBreakdown] = useState(null);
  const [showTargetSettings, setShowTargetSettings] = useState(false);
  const [showBiometricModal, setShowBiometricModal] = useState(false);
  const [isLomyHidden, setIsLomyHidden] = useState(() => localStorage.getItem('lomeal_lomy_hidden') === 'true');

  useEffect(() => {
    const handleToggle = (e) => {
      if (e.detail?.action === 'show' || e.detail?.action === 'showAndOpen') {
        setIsLomyHidden(false);
      } else if (e.detail?.action === 'hide') {
        setIsLomyHidden(true);
      } else {
        setIsLomyHidden(prev => !prev);
      }
    };
    window.addEventListener('toggle-lomy-float', handleToggle);
    return () => window.removeEventListener('toggle-lomy-float', handleToggle);
  }, []);

  // showTargetSettings/showBiometricModal SENGAJA gak didaftar di sini — udah dihandle
  // sendiri di dalam TargetSettingsModal/BiometricSettingsModal. Dua panggilan di bawah ini
  // dua lapis NYATA: buka rincian nutrien dulu (di ATAS modal peringatan yang masih kebuka),
  // back pertama mundur ke daftar peringatan, back kedua baru nutup modalnya.
  useBackClose(showWarnings, () => setShowWarnings(false));
  useBackClose(!!selectedNutrientForBreakdown, () => setSelectedNutrientForBreakdown(null));
  useBackClose(showCalorieModal, () => setShowCalorieModal(false));

  const today = daysMap[todayYmd];
  const summary = useMemo(() => computeDaySummary({
    day: today,
    targets,
    lyfitDay: lyfitToday,
    profile,
    logymUser: !!logymUser,
  }), [today, targets, lyfitToday, profile, logymUser]);

  const totals = summary.totals;
  const effectiveTargets = summary.targets || targets;
  const bmrDisplay = summary.bmr;
  const tefCalc = summary.tefCalc;
  const stepsCount = summary.steps;
  const neatKcal = summary.neatKcal;
  const workoutCount = summary.workoutCount;
  const burnedTotal = summary.burnedTotal;
  const eatKcal = summary.eatKcal;
  const displayKcal = summary.eatenKcal;
  const baseTdee = summary.baseTdee;
  const programDelta = summary.programDelta;
  const targetKcal = summary.targetKcal;
  const remaining = summary.remainingKcal;
  const netDelta = summary.netDelta;
  const isTargetFloored = summary.isTargetFloored;
  const safeMinKcal = summary.safeMin;
  const ringProgress = targetKcal > 0 ? Math.min(1, displayKcal / targetKcal) : 0;
  const isBulking = summary.isBulking;

  // Badge program Cut / Maintenance / Bulk agar arah target langsung jelas di dasbor
  const activeDietGoal = targets?.dietGoal || profile?.dietGoal || 'maintenance';
  const isCuttingGoal = activeDietGoal === 'cutting' || activeDietGoal === 'cut' || programDelta < 0;
  const isBulkingGoal = activeDietGoal === 'bulk' || activeDietGoal === 'bulking' || programDelta > 0;
  const roundedDelta = Math.round(programDelta || 0);
  let programBadgeLabel = 'Maintenance';
  let programBadgeClass = 'border-zinc-500/25 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300';
  if (isCuttingGoal) {
    programBadgeLabel = roundedDelta < 0 ? `Cutting ${roundedDelta.toLocaleString('id-ID')} kkal` : 'Cutting';
    programBadgeClass = 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400';
  } else if (isBulkingGoal) {
    programBadgeLabel = roundedDelta > 0 ? `Bulking +${roundedDelta.toLocaleString('id-ID')} kkal` : 'Bulking';
    programBadgeClass = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400';
  }

  let netToneClass = t.textMuted;
  if (displayKcal > 0 && burnedTotal > 0) {
    if (isCuttingGoal) {
      netToneClass = netDelta < 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400';
    } else if (isBulkingGoal) {
      netToneClass = netDelta > 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-amber-500 dark:text-amber-400';
    } else {
      netToneClass = Math.abs(netDelta) <= 100 ? 'text-emerald-500 dark:text-emerald-400' : 'text-amber-500 dark:text-amber-400';
    }
  }

  let ringColor;
  let remainingText;
  
  if (isBulking) {
    if (remaining < 0) {
      ringColor = STATUS.ok.hex;
      remainingText = 'lewat target';
    } else if (remaining === 0) {
      ringColor = STATUS.ok.hex;
      remainingText = 'pas target';
    } else if (ringProgress >= 0.85) {
      ringColor = STATUS.warn.hex;
      remainingText = 'kkal lagi';
    } else {
      ringColor = STATUS.danger.hex;
      remainingText = 'kkal lagi';
    }
  } else {
    if (remaining < 0) {
      ringColor = STATUS.danger.hex;
      remainingText = 'lewat target';
    } else if (remaining === 0) {
      ringColor = STATUS.ok.hex;
      remainingText = 'pas target';
    } else if (ringProgress >= 0.85) {
      ringColor = STATUS.warn.hex;
      remainingText = 'kkal tersisa';
    } else {
      ringColor = STATUS.ok.hex;
      remainingText = 'kkal tersisa';
    }
  }
  const warnings = useMemo(() => getSmartWarnings(totals, effectiveTargets, dietProfile), [totals, effectiveTargets, dietProfile]);



  const microChips = NUTRIENTS.filter(n => !n.macro && (!n.conditional || dietProfile === 'low_purine'));

  const MacroBar = ({ mkey }) => {
    const target = effectiveTargets[mkey] || 1;
    const value = totals[mkey] || 0;
    const actualPct = (value / target) * 100;
    const barWidth = Math.min(100, Math.max(0, actualPct));
    const mc = MACRO_COLORS[mkey];
    return (
        <div>
          <div className="flex justify-between items-baseline mb-1">
            <span className={`caption ${t.textMuted}`}>{mc.label}</span>
            <div className="flex items-center gap-2">
              <span className="caption font-bold bg-black/10 dark:bg-white/10 px-1.5 py-0.5 rounded" style={{ color: mc.hex }}>{Math.round(actualPct)}%</span>
              <span className={`caption ${t.textMain}`}>{Math.round(value)}<span className={t.textMuted}>/{target}g</span></span>
            </div>
          </div>
          <div className={`h-2 rounded-full overflow-hidden ${t.bgSunken}`}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${barWidth}%`, backgroundColor: mc.hex }} />
          </div>
        </div>
    );
  };

  return (
    <div className="max-w-2xl mx-auto px-4 pt-4 pb-32 space-y-4">
      {/* ===== HEADER: SAPAAN ===== */}
      {/* Nama pakai identitas Logym (logymUser) dulu — itu identitas bersama kedua app;
          jatuh ke nama akun Lomeal sendiri cuma kalau belum connect ke Logym. */}
      <div className="anim-rise flex items-center justify-between">
        <div>
          <h1 className="h1">
            <span className={t.textMain}>Halo, </span>
            <span className={t.textAccent}>{logymUser?.displayName || user?.displayName || 'Sobat'}</span>
          </h1>
          <p className={`body-md ${t.textMuted} mt-0.5`}>{new Date().toLocaleDateString(lang?.locale || 'id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
        </div>

        {/* Tombol Konsul saat Floating Coach sedang di-hide */}
        {isLomyHidden && (
          <button
            onClick={() => {
              window.dispatchEvent(new CustomEvent('toggle-lomy-float', { detail: { action: 'showAndOpen' } }));
            }}
            className="flex flex-col items-center justify-center gap-1 min-h-[44px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 rounded-2xl px-3 py-1.5 hover:bg-emerald-500/25 transition-colors shadow-sm animate-in zoom-in-90 duration-300 active:scale-95 shrink-0"
            title="Buka Coach Lomy"
          >
            <div
              className="w-10 h-10 rounded-full overflow-hidden bg-zinc-900 border-2 border-emerald-400 shadow-sm shrink-0"
              style={{ backgroundImage: "url('/bg-dashboard.webp')", backgroundSize: '240%', backgroundPosition: '45% 10%' }}
            />
            <span className="caption font-bold whitespace-nowrap leading-none">Konsul</span>
          </button>
        )}
      </div>

      {/* ===== AREA ATAS: HERO WIDGET ===== */}
      <div id="lomeal-main-card" className="relative anim-rise pt-2">
        {/* Tombol target settings & pensil biometrik — naik ke luar kartu */}
        <div className="absolute top-0 right-2 z-30 flex items-center gap-2">
          <button onClick={() => setShowTargetSettings(true)} className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full bg-green-500/10 dark:bg-green-500/20 backdrop-blur-md shadow-sm ${t.textMuted} hover:${t.textMain} border ${t.border} transition-colors active:scale-95`} aria-label="Target & preferensi">
            <Settings size={18} />
          </button>
          <button onClick={() => setShowBiometricModal(true)} className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full bg-green-500/10 dark:bg-green-500/20 backdrop-blur-md shadow-sm ${t.textMuted} hover:${t.textMain} border ${t.border} transition-colors active:scale-95`} aria-label="Profil Biometrik">
            <Pencil size={18} />
          </button>
        </div>

        {/* Latar kartu (kaca blur) — ada jarak padding 12px di bawah tombol, dan padding 10px tipis di atas lingkaran */}
        <div className={`absolute inset-x-0 top-[44px] bottom-0 rounded-3xl border ${t.border} ${t.bgCard} ${t.glow} z-0`} />

        {/* Coach: di ATAS latar kartu — muncul menembus batas atas kartu */}
        <div
          className="absolute left-[-1rem] -top-8 w-72 h-[23rem] z-10 pointer-events-none overflow-hidden"
          style={{
            maskImage: 'linear-gradient(to bottom, black 70%, transparent 95%)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 70%, transparent 95%)',
          }}
        >
          <img src="/bg-dashboard.webp" alt="" className={`w-full h-full object-cover object-top origin-top transition-transform duration-500 ease-out ${isChartExpanded ? 'scale-[1.45]' : 'scale-[1.25]'}`} />
        </div>

        <div className="relative z-20 px-5 pb-5 pt-[54px]">
          <div className="flex flex-col items-end gap-4">
            <RingChart size={148} stroke={12} progress={ringProgress} color={ringColor} glass>
              <span className={`text-3xl font-extrabold tabular-nums ${t.textMain}`}>{Math.round(Math.abs(remaining)).toLocaleString('id-ID')}</span>
              <span className={`caption ${t.textMuted}`}>{remainingText}</span>
            </RingChart>

            {/* Kalori Dimakan & Dibakar Highlight */}
            <div className={`py-3.5 px-5 -mx-5 w-[calc(100%+2.5rem)] ${t.bgBox} backdrop-blur-md border-y border-x-0 ${t.border}`}>
              {/* Program Aktif (Cut/Maint/Bulk) & Delta Kalori */}
              <div className="mb-3 pb-2.5 border-b border-black/5 dark:border-white/5 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTargetSettings(true)}
                  className={`inline-flex items-center min-h-[36px] px-3 py-1 rounded-full border caption font-semibold active:scale-95 transition-transform ${programBadgeClass}`}
                  title="Ketuk untuk mengubah fase & target kalori"
                >
                  <span>{programBadgeLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCalorieModal(true)}
                  className="text-right caption font-semibold tabular-nums active:scale-95 transition-transform"
                  title="Selisih kalori dimakan vs dibakar (ketuk untuk rincian)"
                >
                  {displayKcal > 0 && burnedTotal > 0 ? (
                    <span className={netToneClass}>
                      {netDelta > 0
                        ? `Delta +${netDelta.toLocaleString('id-ID')} kkal`
                        : `Delta ${netDelta.toLocaleString('id-ID')} kkal`}
                    </span>
                  ) : (
                    <span className={t.textMuted}>
                      {burnedTotal > 0 ? 'Belum ada asupan' : 'Target harian aktif'}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex justify-between w-full">
                {/* Kiri: Kalori Dimakan */}
                <div className="flex flex-col items-start w-[48%]">
                  <p className={`h3 ${t.textMuted}`}>Kalori Dimakan</p>
                  <p className={`text-xl font-extrabold tabular-nums ${t.textAccent} mt-0.5`}>
                    {Math.round(displayKcal).toLocaleString('id-ID')}
                    <span className={`caption ${t.textMuted} ml-1`}>/ {Math.round(targetKcal).toLocaleString('id-ID')} kkal</span>
                  </p>
                  <p className={`caption ${t.textMuted} mt-0.5`}>
                    {today?.meals ? Object.values(today.meals).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0) : 0} konsumsi
                  </p>
                </div>

                {/* Garis Pemisah Tengah */}
                <div className="w-[1px] bg-black/5 dark:bg-white/5 my-1"></div>

                {/* Kanan: Kalori Dibakar (Interaktif -> Buka Modal 4 Pilar) */}
                <div 
                  onClick={() => setShowCalorieModal(true)}
                  className="flex flex-col items-end w-[48%] text-right cursor-pointer group active:scale-[0.98] transition-transform select-none"
                  title="Klik untuk melihat rincian 4 Pilar Kalori Dibakar (BMR, NEAT, EAT, TEF)"
                >
                  <p className={`h3 ${t.textMuted} group-hover:text-sky-500 transition-colors`}>
                    Kalori Dibakar
                  </p>
                  <p className="text-xl font-extrabold tabular-nums text-sky-500 dark:text-sky-400 mt-0.5">{Math.round(Number(burnedTotal) || 0).toLocaleString('id-ID')}</p>
                  {logymUser ? (
                    <div className={`caption ${t.textMuted} mt-0.5 flex items-center justify-end gap-1.5`}>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 caption font-semibold">Logym</span>
                      {workoutCount > 0 ? `${workoutCount} latihan` : '0 latihan'}
                    </div>
                  ) : (
                    <p className={`caption ${t.textMuted} mt-0.5`}>Logym: {workoutCount > 0 ? `${workoutCount} latihan` : '0 latihan'}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="w-full space-y-3">
              <MacroBar mkey="protein" />
              <MacroBar mkey="carbs" />
              <MacroBar mkey="fat" />
            </div>
          </div>

          <div className="flex justify-between items-center mt-4 relative z-20 w-full px-2">
             <div className="w-8"></div> {/* Spacer untuk keseimbangan */}
             <button
                 onClick={() => {
                     const isExpanding = !isChartExpanded;
                     setIsChartExpanded(isExpanding);
                     try { localStorage.setItem('lomeal_chart_expanded', JSON.stringify(isExpanding)); } catch(e) {}
                     setTimeout(() => {
                         if (isExpanding) {
                             const el = document.getElementById('nutrisi-subcard');
                             if (el) {
                                 const bottom = el.getBoundingClientRect().bottom;
                                 if (bottom > window.innerHeight - 100) {
                                     window.scrollTo({ top: bottom + window.scrollY - window.innerHeight + 120, behavior: 'smooth' });
                                 }
                             }
                         } else {
                             const topEl = document.getElementById('lomeal-main-card');
                             if (topEl) {
                                 window.scrollTo({ top: topEl.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
                             }
                         }
                     }, 320);
                 }}
                 className={`no-swipe min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full bg-green-500/10 dark:bg-green-500/20 backdrop-blur-md shadow-sm ${t.textMuted} hover:${t.textMain} border ${t.border} transition-colors`}
                 aria-label="Rincian mikronutrisi"
             >
                 {isChartExpanded ? <ChevronUp size={18}/> : <ChevronDown size={18}/>}
             </button>
             <div className="w-11 flex justify-end relative">
               {warnings.length > 0 && (
                 <button onClick={() => { setShowWarnings(true); setSelectedNutrientForBreakdown(null); }} aria-label="Perhatian nutrisi" className="relative min-w-[42px] min-h-[42px] inline-flex items-center justify-center text-amber-500 bg-amber-500/10 dark:bg-amber-500/20 rounded-full hover:bg-amber-500/20 transition-colors">
                   <AlertTriangle size={18} />
                 </button>
               )}
             </div>
          </div>
        </div>

        {/* Subcard Accordion Nutrisi */}
        <div id="nutrisi-subcard" className={`grid relative z-10 transition-[grid-template-rows,opacity] duration-300 ease-in-out ${isChartExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'}`}>
            <div className="overflow-hidden">
              <div className={`rounded-b-3xl border border-t-0 ${t.border} bg-white dark:bg-[#0f1d16] relative -mt-5 pt-10 pb-6 px-5`}>
                <div className="flex flex-col gap-3.5">
                  {(() => {
                    const activeMicros = microChips.filter(n => effectiveTargets[n.key] && (totals[n.key] || 0) > 0);
                    
                    if (activeMicros.length === 0) {
                      return <p className={`caption ${t.textMuted} text-center py-2`}>Belum ada data nutrisi mikro yang tercatat hari ini.</p>;
                    }

                    return activeMicros.map(n => {
                      const target = effectiveTargets[n.key];
                      const ratio = (totals[n.key] || 0) / target;
                      const s = statusFor(ratio, { invert: MINIMUM_TARGETS.has(n.key) });
                      const actualPct = ratio * 100;
                      const barWidth = Math.min(100, Math.max(0, actualPct));
                      return (
                        <div key={n.key} className="flex flex-col gap-1">
                          <div className="flex justify-between items-baseline">
                            <span className={`caption ${t.textMuted}`}>{n.label}</span>
                            <div className="flex items-center gap-2">
                               <span className={`caption font-bold ${s.text} bg-black/10 dark:bg-white/10 px-1.5 py-0.5 rounded`}>{Math.round(actualPct)}%</span>
                               <span className={`caption ${t.textMain} tabular-nums`}>{(totals[n.key] || 0) < 10 ? Number((totals[n.key] || 0).toFixed(2)) : Math.round(totals[n.key] || 0)}<span className={t.textMuted}>/{target}{n.unit || 'mg'}</span></span>
                            </div>
                          </div>
                          <div className={`h-2 rounded-full overflow-hidden ${t.bgSunken}`}>
                            <div className={`h-full rounded-full transition-[width] duration-500 ${s.bg}`} style={{ width: `${barWidth}%` }} />
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
        </div>
      </div>

      {/* ===== KARTU TREN KALORI ===== */}
      <div className="relative flex flex-col w-full min-w-0 anim-rise mt-6" style={{ animationDelay: '90ms' }}>
         <div className="relative z-20">
             {/* Latar Belakang Kartu Utama */}
             <div className={`absolute inset-x-0 top-0 bottom-0 rounded-2xl border ${t.border} ${theme === 'dark' ? 'bg-black/40 backdrop-blur-md' : 'bg-white/60 backdrop-blur-md'} shadow-sm z-0`} />

             {/* Coach Pop-out (seperti Logym Aktivitas Harian) */}
             <div 
               className="absolute right-[-1rem] -top-16 bottom-0 w-[65%] z-10 pointer-events-none overflow-hidden"
               style={{
                 maskImage: 'linear-gradient(to bottom, black 85%, transparent 100%)',
                 WebkitMaskImage: 'linear-gradient(to bottom, black 85%, transparent 100%)'
               }}
             >
                 <img src="/bg-lomeal-coach.webp" alt="" className="w-full h-full object-cover object-top origin-top opacity-90" style={{ transform: 'scaleX(-1) scale(1.45) translateX(-20px)' }} />
             </div>

             {/* Konten Kartu */}
             <div className="relative z-20">
             <div className="pt-2 pb-4 no-swipe">
                 <NutritionChart
                      t={t} theme={theme} lang={lang} language={language} daysMap={daysMap} targets={targets} profile={profile}
                     lyfitYearData={lyfitToday === null && lyfitToday === undefined ? null : lyfitYearData}
                     lyfitToday={lyfitToday}
                 />
             </div>
         </div>
      </div>
      </div>

      <LabResultsCard
        t={t} theme={theme} user={user} aiKey={aiKey} profile={profile}
        saveProfilePatch={saveProfilePatch} showAlert={showAlert} showToast={showToast} showConfirm={showConfirm}
      />

      {showTargetSettings && (
        <TargetSettingsModal t={t} theme={theme} profile={profile} logymUser={logymUser} burnedTotal={burnedTotal} saveProfilePatch={saveProfilePatch} onClose={() => setShowTargetSettings(false)} />
      )}

      {showBiometricModal && (
        <BiometricSettingsModal t={t} theme={theme} profile={profile} saveProfilePatch={saveProfilePatch} logymUser={logymUser} onClose={() => setShowBiometricModal(false)} />
      )}

      {showWarnings && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm no-swipe overscroll-none" onClick={() => setShowWarnings(false)}>
          <div
            className={`relative w-full sm:max-w-md rounded-[2rem] border ${t.border} ${t.bgCardSolid} max-h-[88vh] flex flex-col overflow-hidden shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            {!selectedNutrientForBreakdown ? (
              <>
                <div className={`flex items-center justify-between px-5 py-4 border-b ${t.border} shrink-0`}>
                  <h2 className="h2 text-amber-500 flex items-center gap-2">
                    <AlertTriangle size={20} />
                    Perhatian Nutrisi
                  </h2>
                  <button onClick={() => setShowWarnings(false)} aria-label="Tutup" className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full ${t.btnBg} ${t.textMuted} hover:${t.textMain} transition-colors`}>
                    <X size={20} />
                  </button>
                </div>
                <div className="p-5 overflow-y-auto overscroll-contain touch-pan-y space-y-3 flex-1">
                  {warnings.map((w, i) => {
                    const isClickable = w.nutrient && w.nutrient !== 'diet' && w.nutrient !== 'allergy';
                    const s = w.level === 'danger' ? STATUS.danger : STATUS.warn;
                    return (
                      <div 
                        key={i} 
                        onClick={() => isClickable ? setSelectedNutrientForBreakdown(w.nutrient) : null} 
                        className={`flex flex-col gap-1 p-4 rounded-2xl border ${s.soft} ${s.border} ${isClickable ? 'cursor-pointer hover:opacity-80 active:scale-[0.98] transition-transform' : ''}`}
                      >
                        <div className="flex gap-3">
                          <AlertTriangle size={18} className={`shrink-0 ${s.text} mt-0.5`} />
                          <span className={`body-md font-semibold ${t.textMain}`}>{w.message}</span>
                        </div>
                        {isClickable && <span className={`caption opacity-75 ml-8 ${t.textMuted}`}>Ketuk untuk melihat sumber makanan</span>}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              (() => {
                const nut = NUTRIENTS.find(n => n.key === selectedNutrientForBreakdown);
                const contributors = nutrientSources(today, selectedNutrientForBreakdown);

                return (
                  <>
                    <div className={`flex items-center px-5 py-4 border-b ${t.border} shrink-0`}>
                      <button onClick={() => setSelectedNutrientForBreakdown(null)} aria-label="Kembali" className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full ${t.btnBg} ${t.textMuted} mr-2 hover:${t.textMain} transition-colors`}>
                        <X size={18} />
                      </button>
                      <h2 className={`h2 ${t.textMain}`}>Sumber {nut?.label}</h2>
                    </div>
                    <div className="p-5 overflow-y-auto overscroll-contain touch-pan-y space-y-2 flex-1">
                      {contributors.length > 0 ? contributors.map((c, i) => (
                        <div key={i} className={`flex justify-between items-center p-3.5 rounded-xl border ${t.border} ${t.bgSunken}`}>
                          <p className={`body-md font-semibold ${t.textMain} truncate pr-2`}>{c.name}</p>
                          <p className={`body-md font-bold tabular-nums ${t.textAccent} shrink-0`}>
                            {c.amount < 10 ? Number(c.amount.toFixed(2)) : Math.round(c.amount)}<span className="caption font-normal opacity-75 ml-0.5">{nut?.unit}</span>
                          </p>
                        </div>
                      )) : (
                        <p className={`body-md ${t.textMuted} text-center py-6`}>Belum ada data sumber makanan untuk nutrisi ini.</p>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}
      {/* ===== MODAL METABOLISME HARIAN (TDEE) ===== */}
      {showCalorieModal && (
        <div 
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm no-swipe overscroll-none"
          onClick={() => setShowCalorieModal(false)}
        >
          <div
            className={`relative w-full sm:max-w-md rounded-[2rem] border ${t.border} ${t.bgCardSolid} max-h-[88vh] flex flex-col overflow-hidden shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className={`flex items-center justify-between px-5 py-4 border-b ${t.border} shrink-0`}>
              <div>
                <h2 className={`h2 ${t.textMain}`}>
                  Metabolisme Harian (TDEE)
                </h2>
                <p className={`caption ${t.textMuted} mt-0.5`}>
                  Total seluruh energi yang dibakar tubuh dalam 24 jam.
                </p>
              </div>
              <button 
                onClick={() => setShowCalorieModal(false)} 
                aria-label="Tutup"
                className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full ${t.btnBg} ${t.textMuted} hover:${t.textMain} transition-colors shrink-0`}
              >
                <X size={20} />
              </button>
            </div>

            {/* Content List */}
            <div className="p-5 overflow-y-auto overscroll-contain touch-pan-y space-y-3 flex-1">
              {/* Total Banner */}
              <div className={`p-4 rounded-2xl border ${t.borderAccentSoft} ${t.bgAccentSoft} flex items-baseline justify-between`}>
                <span className={`body-md font-bold ${t.textAccent}`}>
                  Total Kalori Dibakar
                </span>
                <div className="flex items-baseline gap-1">
                  <span className={`text-2xl font-extrabold tabular-nums ${t.textAccent}`}>
                    {Math.round(Number(burnedTotal) || 0).toLocaleString('id-ID')}
                  </span>
                  <span className={`caption ${t.textMuted}`}>kkal</span>
                </div>
              </div>

              {/* 4 Pilar List */}
              <div className="divide-y divide-black/5 dark:divide-white/10 pt-1">
                {/* 1. BMR */}
                <div className="py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="body-md font-bold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0"></span>
                      BMR (Basal Metabolic Rate)
                    </div>
                    <p className={`caption ${t.textMuted} mt-0.5 leading-snug`}>
                      Energi dasar organ vital saat istirahat (Mifflin-St Jeor).
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`body-lg font-bold tabular-nums ${t.textMain} whitespace-nowrap`}>
                      {Math.round(Number(bmrDisplay) || 0).toLocaleString('id-ID')}{' '}
                      <span className={`caption font-normal ${t.textMuted}`}>kkal</span>
                    </span>
                  </div>
                </div>

                {/* 2. NEAT */}
                <div className="py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="body-md font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0"></span>
                      NEAT (Aktivitas Spontan)
                    </div>
                    <p className={`caption ${t.textMuted} mt-0.5 leading-snug`}>
                      Gerak spontan harian ({Math.round(Number(stepsCount) || 0).toLocaleString('id-ID')} langkah) non-olahraga.
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`body-lg font-bold tabular-nums ${t.textMain} whitespace-nowrap`}>
                      {Math.round(Number(neatKcal) || 0).toLocaleString('id-ID')}{' '}
                      <span className={`caption font-normal ${t.textMuted}`}>kkal</span>
                    </span>
                  </div>
                </div>

                {/* 3. EAT */}
                <div className="py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="body-md font-bold text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-teal-500 shrink-0"></span>
                      EAT (Olahraga & Latihan)
                    </div>
                    <p className={`caption ${t.textMuted} mt-0.5 leading-snug`}>
                      {workoutCount > 0 
                        ? `Latihan beban & kardio terencana di Logym (${workoutCount} latihan).`
                        : 'Belum ada catatan latihan Logym hari ini.'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`body-lg font-bold tabular-nums ${t.textMain} whitespace-nowrap`}>
                      {Math.round(Number(eatKcal) || 0).toLocaleString('id-ID')}{' '}
                      <span className={`caption font-normal ${t.textMuted}`}>kkal</span>
                    </span>
                  </div>
                </div>

                {/* 4. TEF */}
                <div className="py-3 flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="body-md font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                      TEF (Efek Termik Makanan)
                    </div>
                    {tefCalc.hasMacros ? (
                      <div className={`caption ${t.textMuted} mt-1 space-y-0.5 leading-snug`}>
                        <div>• Protein ({Math.round(tefCalc.macros.protein)}g × 25% = ~{Math.round(tefCalc.breakdown.protein)} kkal)</div>
                        <div>• Karbo ({Math.round(tefCalc.macros.carbs)}g × 7.5% = ~{Math.round(tefCalc.breakdown.carbs)} kkal)</div>
                        <div>• Lemak ({Math.round(tefCalc.macros.fat)}g × 2% = ~{Math.round(tefCalc.breakdown.fat)} kkal)</div>
                      </div>
                    ) : (
                      <p className={`caption ${t.textMuted} mt-0.5 leading-snug`}>
                        Energi memproses & mencerna nutrisi makanan (~10%).
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`body-lg font-bold tabular-nums ${t.textMain} whitespace-nowrap`}>
                      {Math.round(Number(tefCalc.total) || 0).toLocaleString('id-ID')}{' '}
                      <span className={`caption font-normal ${t.textMuted}`}>kkal</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Kalkulasi Target Makan Hari Ini */}
              <div className={`p-4 rounded-2xl border ${t.border} ${t.bgSunken} space-y-2`}>
                <div className="flex items-center justify-between">
                  <span className={`h3 ${t.textMuted}`}>
                    Kalkulasi Target Makan
                  </span>
                  <button
                    type="button"
                    onClick={() => { setShowCalorieModal(false); setShowTargetSettings(true); }}
                    className={`caption font-bold ${t.textAccent} hover:underline`}
                  >
                    Ubah Program
                  </button>
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className={t.textMuted}>{logymUser ? 'Kalori Dibakar Hari Ini' : 'TDEE Dasar (Istirahat)'}</span>
                    <span className={`font-bold tabular-nums ${t.textMain}`}>
                      {Math.round(Number(logymUser ? burnedTotal : baseTdee) || 0).toLocaleString('id-ID')} kkal
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className={t.textMuted}>Program ({programBadgeLabel})</span>
                    <span className={`font-bold tabular-nums ${programDelta < 0 ? 'text-amber-500' : programDelta > 0 ? 'text-emerald-500' : t.textMain}`}>
                      {roundedDelta > 0 ? `+${roundedDelta.toLocaleString('id-ID')}` : roundedDelta.toLocaleString('id-ID')} kkal
                    </span>
                  </div>
                  {isTargetFloored && (
                    <p className="caption text-amber-500 font-semibold">
                      * Dinaikkan ke batas aman minimum ({safeMinKcal.toLocaleString('id-ID')} kkal).
                    </p>
                  )}
                  <div className="pt-1.5 border-t border-black/10 dark:border-white/10 flex justify-between items-baseline">
                    <span className={`font-bold ${t.textMain}`}>Target Makan Hari Ini</span>
                    <span className={`text-base font-extrabold tabular-nums ${t.textAccent}`}>
                      {Math.round(targetKcal).toLocaleString('id-ID')} kkal
                    </span>
                  </div>
                  {displayKcal > 0 && burnedTotal > 0 && (
                    <div className="pt-1 flex justify-between caption">
                      <span className={t.textMuted}>
                        Delta ({Math.round(displayKcal).toLocaleString('id-ID')} − {Math.round(burnedTotal).toLocaleString('id-ID')})
                      </span>
                      <span className={`font-bold tabular-nums ${netToneClass}`}>
                        {netDelta > 0 ? `+${netDelta.toLocaleString('id-ID')}` : netDelta.toLocaleString('id-ID')} kkal
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardTab;
