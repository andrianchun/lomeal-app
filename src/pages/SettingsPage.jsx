// src/pages/SettingsPage.jsx — port struktur 3-tab dari lyfit.app/src/modals/SettingsModal.jsx
// (Preferensi/FAQ/Lanjutan), diadaptasi untuk Lomeal. Field yang dilewati (Jarak km/mi,
// Apple Health, Kepribadian/Memori Lomy BELUM punya chat-consumer) dijelaskan inline.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X, Moon, Sun, Globe, Volume2, VolumeX, Timer, Upload, CalendarDays,
  Bell, BellOff, Clock, Activity, Scale, Ruler, Thermometer, Plus,
  MessageCircle, Brain, HelpCircle, ChevronDown, Copy, Lock, RefreshCw, DownloadCloud, Camera,
  FileText, ShieldCheck, ChevronRight, Search, Check, Share2
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { getLang } from '../i18n';
import { SUPPORTED_LANGUAGES, normalizeLangCode } from '../utils/i18n';
import LanguageFlag from '../components/LanguageFlag';
import { centerOnClick } from '../utils/stripCenter';
import AdminDashboard from './AdminDashboard';
import LegalModal from '../components/LegalModal';
import useBackClose from '../hooks/useBackClose';

const AI_PERSONAS = [
  { key: 'santai', label: 'Santai' },
  { key: 'tegas', label: 'Tegas' },
  { key: 'empatik', label: 'Empatik' },
];

const Toggle2 = ({ leftLabel, rightLabel, leftActive, onLeft, onRight, t, leftIcon: LeftIcon, rightIcon: RightIcon, widthClass = "w-32" }) => (
  <div className={`relative flex ${widthClass} p-1 rounded-full ${t.btnBg} shrink-0`}>
    <div
      className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`}
      style={{ transform: leftActive ? 'translateX(0)' : 'translateX(100%)', left: '4px' }}
    />
    <button onClick={onLeft} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 text-xs font-bold transition-colors duration-300 ${leftActive ? 'text-white' : t.textMuted}`}>
      {LeftIcon ? <LeftIcon size={16} /> : leftLabel}
    </button>
    <button onClick={onRight} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 text-xs font-bold transition-colors duration-300 ${!leftActive ? 'text-white' : t.textMuted}`}>
      {RightIcon ? <RightIcon size={16} /> : rightLabel}
    </button>
  </div>
);

const Row = ({ icon: Icon, label, t, children, first }) => (
  <div className={`flex justify-between items-center py-2 ${first ? '' : 'border-t border-black/5 dark:border-white/5'}`}>
    <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
      <Icon size={20} className={t.textAccent} />
      <span className="font-bold text-sm">{label}</span>
    </div>
    {children}
  </div>
);

const Section = ({ title, icon: Icon, t, children }) => (
  <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-2`}>
    {title && (
      <p className={`h3 ${t.textMuted} mb-2 flex items-center gap-2`}>
        {Icon && <Icon size={16} />} {title}
      </p>
    )}
    {children}
  </div>
);

