import 'server-only';
import { countDeals, queryDeals } from '@/lib/db/deals.repo';
import { enrichDealCards } from '@/lib/db/deal-index.repo';
import { getJoinedProgrammeKpis, resolveMerchantBranding, type ProgrammeKpis } from '@/lib/db/programmes.repo';
import { toDealCardData, type DealCardData } from '@/lib/deals/card-data';
import { resolveCardVouchers } from '@/lib/offers/card-vouchers';
import { computeExpectedYieldScore, extractAdvertiserId, isJunkOffer } from '@/lib/utils/deal-yield';
import type { CountryCode, NormalizedDeal } from '@/lib/providers/types';

export const HOME_FEED_PAGE_SIZE = 12;

/**
 * Normalizes a product title to its visually distinct shelf stem so sibling
 * mount/flare/edition variants whose difference sits past a 2-line card clamp
 * (e.g. "SIRUI IronStar ... / Blue" vs "... / Neutral") do not appear side by
 * side on curated showcase pages.
 */
export function visualProductStem(productName: string): string {
  const cleaned = productName
    .toLowerCase()
    .replace(/\s+[|/]\s+.*$/, (m, offset) => (offset >= 28 ? '' : m))
    .replace(/\s+-\s+(?:blue|neutral|schwarz|weiß|weiss|rot|grün|gruen|grau|silber|gold|black|white|sony|fuji|nikon|canon|rf|ef|pl|mft|l-mount)\b.*$/i, '')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
  return cleaned.slice(0, 44);
}

/**
 * Curated storefront ranking shared by the homepage feed, `/api/deals/feed`,
 * and `/search` (default sort). Filters low-ticket/junk offers, removes visually
 * duplicate stems per merchant, scores by commercial value + real discounts,
 * and spaces merchants across each 12-card page window so every row stays diverse.
 */
export function rankFeaturedDeals(
  deals: NormalizedDeal[],
  {
    kpiMap,
    pageSize = HOME_FEED_PAGE_SIZE,
    maxPerMerchantPerPage = 2,
  }: {
    kpiMap?: Map<string, ProgrammeKpis>;
    pageSize?: number;
    maxPerMerchantPerPage?: number;
  } = {},
): NormalizedDeal[] {
  const scored = deals
    .filter((d) => !isJunkOffer(d))
    .map((deal) => {
      const advId = extractAdvertiserId(deal);
      const kpi = advId ? kpiMap?.get(advId) ?? null : null;
      const base = computeExpectedYieldScore(deal, kpi);
      // Favor genuine discounts slightly so curated feeds stay deal-led while keeping high-EV voucher items.
      const discountBonus = deal.discountPercent >= 10 && deal.discountPercent <= 80 ? 1.15 : 1.0;
      return { deal, score: base * discountBonus };
    });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.deal.discountPercent - a.deal.discountPercent ||
      a.deal.productId.localeCompare(b.deal.productId),
  );

  // Deduplicate visually identical product stems per merchant (keeps highest-scoring representative).
  const seenStem = new Set<string>();
  const unique: NormalizedDeal[] = [];
  for (const { deal } of scored) {
    const merchantKey = (deal.merchantId || deal.shopName || '').toLowerCase();
    const stem = visualProductStem(deal.productName);
    const stemKey = stem ? `${merchantKey}|${stem}` : deal.productId;
    if (seenStem.has(stemKey)) continue;
    seenStem.add(stemKey);
    unique.push(deal);
  }

  // Partition into balanced page windows so no single merchant crowds one screen.
  const remaining = [...unique];
  const ordered: NormalizedDeal[] = [];
  while (remaining.length > 0) {
    const pageCounts = new Map<string, number>();
    const deferred: NormalizedDeal[] = [];
    let taken = 0;
    for (const deal of remaining) {
      const merchantKey = (deal.merchantId || deal.shopName || 'unknown').toLowerCase();
      const used = pageCounts.get(merchantKey) ?? 0;
      if (taken < pageSize && used < maxPerMerchantPerPage) {
        pageCounts.set(merchantKey, used + 1);
        ordered.push(deal);
        taken++;
      } else {
        deferred.push(deal);
      }
    }
    if (taken === 0) {
      ordered.push(...deferred);
      break;
    }
    remaining.length = 0;
    remaining.push(...deferred);
  }
  return ordered;
}

