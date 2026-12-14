import React from 'react';

function FlagID({ className }) {
  return (
    <svg viewBox="0 0 3 2" aria-hidden="true" className={className}>
      <rect width="3" height="1" fill="#E11D48" />
      <rect y="1" width="3" height="1" fill="#FFFFFF" />
    </svg>
  );
}

function FlagUS({ className }) {
  return (
    <svg viewBox="0 0 24 16" aria-hidden="true" className={className}>
      <rect width="24" height="16" fill="#FFFFFF" />
      <rect y="0" width="24" height="1.23" fill="#B91C1C" />
      <rect y="2.46" width="24" height="1.23" fill="#B91C1C" />
      <rect y="4.92" width="24" height="1.23" fill="#B91C1C" />
      <rect y="7.38" width="24" height="1.23" fill="#B91C1C" />
      <rect y="9.84" width="24" height="1.23" fill="#B91C1C" />
      <rect y="12.30" width="24" height="1.23" fill="#B91C1C" />
      <rect y="14.76" width="24" height="1.24" fill="#B91C1C" />
      <rect width="10.5" height="8.6" fill="#1E3A8A" />
      <circle cx="2.5" cy="2.2" r="0.55" fill="#FFFFFF" />
      <circle cx="5.2" cy="2.2" r="0.55" fill="#FFFFFF" />
      <circle cx="7.9" cy="2.2" r="0.55" fill="#FFFFFF" />
      <circle cx="3.8" cy="4.3" r="0.55" fill="#FFFFFF" />
      <circle cx="6.5" cy="4.3" r="0.55" fill="#FFFFFF" />
      <circle cx="2.5" cy="6.4" r="0.55" fill="#FFFFFF" />
      <circle cx="5.2" cy="6.4" r="0.55" fill="#FFFFFF" />
      <circle cx="7.9" cy="6.4" r="0.55" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * Render crisp inline SVG flag based on BCP-47 locale region code so flags display cleanly offline.
 */
export default function LanguageFlag({ locale = 'id-ID', className = 'w-6 h-4' }) {
  const region = String(locale || 'id-ID').split('-').pop().toUpperCase();
  const baseClass = `inline-block overflow-hidden rounded-[4px] ring-1 ring-black/10 dark:ring-white/15 shrink-0 ${className}`;
  if (region === 'US' || region === 'GB') {
    return <FlagUS className={baseClass} />;
  }
  return <FlagID className={baseClass} />;
}
