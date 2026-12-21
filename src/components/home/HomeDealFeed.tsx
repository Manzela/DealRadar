'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SlidersHorizontal } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { DealCard } from '@/components/deals/DealCard';
import type { DealCardData } from '@/lib/deals/card-data';
import { formatCount } from '@/lib/utils/format';
import type { CountryCode } from '@/lib/providers/types';

export interface HomeDealFeedProps {
  initialCards: DealCardData[];
  total: number;
  initialHasMore: boolean;
  country: CountryCode;
  city: string | null;
  alertsAvailable: boolean;
  listName?: string;
}

const PAGE_STEP = 12;

/**
 * Progressive homepage deal grid: first batch renders in SSR HTML (zero LCP
 * cost), and "Load more deals" appends the next ranked batch inline from the
 * same unified feed without redirecting shoppers to a differently sorted page.
 */
export function HomeDealFeed({
  initialCards,
  total,
  initialHasMore,
  country,
  city,
  alertsAvailable,
  listName = 'home_hero',
}: HomeDealFeedProps) {
  const t = useTranslations('home');
  const locale = useLocale();
  const [cards, setCards] = useState<DealCardData[]>(initialCards);
  const [nextOffset, setNextOffset] = useState(initialCards.length);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);

  const loadMore = async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        country,
        offset: String(nextOffset),
        limit: String(PAGE_STEP),
      });
      if (city) qs.set('city', city);
      const res = await fetch(`/api/deals/feed?${qs.toString()}`);
      if (!res.ok) {
        setHasMore(false);
        return;
      }
      const data = (await res.json()) as {
        cards?: DealCardData[];
        nextOffset?: number;
        hasMore?: boolean;
      };
      const incoming = data.cards ?? [];
      setCards((prev) => {
        const seen = new Set(prev.map((c) => c.productId));
        const fresh = incoming.filter((c) => !seen.has(c.productId));
        return fresh.length ? [...prev, ...fresh] : prev;
      });
      setNextOffset(typeof data.nextOffset === 'number' ? data.nextOffset : nextOffset + incoming.length);
      setHasMore(Boolean(data.hasMore) && incoming.length > 0);
    } catch {
      // Keep current grid intact on transient network failure; user can retry.
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cards.map((card, i) => (
          <DealCard
            key={card.productId}
            deal={card}
            priority={i < 4}
            listName={listName}
            alertsAvailable={alertsAvailable}
          />
        ))}
      </div>

      <div className="mt-8 flex flex-col items-center gap-3">
        {total > 0 && (
          <p className="text-xs font-medium tabular-nums text-zinc-500">
            {t('showingCount', {
              shown: formatCount(cards.length, locale),
              total: formatCount(total, locale),
            })}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loading}
              aria-busy={loading}
              className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent-hover px-7 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:cursor-wait disabled:opacity-60"
            >
              {loading ? t('loadingMore') : t('loadMore')}
            </button>
          )}
          <Link
            href="/search"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-5 text-sm font-medium text-zinc-700 transition-colors hover:border-accent/50 hover:text-accent-hover"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            <span>{t('browseWithFilters')}</span>
          </Link>
        </div>
      </div>
    </>
  );
}
