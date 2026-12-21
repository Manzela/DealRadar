import { NextRequest, NextResponse } from 'next/server';
import { rateLimitDeals } from '@/lib/cache/redis';
import { isSupportedCountry, resolveActiveCountry } from '@/lib/geo/countries';
import { getFeaturedFeedPage, HOME_FEED_PAGE_SIZE } from '@/lib/offers/featured-deals';
import { clientIp } from '@/lib/utils/request-ip';

export const runtime = 'nodejs';

/**
 * GET /api/deals/feed?country=DE&offset=12&limit=12&city=...
 * Returns pre-projected DealCardData slices in the exact same ranked order as
 * the homepage SSR grid so "Load more deals" appends smoothly in place.
 */
export async function GET(req: NextRequest) {
  const { success } = await rateLimitDeals(clientIp(req));
  if (!success) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests. Please slow down.' },
      { status: 429 },
    );
  }

  const sp = req.nextUrl.searchParams;
  const rawCountry = (sp.get('country') ?? 'DE').trim().toUpperCase();
  if (!isSupportedCountry(rawCountry)) {
    return NextResponse.json({ error: 'unsupported_country' }, { status: 400 });
  }
  const country = resolveActiveCountry(rawCountry);
  const offset = Math.max(0, Math.min(2000, Number.parseInt(sp.get('offset') ?? '0', 10) || 0));
  const limit = Math.max(1, Math.min(24, Number.parseInt(sp.get('limit') ?? String(HOME_FEED_PAGE_SIZE), 10) || HOME_FEED_PAGE_SIZE));
  const city = sp.get('city')?.trim() || null;

  try {
    const page = await getFeaturedFeedPage({ country, city, offset, limit });
    return NextResponse.json(page, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' },
    });
  } catch (err) {
    console.error('[api/deals/feed]', err);
    return NextResponse.json({ error: 'internal' }, { status: 500 });
  }
}
