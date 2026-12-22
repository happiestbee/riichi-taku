import React from 'react';

export const RiichiStickIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-3.5' }) => (
  <svg viewBox="0 0 120 24" className={className} aria-hidden="true">
    <rect x="2" y="4" width="116" height="16" rx="8" fill="#f7f2e5" stroke="#cfc3a8" strokeWidth="2" />
    <circle cx="60" cy="12" r="4.5" fill="#d6393e" />
  </svg>
);

export const HonbaStickIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-3.5' }) => (
  <svg viewBox="0 0 120 24" className={className} aria-hidden="true">
    <rect x="2" y="4" width="116" height="16" rx="8" fill="#f7f2e5" stroke="#cfc3a8" strokeWidth="2" />
    {[42, 54, 66, 78].map((cx) => (
      <React.Fragment key={cx}>
        <circle cx={cx} cy="9.2" r="1.8" fill="#1e293b" />
        <circle cx={cx} cy="14.8" r="1.8" fill="#1e293b" />
      </React.Fragment>
    ))}
  </svg>
);
