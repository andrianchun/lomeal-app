import React, { useState, useEffect } from 'react';
import { Settings, User, WifiOff, Leaf, Bell } from 'lucide-react';
import { collection, query, where, onSnapshot, limit } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Top App Bar Lomeal — dibuat presisi mengikuti Header Logym asli
 * (lyfit.app/src/components/Header.jsx): tombol kanan bulat w-10 h-10,
 * urutan Bell → Settings → Avatar Profil. Klik avatar = buka Social Hub
 * (sama seperti Logym: tombol profil = pintu masuk Sosial+Profil).
 */
const Header = ({ t, theme, lang, isOffline, user, logymUser, aiJobsCount = 0, onOpenSocial, onOpenSettings, onOpenNotifications, soundEnabled, playSoundEffect }) => {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!logymUser) { setUnreadCount(0); return undefined; }
    const q = query(collection(db, 'logym_notifications'), where('toUserId', '==', logymUser.uid), where('read', '==', false), limit(100));
    return onSnapshot(q, (snap) => setUnreadCount(snap.docs.length));
  }, [logymUser]);

  const totalBadge = unreadCount + aiJobsCount;

  return (
    <header
      className={`sticky top-0 w-full z-40 ${t.navBg} border-b ${t.border} px-4 flex justify-between items-center transition-colors duration-300 relative`}
      style={{ height: 'calc(64px + env(safe-area-inset-top, 0px))', paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-green-400/40 to-transparent" />

      {/* KIRI: LOGO */}
      <div className="flex items-center gap-2">
        <img 
          src={theme === 'dark' ? '/banner-dark.webp?v=3' : '/banner-light.webp?v=3'} 
          alt="Lomeal" 
          className="h-10 w-auto object-contain drop-shadow-sm"
          onError={(e) => {
            e.target.style.display = 'none';
            e.target.nextElementSibling.style.display = 'flex';
          }}
        />
        <div className="hidden items-center gap-2" style={{ display: 'none' }}>
          <span className={`w-8 h-8 rounded-xl ${t.bgAccent} flex items-center justify-center shadow-glow`}>
            <Leaf size={18} strokeWidth={2.5} />
          </span>
          <span className={`font-heading font-extrabold text-lg tracking-tight ${t.textMain}`}>
            Lo<span className={t.textAccent}>meal</span>
          </span>
        </div>
      </div>

      {/* KANAN: OFFLINE → BELL → SETTINGS → AVATAR (PROFIL & SOSIAL) */}
      <div className="flex items-center gap-2">
        {isOffline && (
          <span className="flex items-center justify-center w-11 h-11 rounded-full bg-rose-500/15 text-rose-500" title="Sedang Offline">
            <WifiOff size={20} strokeWidth={2} />
          </span>
        )}

        {(user || logymUser) && (
          <button
            type="button"
            onClick={() => { playSoundEffect?.('click', soundEnabled); onOpenNotifications?.(); }}
            className={`relative flex items-center justify-center w-11 h-11 rounded-full transition-colors active:scale-95 ${t.btnBg} ${t.textMuted}`}
            aria-label={lang?.tr ? lang.tr('notifikasi', 'Notifikasi') : 'Notifikasi'}
          >
            <Bell size={22} strokeWidth={2} />
            {totalBadge > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[1.375rem] h-[1.375rem] px-1 bg-white text-green-700 text-xs font-bold tabular-nums leading-none rounded-full flex items-center justify-center ring-1 ring-black/5 z-10">
                {totalBadge > 99 ? '99+' : totalBadge}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => { playSoundEffect?.('click', soundEnabled); onOpenSettings(); }}
          className={`flex items-center justify-center w-11 h-11 rounded-full transition-colors active:scale-95 ${t.btnBg} ${t.textMuted}`}
          aria-label={lang?.settings || 'Pengaturan'}
        >
          <Settings size={22} strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={() => { playSoundEffect?.('click', soundEnabled); onOpenSocial(); }}
          className="relative rounded-full transition-transform active:scale-95 shadow-sm"
          aria-label="Profil & Social Hub"
        >
          {logymUser?.photoURL ? (
            <img
              src={logymUser.photoURL}
              alt="Profil"
              referrerPolicy="no-referrer"
              className={`w-11 h-11 rounded-full object-cover border-2 ${t.border}`}
            />
          ) : (
            <div className={`w-11 h-11 rounded-full flex items-center justify-center ${t.btnBg} border-2 ${t.border}`}>
              <User size={20} className={t.textMain} />
            </div>
          )}
        </button>
      </div>
    </header>
  );
};

export default Header;