const SettingsPage = ({
  t, theme, lang: langProp, settings = {}, updateSetting, logymUser, logymApiKeys = [],
  onClose, onLogout, showAlert, showToast, showConfirm,
  exportData, handleImportFile,
  onToggleHealthConnect, healthConnected, healthAvailable, onHcBackfill,
  onDeleteAccount, syncAllNutritionToLogym, lomealUser,
  otaAvailable, otaState, currentVer, onUpdateApp, downloadProgress,
}) => {
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [langSearchQuery, setLangSearchQuery] = useState('');
  useBackClose(true, () => {
    if (showLanguagePicker) {
      setShowLanguagePicker(false);
      return;
    }
    onClose();
  });
  const [activeTab, setActiveTab] = useState('preferensi');
  const [hcBackfilling, setHcBackfilling] = useState(false);
  const [hcConnecting, setHcConnecting] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  // Dokumen hukum lengkap dibaca dari sini — dulu satu-satunya jalan masuknya adalah
  // tautan di langkah persetujuan onboarding, yang sesudah disetujui tidak pernah muncul lagi.
  const [legalType, setLegalType] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [autoSaveCamera, setAutoSaveCamera] = useState(() => localStorage.getItem('lomeal_autosave_camera') !== 'false');

  const handleSyncAll = async () => {
    if (!syncAllNutritionToLogym || isSyncing) return;

    const lomealEmail = lomealUser?.email || '(tidak diketahui)';
    const logymEmail = logymUser?.email || '(tidak diketahui)';
    const emailMismatch = lomealUser?.email && logymUser?.email && lomealUser.email !== logymUser.email;

    // Log diagnostik — cek di browser console jika ada bug cross-account
    console.log('[SyncAll] Lomeal user:', lomealEmail, '| Logym user:', logymEmail, '| logymUID:', logymUser?.uid);

    if (emailMismatch) {
      showAlert?.(`⚠️ Sinkronisasi DIBLOKIR karena akun tidak cocok!\n\nLomeal (sumber data): ${lomealEmail}\nLogym (tujuan tulis): ${logymEmail}\n\nIni menandakan bug di koneksi Logym — jangan lakukan sinkronisasi sampai masalah ini diperbaiki untuk menghindari data bercampur.`);
      return;
    }

    const confirmed = await showConfirm?.(`Data makan Lomeal akan ditulis ke akun Logym:\n\n${logymEmail}\n\nLanjutkan?`);
    if (!confirmed) return;

    setIsSyncing(true);
    try {
      const count = await syncAllNutritionToLogym();
      showAlert?.(`Sinkronisasi selesai! ${count} hari riwayat Lomeal telah dikirim ke Logym (${logymEmail}).`);
    } catch (e) {
      showAlert?.('Sinkronisasi gagal: ' + (e?.message || 'Error tidak dikenal'));
    } finally {
      setIsSyncing(false);
    }
  };

  // Swipe kiri/kanan pindah tab Preferensi/FAQ/Lanjutan — pola sama kayak swipe lokal
  // ProfileModal Logym (modal ini udah .no-swipe jadi gak bentrok sama swipe global App.jsx).
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!lomealUser?.uid) { setIsAdmin(false); return; }
    getDoc(doc(db, 'logym_admins', lomealUser.uid))
      .then((snap) => { if (!cancelled) setIsAdmin(snap.exists()); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });
    return () => { cancelled = true; };
  }, [lomealUser?.uid]);
  const SETTINGS_TABS = ['preferensi', 'faq', 'lanjutan', ...(isAdmin ? ['admin'] : [])];
  const swipeRef = useRef({ x: 0, y: 0 });
  const handleSwipeStart = (e) => {
    if (e.target.closest('input[type="range"]')) return;
    swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const handleSwipeEnd = (e) => {
    if (e.target.closest('input[type="range"]')) return;
    const dx = e.changedTouches[0].clientX - swipeRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeRef.current.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const idx = SETTINGS_TABS.indexOf(activeTab);
      if (dx < 0 && idx < SETTINGS_TABS.length - 1) setActiveTab(SETTINGS_TABS[idx + 1]);
      else if (dx > 0 && idx > 0) setActiveTab(SETTINGS_TABS[idx - 1]);
    }
  };
  const language = settings.language || 'ID';
  const normalizedLangCode = normalizeLangCode(language);
  const lang = langProp || getLang(normalizedLangCode);
  const faqItems = lang.faqItems || getLang(normalizedLangCode).faqItems;
  const units = settings.units || {};
  const userApiKeys = settings.userApiKeys || [];

  const filteredLanguages = useMemo(() => {
    const q = langSearchQuery.trim().toLowerCase();
    if (!q) return SUPPORTED_LANGUAGES;
    return SUPPORTED_LANGUAGES.filter((item) => (
      item.name.toLowerCase().includes(q)
      || item.nativeName.toLowerCase().includes(q)
      || item.code.toLowerCase().includes(q)
    ));
  }, [langSearchQuery]);

  return (
    <div className={`fixed inset-0 z-[999] ${t.bgApp} flex flex-col animate-in slide-in-from-bottom-full duration-300 no-swipe overscroll-none`}
      onTouchStart={handleSwipeStart} onTouchEnd={handleSwipeEnd}>
      <div className={`relative px-4 pt-safe pb-4 border-b ${t.border} shrink-0 flex items-center justify-between`}>
        <h1 className={`text-2xl font-extrabold ${t.textMain} tracking-tight`}>{lang.settings}</h1>
        <button onClick={onClose} aria-label={lang.close || 'Tutup'} className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full ${t.btnBg}`}>
          <X size={20} className={t.textMain} />
        </button>
      </div>

      <div onClick={centerOnClick} className={`flex border-b ${t.border} px-2 shrink-0 overflow-x-auto hide-scrollbar`}>
        {[['preferensi', lang.tabPreferensi], ['faq', lang.tabFaq], ['lanjutan', lang.tabLanjutan], ...(isAdmin ? [['admin', 'Admin']] : [])].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex-1 min-h-[44px] py-3 text-sm font-bold border-b-2 whitespace-nowrap px-4 transition-colors ${activeTab === id ? `${t.borderAccent} ${t.textMain}` : `border-transparent ${t.textMuted}`}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-6">
        {activeTab === 'preferensi' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <Section t={t}>
              <Row icon={theme === 'dark' ? Moon : Sun} label={lang.theme} t={t} first>
                <Toggle2 t={t} leftIcon={Moon} rightIcon={Sun} leftActive={theme === 'dark'}
                  onLeft={() => updateSetting('theme', 'dark')} onRight={() => updateSetting('theme', 'light')} />
              </Row>
              <Row icon={Globe} label={lang.lang} t={t}>
                <button
                  type="button"
                  onClick={() => { setLangSearchQuery(''); setShowLanguagePicker(true); }}
                  className={`min-h-[42px] max-w-[62%] px-3.5 py-2 rounded-full ${t.btnBg} flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition-[color,background-color,opacity,transform]`}
                >
                  <LanguageFlag locale={lang?.locale || 'id-ID'} className="w-5 h-3.5" />
                  <span className={`text-sm font-bold ${t.textMain} truncate`}>
                    {lang?.nativeName || 'Bahasa Indonesia'}
                  </span>
                  <ChevronRight size={16} className={`${t.textMuted} shrink-0`} />
                </button>
              </Row>
              <Row icon={Clock} label={lang.timeFormat} t={t}>
                <Toggle2 t={t} leftLabel="24 Jam" rightLabel="12 Jam" leftActive={(settings.timeFormat || localStorage.getItem('lomeal_time_format') || '24h') !== '12h'}
                  onLeft={() => { updateSetting('timeFormat', '24h'); localStorage.setItem('lomeal_time_format', '24h'); }}
                  onRight={() => { updateSetting('timeFormat', '12h'); localStorage.setItem('lomeal_time_format', '12h'); }} />
              </Row>
              <Row icon={settings.soundEnabled ? Volume2 : VolumeX} label={lang.sound} t={t}>
                <Toggle2 t={t} leftIcon={Volume2} rightIcon={VolumeX} leftActive={!!settings.soundEnabled}
                  onLeft={() => updateSetting('soundEnabled', true)} onRight={() => updateSetting('soundEnabled', false)} />
              </Row>
              <Row icon={CalendarDays} label={lang.weekStart} t={t}>
                <Toggle2 t={t} leftLabel={lang.monday} rightLabel={lang.sunday} leftActive={settings.weekStartDay !== 0}
                  onLeft={() => updateSetting('weekStartDay', 1)} onRight={() => updateSetting('weekStartDay', 0)} />
              </Row>
              <Row icon={Camera} label={lang.savePhotoAuto || 'Simpan Foto Otomatis'} t={t}>
                <Toggle2 t={t} leftLabel={lang.yes || 'Ya'} rightLabel={lang.no || 'Tidak'} leftActive={autoSaveCamera}
                  onLeft={() => { setAutoSaveCamera(true); localStorage.setItem('lomeal_autosave_camera', 'true'); }}
                  onRight={() => { setAutoSaveCamera(false); localStorage.setItem('lomeal_autosave_camera', 'false'); }} />
              </Row>
            </Section>

            <p className={`h3 ${t.textMuted} pt-2`}>{lang.unitSection}</p>
            <Section t={t}>
              <Row icon={Scale} label={lang.weight} t={t} first>
                <Toggle2 t={t} leftLabel="Kg" rightLabel="Lbs" leftActive={units.weight !== 'lbs'}
                  onLeft={() => updateSetting('units', { ...units, weight: 'kg' })}
                  onRight={() => updateSetting('units', { ...units, weight: 'lbs' })} />
              </Row>
              <Row icon={Ruler} label={lang.height} t={t}>
                <Toggle2 t={t} leftLabel="Cm" rightLabel="Ft/In" leftActive={units.height !== 'ft'}
                  onLeft={() => updateSetting('units', { ...units, height: 'cm' })}
                  onRight={() => updateSetting('units', { ...units, height: 'ft' })} />
              </Row>
              <Row icon={Thermometer} label={lang.temperature} t={t}>
                <Toggle2 t={t} leftLabel="°C" rightLabel="°F" leftActive={units.temp !== 'f'}
                  onLeft={() => updateSetting('units', { ...units, temp: 'c' })}
                  onRight={() => updateSetting('units', { ...units, temp: 'f' })} />
              </Row>
              <Row icon={Activity} label={lang.bmiStandard} t={t}>
                <Toggle2 t={t} leftLabel={lang.asia} rightLabel={lang.western} leftActive={settings.biometricStandard !== 'western'}
                  onLeft={() => updateSetting('biometricStandard', 'asia')}
                  onRight={() => updateSetting('biometricStandard', 'western')} />
              </Row>
            </Section>
          </div>
        )}

        {activeTab === 'faq' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <Section title={lang.faqTitle} icon={HelpCircle} t={t}>
              <div className="space-y-1">
                {faqItems.map((item, i) => (
                  <div key={i} className={i === 0 ? '' : 'border-t border-black/5 dark:border-white/5'}>
                    <button onClick={() => setOpenFaqIndex(openFaqIndex === i ? null : i)} className="w-full flex items-center justify-between gap-3 py-3 text-left">
                      <span className={`font-bold text-sm ${t.textMain}`}>{item.q}</span>
                      <ChevronDown size={16} className={`shrink-0 ${t.textMuted} transition-transform duration-200 ${openFaqIndex === i ? 'rotate-180' : ''}`} />
                    </button>
                    {openFaqIndex === i && (
                      <p className={`body-md ${t.textMuted} leading-relaxed pb-3 pr-6 animate-in fade-in duration-200`}>{item.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </Section>

            <Section title={lang.legalDocs || 'Dokumen Hukum'} icon={FileText} t={t}>
              <div className="space-y-1">
                {[
                  ['tos', FileText, lang.terms || 'Syarat & Ketentuan'],
                  ['privacy', ShieldCheck, lang.privacy || 'Kebijakan Privasi'],
                ].map(([type, Icon, label]) => (
                  <button key={type} onClick={() => setLegalType(type)}
                    className="w-full flex items-center gap-3 py-3 text-left">
                    <Icon size={16} className={t.textMuted} />
                    <span className={`flex-1 body-md ${t.textMain}`}>{label}</span>
                    <ChevronRight size={16} className={t.textMuted} />
                  </button>
                ))}
              </div>
            </Section>
          </div>
        )}

        <LegalModal type={legalType} onClose={() => setLegalType(null)} t={t} isDark={theme === 'dark'} />

        {activeTab === 'admin' && isAdmin && (
          <div className="animate-in fade-in duration-300">
            <AdminDashboard
              user={lomealUser}
              t={t}
              embedded={true}
              isAdmin={isAdmin}
              showConfirm={showConfirm}
              showAlert={showAlert}
              showToast={showToast}
            />
          </div>
        )}

        {activeTab === 'lanjutan' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            {/* API UNTUK Lomy */}
            <Section title={lang.apiSection} icon={Activity} t={t}>
              <div className="space-y-2">
                {userApiKeys.map((key, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="password"
                      value={key}
                      onChange={(e) => {
                        const next = [...userApiKeys];
                        next[index] = e.target.value;
                        updateSetting('userApiKeys', next);
                      }}
                      placeholder={lang.apiPlaceholder}
                      autoComplete="new-password"
                      className={`flex-1 font-mono text-sm px-4 py-2.5 rounded-xl outline-none border ${t.border} ${t.inputBg} ${t.textMain}`}
                    />
                    <button
                      onClick={() => updateSetting('userApiKeys', userApiKeys.filter((_, i) => i !== index))}
                      className={`p-2.5 rounded-xl ${t.btnBg} text-rose-500 shrink-0`}
                    >
                      <X size={18} />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => updateSetting('userApiKeys', [...userApiKeys, ''])}
                  className={`w-full py-2.5 rounded-xl border border-dashed ${t.borderDashed} ${t.btnBg} ${t.textMain} font-bold text-sm flex items-center justify-center gap-2`}
                >
                  <Plus size={16} /> {lang.addApiKey}
                </button>
                <p className={`caption ${t.textMuted} leading-tight`}>{lang.apiHint}</p>
                <a href="https://aistudio.google.com" target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 caption font-bold ${t.textAccent}`}>
                  Ambil API Key Gemini gratis →
                </a>
              </div>

              {logymUser && logymApiKeys.length > 0 && (
                <div className={`mt-3 pt-3 border-t ${t.border} space-y-2`}>
                  <p className={`caption font-bold ${t.textMuted} flex items-center gap-1.5`}>
                    <Lock size={14} /> {lang.fromLogym}
                  </p>
                  {logymApiKeys.map((key, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <div className={`flex-1 font-mono text-sm px-4 py-2.5 rounded-xl border ${t.border} ${t.bgSunken} ${t.textMuted}`}>
                        {'•'.repeat(Math.min(24, key.length))}
                      </div>
                      <button
                        onClick={() => { updateSetting('userApiKeys', [...userApiKeys, key]); showAlert?.('Kunci disalin ke Lomeal.'); }}
                        className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl ${t.bgAccentSoft} ${t.textAccent} shrink-0`}
                        title={lang.copyToLomeal}
                      >
                        <Copy size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {logymUser && syncAllNutritionToLogym && (
                <div className={`mt-3 pt-3 border-t ${t.border}`}>
                  <p className={`caption font-bold ${t.textMuted} mb-2 flex items-center gap-1.5`}>
                    <RefreshCw size={14} /> Migrasi Data Historis (Satu Kali)
                  </p>
                  <button
                    onClick={handleSyncAll}
                    disabled={isSyncing}
                    className={`w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-colors ${
                      isSyncing ? 'opacity-50 cursor-not-allowed' : 'active:scale-95'
                    } ${t.bgAccentSoft} ${t.textAccent} border ${t.border}`}
                  >
                    <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
                    {isSyncing ? 'Menyinkronkan...' : 'Push Riwayat Lama ke Logym'}
                  </button>
                  <p className={`caption ${t.textMuted} mt-1.5 leading-tight`}>
                    Hanya untuk data sebelum fitur sinkronisasi otomatis aktif. Setelah itu, semua perubahan di Lomeal langsung tersinkron ke Logym secara otomatis tanpa perlu tombol ini.
                  </p>
                </div>
              )}
            </Section>

            {/* KEPRIBADIAN & MEMORI Lomy COACH — settings disiapkan, chat interface menyusul pass terpisah */}
            <Section title={lang.aiCoachPersonality} icon={MessageCircle} t={t}>
              <div className="grid grid-cols-3 gap-2">
                {AI_PERSONAS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => updateSetting('aiCoachPersona', p.key)}
                    className={`min-h-[44px] py-3 rounded-xl transition-colors flex items-center justify-center ${settings.aiCoachPersona === p.key ? `${t.bgAccent} text-white shadow-sm` : `${t.btnBg} ${t.textMuted}`}`}
                  >
                    <span className="body-md font-bold">{p.label}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title={lang.aiCoachMemory} icon={Brain} t={t}>
              {(!settings.aiCoachMemory || settings.aiCoachMemory.length === 0) ? (
                <p className={`body-md ${t.textMuted} leading-relaxed`}>{lang.aiCoachMemoryEmpty}</p>
              ) : (
                <div className="space-y-2">
                  {settings.aiCoachMemory.map((m, i) => (
                    <div key={i} className={`flex items-start gap-2 p-2.5 rounded-xl ${t.inputBg} border ${t.border}`}>
                      <p className={`flex-1 body-md ${t.textMain} leading-relaxed`}>{m}</p>
                      <button
                        onClick={() => updateSetting('aiCoachMemory', settings.aiCoachMemory.filter((_, idx) => idx !== i))}
                        aria-label="Hapus"
                        className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-full text-rose-500 shrink-0"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            {/* PENGINGAT CATAT MAKAN */}
            <Section title={lang.reminderSection} icon={Clock} t={t}>
              <Row icon={Clock} label={lang.reminderTime} t={t} first>
                <input
                  type="time"
                  value={settings.reminderTime || '19:00'}
                  onChange={(e) => updateSetting('reminderTime', e.target.value)}
                  className={`w-32 text-center font-bold px-2 py-1.5 rounded-xl outline-none border ${t.border} ${t.inputBg} ${t.textMain}`}
                />
              </Row>
              <Row icon={settings.reminderEnabled ? Bell : BellOff} label={lang.reminderToggle} t={t}>
                <Toggle2 t={t} leftIcon={BellOff} rightIcon={Bell} leftActive={!settings.reminderEnabled}
                  onLeft={() => updateSetting('reminderEnabled', false)} onRight={() => updateSetting('reminderEnabled', true)} />
              </Row>
            </Section>

            {/* KONEKSI DATA KESEHATAN */}
            <Section title={lang.healthSection} icon={Activity} t={t}>
              <div className="flex items-center justify-between">
                <span className={`font-bold text-sm ${t.textMain}`}>{lang.healthConnect}</span>
                <button
                  disabled={hcConnecting}
                  onClick={async () => {
                    setHcConnecting(true);
                    try { await onToggleHealthConnect(); } finally { setHcConnecting(false); }
                  }}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all disabled:opacity-50 ${healthConnected ? `${t.bgAccent} text-white shadow-sm` : `${t.btnBg} ${t.textMuted}`}`}
                >
                  {hcConnecting ? 'Menghubungkan...' : (healthConnected ? lang.connected : lang.connect)}
                </button>
              </div>
              {!healthAvailable && (
                <p className={`caption ${t.textMuted} leading-tight`}>Aktif di aplikasi Android (Capacitor) — belum tersedia di browser web.</p>
              )}
              {healthConnected && (
                <button
                  disabled={hcBackfilling}
                  onClick={async () => {
                    setHcBackfilling(true);
                    try { await onHcBackfill(30); } finally { setHcBackfilling(false); }
                  }}
                  className={`w-full mt-2 py-2.5 rounded-xl border border-dashed ${t.borderDashed} ${t.btnBg} ${t.textMain} font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50`}
                >
                  {hcBackfilling ? 'Menyinkronkan histori 30 hari...' : 'Sinkron Ulang Histori 30 Hari'}
                </button>
              )}
            </Section>

            {/* BACKUP & RESTORE */}
            <Section title={lang.backupSection} icon={Share2} t={t}>
              <div className="flex space-x-3">
                <button onClick={exportData} className={`flex-1 min-h-[44px] flex items-center justify-center space-x-2 py-3 rounded-xl font-bold ${t.btnBg} ${t.textMain} border ${t.border} active:scale-95 transition-transform`}>
                  <Share2 size={16} /> <span>{lang.export}</span>
                </button>
                <label className={`flex-1 min-h-[44px] flex items-center justify-center space-x-2 py-3 rounded-xl font-bold ${t.btnBg} ${t.textMain} cursor-pointer border ${t.border} active:scale-95 transition-transform`}>
                  <Upload size={16} /> <span>{lang.import}</span>
                  <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
                </label>
              </div>
            </Section>

            {/* PEMBARUAN APLIKASI */}
            <Section title="Pembaruan Aplikasi" icon={DownloadCloud} t={t}>
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className={`font-bold text-sm ${t.textMain}`}>
                    Lomeal v{currentVer}
                  </span>
                  {otaAvailable && (
                    <span className="caption font-bold text-rose-500">
                      Versi {otaState.version} tersedia
                    </span>
                  )}
                </div>
                {otaAvailable && downloadProgress === null ? (
                  <button
                    onClick={onUpdateApp}
                    className={`min-h-[42px] px-4 py-1.5 rounded-full text-sm font-bold transition-colors ${t.bgAccent} text-white shadow-sm active:scale-95`}
                  >
                    Update
                  </button>
                ) : downloadProgress !== null && downloadProgress !== undefined ? (
                  <button
                    disabled
                    className={`min-h-[42px] px-4 py-1.5 rounded-full text-sm font-bold transition-colors ${t.btnBg} ${t.textMuted}`}
                  >
                    Mengunduh {downloadProgress}%
                  </button>
                ) : (
                  <button
                    disabled
                    className={`min-h-[42px] px-4 py-1.5 rounded-full text-sm font-bold transition-colors ${t.btnBg} ${t.textMuted} opacity-70`}
                  >
                    Terbaru
                  </button>
                )}
              </div>

              {downloadProgress !== null && downloadProgress !== undefined && (
                <div className="w-full bg-black/10 dark:bg-white/10 rounded-full h-1.5 mt-3 overflow-hidden">
                  <div
                    className={`${t.bgAccent} h-1.5 rounded-full transition-[width] duration-200 ease-out`}
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
              )}

              <p className={`caption ${t.textMuted} leading-tight mt-2`}>
                {otaAvailable
                  ? "Ada pembaruan baru yang bisa langsung kamu unduh."
                  : "Kamu sudah menggunakan versi terbaru Lomeal."}
              </p>
            </Section>

            {/* ZONA BERBAHAYA */}
            <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/5 space-y-3 mt-8">
              <p className="h3 text-rose-500 font-bold mb-2">{lang.dangerZone}</p>
              <p className={`caption ${t.textMuted} leading-tight`}>{lang.dangerZoneDesc}</p>
              <button
                onClick={async () => {
                  if (await showConfirm(lang.dangerZoneDesc, { title: lang.deleteAccount, confirmText: lang.deleteAccount, danger: true })) {
                    if (await showConfirm('Konfirmasi terakhir — beneran hapus akun sekarang?', { danger: true })) {
                      onDeleteAccount();
                    }
                  }
                }}
                className="w-full min-h-[44px] py-3 rounded-xl font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20 text-sm active:scale-95 transition-colors mt-2"
              >
                {lang.deleteAccount}
              </button>
            </div>
          </div>
        )}

        <button onClick={onLogout} className={`w-full min-h-[48px] py-3 rounded-2xl bg-rose-500 text-white font-bold mt-4`}>
          {lang.logout}
        </button>

        <div className="py-6 text-center">
          <p className={`caption font-bold ${t.textMuted}`}>Lomeal App v{currentVer}</p>
        </div>
      </div>

      {showLanguagePicker && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200 overscroll-none no-swipe"
          onClick={() => setShowLanguagePicker(false)}
        >
          <div
            className={`w-full sm:max-w-md h-[82vh] ${t.bgApp} border ${t.border} rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden overscroll-contain touch-pan-y`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-5 pt-5 pb-3 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
              <h3 className={`h2 ${t.textMain}`}>
                {lang?.chooseLanguage || 'Pilih Bahasa'}
              </h3>
              <button
                type="button"
                data-close-modal="true"
                onClick={() => setShowLanguagePicker(false)}
                aria-label={lang?.close || 'Tutup'}
                className={`min-w-[42px] min-h-[42px] rounded-full ${t.btnBg} ${t.textMain} flex items-center justify-center hover:opacity-80 transition-opacity`}
              >
                <X size={20} />
              </button>
            </div>

            <div className={`px-5 py-3 border-b ${t.border} shrink-0`}>
              <div className={`flex items-center gap-2.5 px-3.5 rounded-2xl ${t.inputBg} border ${t.border} focus-within:border-green-500 transition-colors`}>
                <Search size={18} className={`${t.textMuted} shrink-0`} />
                <input
                  type="text"
                  value={langSearchQuery}
                  onChange={(e) => setLangSearchQuery(e.target.value)}
                  placeholder={lang?.searchLanguage || 'Cari bahasa...'}
                  className={`w-full py-3 bg-transparent outline-none text-sm font-medium ${t.textMain}`}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-black/5 dark:divide-white/5 overscroll-contain touch-pan-y hide-scrollbar">
              {filteredLanguages.map((item) => {
                const isSelected = item.code === normalizedLangCode;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      updateSetting('language', item.code);
                      setShowLanguagePicker(false);
                    }}
                    className={`w-full min-h-[48px] px-5 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? t.bgAccentSoft
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <LanguageFlag locale={item.locale} className="w-6 h-4" />
                      <div className="min-w-0">
                        <p className={`text-sm font-bold ${isSelected ? t.textAccent : t.textMain} truncate`}>
                          {item.nativeName}
                        </p>
                        {item.name !== item.nativeName && (
                          <p className={`caption ${t.textMuted} truncate`}>{item.name}</p>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check size={18} className={`${t.textAccent} shrink-0`} />}
                  </button>
                );
              })}
              {filteredLanguages.length === 0 && (
                <div className={`py-10 text-center text-sm ${t.textMuted}`}>
                  {lang?.languageNotFound || 'Bahasa tidak ditemukan.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsPage;