export async function getFeaturedDealPool(
  country: CountryCode,
  city?: string | null,
  excludeHomepageHidden = true,
): Promise<{ deals: NormalizedDeal[]; kpis: Map<string, ProgrammeKpis> }> {
  const [highTicketPool, midDiscountPool, kpis] = await Promise.all([
    queryDeals({
      country,
      city: city ?? undefined,
      limit: 250,
      minPrice: 40,
      sort: 'price-desc',
      excludeHomepageHidden,
    }),
    queryDeals({
      country,
      city: city ?? undefined,
      limit: 250,
      minPrice: 15,
      sort: 'discount',
      excludeHomepageHidden,
    }),
    getJoinedProgrammeKpis(),
  ]);

  const deduped = new Map<string, NormalizedDeal>();
  for (const d of [...highTicketPool, ...midDiscountPool]) {
    if (!deduped.has(d.productId)) deduped.set(d.productId, d);
  }

  return {
    deals: rankFeaturedDeals([...deduped.values()], { kpiMap: kpis }),
    kpis,
  };
}

export async function projectDealCards(
  deals: NormalizedDeal[],
  kpis?: Map<string, ProgrammeKpis>,
): Promise<DealCardData[]> {
  if (deals.length === 0) return [];
  const [enriched, vouchers, programmeKpis] = await Promise.all([
    enrichDealCards(deals),
    resolveCardVouchers(deals),
    kpis ? Promise.resolve(kpis) : getJoinedProgrammeKpis(),
  ]);
  return enriched.map((deal) => {
    const logoUrl =
      deal.shopLogoUrl ||
      resolveMerchantBranding(programmeKpis, {
        advertiserId: deal.merchantId,
        productId: deal.productId,
        shopName: deal.shopName,
      }).logoUrl;
    return toDealCardData(
      logoUrl ? { ...deal, shopLogoUrl: logoUrl } : deal,
      vouchers.get(deal.productId) ?? null,
    );
  });
}

export interface FeaturedFeedPage {
  cards: DealCardData[];
  total: number;
  nextOffset: number;
  hasMore: boolean;
}

/**
 * Returns a deterministic slice of projected DealCards for the homepage and
 * inline "Load more" feed. Continues directly into broader discounted deals
 * once the top curated pool is exhausted, without repeating products.
 */
export async function getFeaturedFeedPage({
  country,
  city,
  offset = 0,
  limit = HOME_FEED_PAGE_SIZE,
}: {
  country: CountryCode;
  city?: string | null;
  offset?: number;
  limit?: number;
}): Promise<FeaturedFeedPage> {
  const safeOffset = Math.max(0, Math.floor(offset));
  const safeLimit = Math.min(48, Math.max(1, Math.floor(limit)));
  const [{ deals: featuredPool, kpis }, totalCatalog] = await Promise.all([
    getFeaturedDealPool(country, city, true),
    countDeals(country),
  ]);

  let slice: NormalizedDeal[] = [];
  if (safeOffset < featuredPool.length) {
    slice = featuredPool.slice(safeOffset, safeOffset + safeLimit);
  }

  // If the shopper scrolls beyond the curated pool, continue directly through
  // discounted deals (excluding anything already in the curated pool).
  if (slice.length < safeLimit) {
    const featuredIds = new Set(featuredPool.map((d) => d.productId));
    const tailOffset = Math.max(0, safeOffset - featuredPool.length);
    const needed = safeLimit - slice.length;
    const extra = await queryDeals({
      country,
      city: city ?? undefined,
      sort: 'discount',
      minPrice: 10,
      excludeHomepageHidden: true,
      limit: needed + 24,
      offset: tailOffset,
    });
    for (const d of extra) {
      if (slice.length >= safeLimit) break;
      if (!featuredIds.has(d.productId) && !isJunkOffer(d)) {
        slice.push(d);
      }
    }
  }

  const cards = await projectDealCards(slice, kpis);
  const total = Math.max(totalCatalog, featuredPool.length);
  const nextOffset = safeOffset + cards.length;
  const hasMore = cards.length === safeLimit && nextOffset < total;

  return { cards, total, nextOffset, hasMore };
}
