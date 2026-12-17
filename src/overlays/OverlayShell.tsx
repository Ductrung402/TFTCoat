import React from 'react';
import type { OverlayStyle } from '@shared/ipc/contract';

export function OverlayShell({
  style,
  children,
  className = '',
  transparentContainer = false,
  inlineStyle,
}: {
  style: OverlayStyle;
  children: React.ReactNode;
  className?: string;
  transparentContainer?: boolean;
  inlineStyle?: React.CSSProperties;
}) {
  const isThin = style.bgAlpha < 0.85;
  const cssVars = {
    '--overlay-bg-alpha': String(style.bgAlpha),
    '--overlay-opacity': String(style.opacity),
    '--overlay-scale': String(style.size),
    opacity: style.opacity,
    transform: `scale(${style.size})`,
    transformOrigin: 'top left',
    backgroundColor: transparentContainer
      ? 'transparent'
      : `rgba(9, 13, 19, ${style.bgAlpha})`,
    ...inlineStyle,
  } as React.CSSProperties;

  return (
    <div
      className={`w-full h-full text-[#e6edf5] ${
        transparentContainer
          ? ''
          : 'rounded-[12px] border border-[#2a3442] shadow-[0_8px_28px_rgba(0,0,0,0.45)]'
      } ${isThin ? 'overlay-thin' : ''} ${className}`}
      style={cssVars}
    >
      {children}
    </div>
  );
}
