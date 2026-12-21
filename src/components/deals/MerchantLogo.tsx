'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { displayShopName } from '@/lib/utils/shop';

export interface MerchantLogoProps {
  name: string;
  logoUrl?: string | null;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_STYLES = {
  xs: {
    box: 'h-5 max-w-[64px] px-1 rounded',
    img: 'h-3.5 w-auto max-w-[56px]',
    fallback: 'h-5 min-w-5 px-1.5 rounded text-[10px]',
  },
  sm: {
    box: 'h-7 max-w-[96px] px-1.5 rounded-md',
    img: 'h-5 w-auto max-w-[84px]',
    fallback: 'h-7 min-w-7 px-2 rounded-md text-xs',
  },
  md: {
    box: 'h-10 w-24 px-2 rounded-lg',
    img: 'max-h-7 max-w-full w-auto',
    fallback: 'h-10 w-10 rounded-lg text-sm',
  },
} as const;

function monogram(name: string): string {
  const clean = displayShopName(name).replace(/[^a-zA-Z0-9ÄÖÜäöüß\s]/g, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return 'DR';
}

/**
 * Official merchant brand badge sourced from affiliate programme metadata.
 * Renders the authentic merchant wordmark inside a crisp bordered white frame
 * and degrades cleanly to a neutral typographic monogram if unavailable.
 */
export function MerchantLogo({ name, logoUrl, size = 'xs', className }: MerchantLogoProps) {
  const [failed, setFailed] = useState(false);
  const label = displayShopName(name);
  const spec = SIZE_STYLES[size];
  const validSrc = !failed && logoUrl && /^https:\/\//i.test(logoUrl) ? logoUrl : null;

  if (!validSrc) {
    return (
      <span
        aria-hidden
        className={cn(
          'inline-flex shrink-0 items-center justify-center border border-zinc-200 bg-zinc-100 font-semibold tracking-tight text-zinc-700',
          spec.fallback,
          className,
        )}
      >
        {monogram(label)}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden border border-zinc-200/80 bg-white',
        spec.box,
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary merchant brand logo hosts with graceful monogram fallback */}
      <img
        src={validSrc}
        alt={label}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn('object-contain', spec.img)}
      />
    </span>
  );
}
