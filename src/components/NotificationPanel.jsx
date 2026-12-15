// src/components/NotificationPanel.jsx — port dari lyfit.app/src/components/NotificationPanel.jsx,
// data dari Logym (communityApi.js sudah mengarah ke collection logym_*).
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, Heart, MessageCircle, UserPlus, RefreshCw } from 'lucide-react';
import { getNotifications, markNotificationsRead } from '../utils/communityApi';
import useBackClose from '../hooks/useBackClose';

export default function NotificationPanel({
  user,
  isDark,
  t,
  onClose,
  onNotifClick,
  aiJobs = [],
  onApplyJob,
  onRetryJob,
  onDismissJob,
}) {
  useBackClose(true, onClose); // cuma di-mount selagi kebuka — mount = buka, unmount = tutup
  const accent = t?.textAccent || 'text-green-500';
  const accentBg = t?.bgAccentSoft || 'bg-green-500/10';
  const borderCls = t?.border || (isDark ? 'border-white/10' : 'border-black/10');
  const dividerCls = isDark ? 'divide-white/10' : 'divide-black/10';

  const TYPE_CONFIG = {
    like:    { icon: Heart,         color: 'text-rose-400',  bg: 'bg-rose-400/10', solidBg: 'bg-rose-500', label: 'menyukai postinganmu' },
    comment: { icon: MessageCircle, color: accent,           bg: accentBg,          solidBg: 'bg-green-500', label: 'mengomentari postinganmu' },
    follow:  { icon: UserPlus,      color: accent,           bg: accentBg,          solidBg: 'bg-green-500', label: 'mulai mengikutimu' },
    repost:  { icon: RefreshCw,     color: accent,           bg: accentBg,          solidBg: 'bg-green-500', label: 'membagikan ulang postinganmu' },
  };

  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(Boolean(user?.uid));

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    if (!user?.uid) {
      setNotifications([]);
      setIsLoading(false);
      return;
    }
    let active = true;
    const load = async () => {
      setIsLoading(true);
      const notifs = await getNotifications(user.uid, 30);
      if (!active) return;
      setNotifications(notifs);
      setIsLoading(false);
      markNotificationsRead(user.uid);
    };
    load();
    return () => { active = false; };
  }, [user?.uid]);

  const formatTime = (ts) => {
    if (!ts) return '';
    const date = ts.toDate ? ts.toDate() : new Date(ts);
    const secs = Math.floor((Date.now() - date) / 1000);
    if (secs < 60) return 'Baru saja';
    if (secs < 3600) return `${Math.floor(secs / 60)} mnt lalu`;
    if (secs < 86400) return `${Math.floor(secs / 3600)} jam lalu`;
    return `${Math.floor(secs / 86400)} hari lalu`;
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-300 no-swipe overscroll-none"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notifikasi"
        className={`w-full max-w-sm ${t?.bgCardSolid || (isDark ? 'bg-[#0f1d16]' : 'bg-white')} rounded-3xl flex flex-col max-h-[85vh] shadow-2xl animate-in zoom-in-95 border ${borderCls} overscroll-contain`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-4 py-3 flex items-center justify-between border-b ${borderCls}`}>
          <div className="flex items-center gap-2">
            <Bell size={18} className={accent} />
            <h3 className={`font-black text-base ${t?.textMain || (isDark ? 'text-white' : 'text-slate-900')}`}>Notifikasi</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className={`min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full ${isDark ? 'bg-white/5 text-white/70' : 'bg-black/5 text-black/60'}`}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          {aiJobs.length > 0 && (
            <div className={`border-b ${borderCls}`}>
              <div className={`px-4 py-2.5 border-b ${borderCls}`}>
                <p className={`text-sm font-bold uppercase tracking-wider ${t?.textMuted || 'text-slate-400'}`}>Pemindaian</p>
              </div>
              <div className={`divide-y ${dividerCls}`}>
                {aiJobs.map((job) => {
                  const thumb = job.photoUrls?.[0];
                  const isWorking = job.status === 'queued' || job.status === 'processing';
                  const isReady = job.status === 'ready';
                  const isRetry = job.status === 'needs_retry';
                  const readyCount = job.result?.type === 'label' ? 1 : (job.result?.foods?.length || 0);
                  return (
                    <div key={job.id} className="p-4 flex items-center gap-3">
                      {thumb ? (
                        <img src={thumb} alt="Foto pemindaian" className="w-12 h-12 rounded-xl object-cover shrink-0 bg-black/5 dark:bg-white/5" />
                      ) : null}
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-bold ${t?.textMain || (isDark ? 'text-white' : 'text-slate-900')} truncate`}>
                          {job.text ? job.text : 'Pemindaian foto makanan'}
                        </p>
                        <p className={`text-sm ${isRetry ? 'text-amber-500' : isReady ? 'text-emerald-500' : (t?.textMuted || 'text-slate-400')} mt-0.5`}>
                          {isWorking
                            ? 'Sedang diproses di server — aman jika aplikasi ditutup'
                            : isReady
                              ? `${readyCount} item siap ditinjau dan dicatat`
                              : (job.failMessage || 'Pemindaian tertunda, silakan pindai ulang.')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isReady && (
                          <button
                            type="button"
                            onClick={() => onApplyJob?.(job)}
                            className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500 text-white text-sm font-bold active:scale-95 transition-transform"
                          >
                            Catat
                          </button>
                        )}
                        {isRetry && (
                          <button
                            type="button"
                            onClick={() => onRetryJob?.(job.id)}
                            className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500/15 text-emerald-500 text-sm font-bold active:scale-95 transition-transform"
                          >
                            Pindai Ulang
                          </button>
                        )}
                        {!isWorking && (
                          <button
                            type="button"
                            onClick={() => onDismissJob?.(job.id)}
                            aria-label="Hapus dari inbox"
                            className="min-w-[42px] min-h-[42px] rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center active:scale-95 transition-transform"
                          >
                            <X size={18} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {aiJobs.length > 0 && notifications.length > 0 && (
            <div className={`px-4 py-2.5 border-b ${borderCls}`}>
              <p className={`text-sm font-bold uppercase tracking-wider ${t?.textMuted || 'text-slate-400'}`}>Aktivitas</p>
            </div>
          )}

          {isLoading ? (
            <div className={`py-10 text-center text-sm font-bold ${t?.textMuted || 'text-white/30'}`}>Memuat notifikasi...</div>
          ) : aiJobs.length === 0 && notifications.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12">
              <div className={`w-14 h-14 rounded-full flex items-center justify-center ${accentBg}`}>
                <Bell size={24} className={accent} style={{ opacity: 0.4 }} />
              </div>
              <p className={`text-sm font-bold ${t?.textMuted || 'text-slate-400'}`}>Belum ada notifikasi</p>
            </div>
          ) : (
            notifications.map((notif, i) => {
              const cfg = TYPE_CONFIG[notif.type] || TYPE_CONFIG.like;
              const Icon = cfg.icon;
              return (
                <div
                  key={notif.id || i}
                  onClick={() => { onNotifClick?.(notif); onClose(); }}
                  className={`flex items-center gap-3 px-4 py-3 border-b ${borderCls} hover:bg-black/5 ${!notif.read ? accentBg : ''} transition-colors cursor-pointer`}
                >
                  <div className="relative">
                    {notif.fromUserPhoto ? (
                      <img src={notif.fromUserPhoto} alt="" className="w-9 h-9 rounded-full object-cover ring-2 ring-green-500/20" />
                    ) : (
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center font-black text-sm ${cfg.bg} ${cfg.color}`}>
                        {(notif.fromUserName || '?').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center border-2 ${isDark ? 'border-black' : 'border-white'} ${cfg.solidBg}`}>
                      <Icon size={8} className="text-white" />
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-xs font-bold leading-snug ${t?.textMain || 'text-slate-200'}`}>
                      <span className="font-black">{notif.fromUserName || 'Seseorang'}</span>{' '}{cfg.label}
                    </p>
                    <p className={`caption font-medium mt-0.5 ${accent}`}>{formatTime(notif.createdAt)}</p>
                  </div>
                  {!notif.read && <div className="w-2 h-2 rounded-full bg-green-500 shrink-0" />}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
