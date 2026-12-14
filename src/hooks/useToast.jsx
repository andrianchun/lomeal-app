import React, { useState, useCallback, useRef, useEffect } from 'react';

const VARIANT_CLASSES = {
  info: 'bg-[#06281E]/95 text-emerald-50 border-emerald-400/40 shadow-xl shadow-black/30',
  accent: 'bg-gradient-to-r from-green-600 to-green-700 text-white border-green-300/40 shadow-xl shadow-black/30',
  success: 'bg-[#06281E]/95 text-emerald-50 border-emerald-400/40 shadow-xl shadow-black/30',
  warning: 'bg-[#22180A]/95 text-amber-50 border-amber-400/40 shadow-xl shadow-black/30',
  error: 'bg-[#2B0B14]/95 text-rose-50 border-rose-400/40 shadow-xl shadow-black/30',
};

/**
 * Standar tunggal (SSOT) pill toast dead-center ala Logym:
 * - Selalu presisi di tengah layar tanpa ikon/emoji, hilang otomatis dalam 2-3 detik.
 */
let idCounter = 0;

export default function useToast() {
  const [toast, setToast] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const showToast = useCallback((message, options = {}) => {
    if (!message) return;
    const isStringOpt = typeof options === 'string';
    const variant = isStringOpt ? options : (options?.variant || 'success');
    const duration = (!isStringOpt && options?.duration) ? options.duration : 2400;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    const id = ++idCounter;
    setToast({ id, message, variant });
    timerRef.current = setTimeout(() => {
      setToast(null);
      timerRef.current = null;
    }, duration);
  }, []);

  const style = toast ? (VARIANT_CLASSES[toast.variant] || VARIANT_CLASSES.success) : '';

  const toastPortal = toast ? (
    <div className="fixed inset-0 z-[9999] pointer-events-none flex items-center justify-center px-6">
      <div
        key={toast.id}
        className={`px-6 py-3 rounded-full border backdrop-blur-md text-sm font-bold text-center leading-snug max-w-[85vw] animate-in fade-in zoom-in-95 duration-200 ${style}`}
      >
        {toast.message}
      </div>
    </div>
  ) : null;

  return { toastPortal, showToast };
}
