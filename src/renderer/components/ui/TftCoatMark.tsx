import React from 'react';

export const TftCoatMark: React.FC<{ size?: number; className?: string }> = ({
  size = 32,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M18 2L31.856 10V26L18 34L4.144 26V10L18 2Z"
      fill="url(#tftcoat_hex_bg)"
      stroke="#f1be2f"
      strokeWidth="2"
    />
    <path
      d="M11 22L13.5 13L18 16.5L22.5 13L25 22H11Z"
      fill="#f1be2f"
    />
    <rect x="11.5" y="23.5" width="13" height="2.2" rx="1.1" fill="#ffe175" />
    <defs>
      <linearGradient id="tftcoat_hex_bg" x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
        <stop stopColor="#262c38" />
        <stop offset="1" stopColor="#0f141c" />
      </linearGradient>
    </defs>
  </svg>
);
