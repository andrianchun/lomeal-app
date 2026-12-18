// src/components/NotificationPanel.jsx — panel notifikasi & pemindaian latar belakang.
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getNotifications, markNotificationsRead } from '../utils/communityApi';
import useBackClose from '../hooks/useBackClose';

const ACTION_LABELS = {
  like: 'menyukai postinganmu',
  comment: 'mengomentari postinganmu',
  follow: 'mulai mengikutimu',
  repost: 'membagikan ulang postinganmu',
};

function formatScanRetryMessage(rawMessage) {
  const cleaned = String(rawMessage || '')
    .replace(/\s*Sudah disimpan ke Inbox[^.]*\.?/gi, '')
    .trim();
  return cleaned || 'Pemindaian tertunda. Coba pindai ulang.';
}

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
  useBackClose(true, onClose);
  const textMain = t?.textMain || (isDark ? 'text-slate-100' : 'text-slate-900');
  const textMuted = t?.textMuted || (isDark ? 'text-slate-400' : 'text-slate-500');
  const accentBg = t?.bgAccentSoft || 'bg-green-500/10';
  const cardBg = t?.bgCardSolid || (isDark ? 'bg-[#0f1d16]' : 'bg-white');
  const borderCls = t?.border || (isDark ? 'border-white/10' : 'border-black/10');
  const dividerCls = isDark ? 'divide-white/10' : 'divide-black/10';

  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(Boolean(user?.uid));
  const [brokenUrls, setBrokenUrls] = useState(() => new Set());

  const markBrokenUrl = (url) => {
    if (!url) return;
    setBrokenUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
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
        className={`w-full max-w-md ${cardBg} rounded-3xl flex flex-col max-h-[85vh] shadow-2xl animate-in zoom-in-95 border ${borderCls} overscroll-contain overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-5 py-4 flex items-center justify-between border-b ${borderCls} shrink-0`}>
          <h2 className={`h2 font-heading font-bold ${textMain}`}>Notifikasi</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className={`min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition-colors ${isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-black/5 hover:bg-black/10 text-slate-600'}`}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y hide-scrollbar">
          {aiJobs.length > 0 && (
            <section className={notifications.length > 0 ? `border-b ${borderCls}` : ''}>
              <h3 className={`h3 uppercase tracking-wider px-5 pt-4 pb-2 ${textMuted}`}>
                Pemindaian
              </h3>
              <div className={`divide-y ${dividerCls}`}>
                {aiJobs.map((job) => {
                  const rawThumb = job.photoUrls?.[0];
                  const thumb = rawThumb && !brokenUrls.has(rawThumb) ? rawThumb : null;
                  const isWorking = job.status === 'queued' || job.status === 'processing';
                  const isReady = job.status === 'ready';
                  const isRetry = job.status === 'needs_retry';
                  const readyCount = job.result?.type === 'label' ? 1 : (job.result?.foods?.length || 0);
                  const statusText = isWorking
                    ? 'Sedang diproses di server.'
                    : isReady
                      ? `${readyCount} item siap ditinjau dan dicatat`
                      : formatScanRetryMessage(job.failMessage);
                  const statusColor = isRetry
                    ? 'text-amber-600 dark:text-amber-400'
                    : isReady
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : textMuted;

                  return (
                    <div key={job.id} className="px-5 py-4 space-y-3">
                      <div className="flex items-start gap-3.5">
                        {thumb && (
                          <img
                            src={thumb}
                            alt="Foto makanan"
                            onError={() => markBrokenUrl(rawThumb)}
                            className={`w-14 h-14 rounded-2xl object-cover shrink-0 ${isDark ? 'bg-white/5' : 'bg-black/5'}`}
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className={`body-md font-bold leading-snug ${textMain}`}>
                            {job.text ? job.text : 'Foto makanan'}
                          </p>
                          <p className={`caption mt-1 leading-relaxed ${statusColor}`}>
                            {statusText}
                          </p>
                        </div>
                      </div>
                      {!isWorking && (
                        <div className="flex items-center gap-2">
                          {isReady && (
                            <button
                              type="button"
                              onClick={() => onApplyJob?.(job)}
                              className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-500 text-white body-md font-bold active:scale-[0.98] transition-transform"
                            >
                              Catat
                            </button>
                          )}
                          {isRetry && (
                            <button
                              type="button"
                              onClick={() => onRetryJob?.(job.id)}
                              className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-500 text-white body-md font-bold active:scale-[0.98] transition-transform"
                            >
                              Pindai Ulang
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDismissJob?.(job.id)}
                            className="min-h-[42px] px-4 rounded-xl bg-rose-500/10 text-rose-500 body-md font-semibold active:scale-[0.98] transition-transform"
                          >
                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {notifications.length > 0 && (
            <section>
              {aiJobs.length > 0 && (
                <h3 className={`h3 uppercase tracking-wider px-5 pt-4 pb-2 ${textMuted}`}>
                  Aktivitas
                </h3>
              )}
              <div className={`divide-y ${dividerCls}`}>
                {notifications.map((notif, i) => {
                  const actionLabel = ACTION_LABELS[notif.type] || ACTION_LABELS.like;
                  const rawPhoto = notif.fromUserPhoto;
                  const validPhoto = rawPhoto && !brokenUrls.has(rawPhoto) ? rawPhoto : null;
                  const initial = (notif.fromUserName || '?').trim().charAt(0).toUpperCase() || '?';

                  return (
                    <div
                      key={notif.id || i}
                      onClick={() => { onNotifClick?.(notif); onClose(); }}
                      className={`flex items-center gap-3.5 px-5 py-3.5 transition-colors cursor-pointer ${!notif.read ? accentBg : ''} ${isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-black/[0.03]'}`}
                    >
                      {validPhoto ? (
                        <img
                          src={validPhoto}
                          alt=""
                          onError={() => markBrokenUrl(rawPhoto)}
                          className={`w-10 h-10 rounded-full object-cover shrink-0 ${isDark ? 'bg-white/10' : 'bg-black/5'}`}
                        />
                      ) : (
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold body-md shrink-0 ${isDark ? 'bg-white/10 text-slate-200' : 'bg-black/5 text-slate-700'}`}>
                          {initial}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className={`body-md font-medium leading-snug ${textMain}`}>
                          <span className="font-bold">{notif.fromUserName || 'Seseorang'}</span>{' '}{actionLabel}
                        </p>
                        <p className={`caption mt-0.5 ${textMuted}`}>{formatTime(notif.createdAt)}</p>
                      </div>
                      {!notif.read && <span className="w-2.5 h-2.5 rounded-full bg-green-500 shrink-0" />}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {isLoading ? (
            <div className={`py-12 px-5 text-center body-md font-medium ${textMuted}`}>
              Memuat notifikasi…
            </div>
          ) : aiJobs.length === 0 && notifications.length === 0 ? (
            <div className="py-12 px-5 text-center">
              <p className={`body-md font-medium ${textMuted}`}>Belum ada notifikasi</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
