import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DealGrid } from '@/components/deals/DealGrid';
import { FilterBar } from '@/components/search/FilterBar';
import { Pagination } from '@/components/search/Pagination';
import { HealthDisclaimer } from '@/components/legal/HealthDisclaimer';
import { countDeals, queryDealsPaged, distinctBrands, distinctShops, type DealFilters } from '@/lib/db/deals.repo';
import { getJoinedProgrammeKpis } from '@/lib/db/programmes.repo';
import { getFeaturedDealPool } from '@/lib/offers/featured-deals';
import { rankDealsByYield } from '@/lib/utils/deal-yield';
import { formatCount } from '@/lib/utils/format';
import { randomSeed } from '@/lib/utils/rng';
import { parseLocationCookie, LOCATION_COOKIE } from '@/lib/geo/resolve';
import { resolveActiveCountry } from '@/lib/geo/countries';
import { CATEGORY_SLUGS, type CategorySlug, type NormalizedDeal } from '@/lib/providers/types';
import { CATEGORIES } from '@/lib/categories';
import { categoryTerm } from '@/lib/categories-i18n';

export const dynamic = 'force-dynamic';

// Faceted search + sort=random mint an unbounded space of unique, thin,
// duplicate-content URLs. Keep them out of the index (robots.ts allows /search).
export function generateMetadata() {
  return { robots: { index: false, follow: true } };
}

const PAGE_SIZE = 48;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SP>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations('search');

  const cookieStore = await cookies();
  const loc = parseLocationCookie(cookieStore.get(LOCATION_COOKIE)?.value);
  const country = resolveActiveCountry(loc?.country);

  const rawCategory = one(sp.category);
  const category = CATEGORY_SLUGS.includes(rawCategory as CategorySlug)
    ? (rawCategory as CategorySlug)
    : undefined;

  // Mega-menu DEPARTMENT click (?dept=Fix It Yourself): expand to the union of
  // its leaf terms from the trusted category tree, so "show all repair parts"
  // returns results (a single `q` can't OR-match many terms). Ignored if the
  // dept name isn't a real department of the current category.
  const deptName = one(sp.dept);
  const deptNode = deptName && category
    ? CATEGORIES.find((c) => c.slug === category)?.children.find((d) => d.name === deptName)
    : undefined;
  const anyTerms = deptNode ? [...(deptNode.children ?? []), deptNode.name] : undefined;

  const requestedPage = Math.max(1, Math.floor(toNum(one(sp.page)) ?? 1));
  const sort = (one(sp.sort) as DealFilters['sort']) ?? 'featured';
  // sort:'random': pin a seed so pagination continues ONE shuffle; a fresh
  // visit (no seed in the URL) rolls a new one — different deals every entry.
  const seed = sort === 'random' ? Math.floor(toNum(one(sp.seed)) ?? randomSeed()) : undefined;

  const filters: DealFilters = {
    country,
    city: loc?.city ?? undefined,
    q: one(sp.q) || undefined,
    category,
    brand: one(sp.brand) || undefined,
    shop: one(sp.shop) || undefined,
    minDiscountPercent: toNum(one(sp.minDiscount)),
    minPrice: toNum(one(sp.minPrice)),
    maxPrice: toNum(one(sp.maxPrice)),
    anyTerms,
    sort: sort === 'featured' ? 'discount' : sort,
    seed,
    limit: PAGE_SIZE,
    offset: (requestedPage - 1) * PAGE_SIZE,
  };

  const isUnfilteredFeatured =
    sort === 'featured' &&
    !filters.q &&
    !filters.category &&
    !filters.brand &&
    !filters.shop &&
    !filters.anyTerms &&
    filters.minDiscountPercent === undefined &&
    filters.minPrice === undefined &&
    filters.maxPrice === undefined;

  let deals: NormalizedDeal[];
  let total: number;
  let brands: string[];
  let shops: string[];

  if (isUnfilteredFeatured) {
    const [poolRes, totalCatalog, b, s] = await Promise.all([
      getFeaturedDealPool(country, loc?.city ?? null, false),
      countDeals(country),
      distinctBrands(country, category),
      distinctShops(country, category),
    ]);
    brands = b;
    shops = s;
    total = Math.max(totalCatalog, poolRes.deals.length);
    const offset = (requestedPage - 1) * PAGE_SIZE;
    if (offset < poolRes.deals.length) {
      deals = poolRes.deals.slice(offset, offset + PAGE_SIZE);
      if (deals.length < PAGE_SIZE) {
        const seen = new Set(poolRes.deals.map((d) => d.productId));
        const extra = await queryDealsPaged({ ...filters, offset: 0, limit: PAGE_SIZE });
        for (const d of extra.deals) {
          if (deals.length >= PAGE_SIZE) break;
          if (!seen.has(d.productId)) deals.push(d);
        }
      }
    } else {
      const paged = await queryDealsPaged({ ...filters, offset });
      deals = paged.deals;
      total = paged.total;
    }
  } else {
    const [paged, b, s, kpis] = await Promise.all([
      queryDealsPaged(filters),
      distinctBrands(country, category),
      distinctShops(country, category),
      sort === 'featured' ? getJoinedProgrammeKpis() : Promise.resolve(undefined),
    ]);
    brands = b;
    shops = s;
    total = paged.total;
    deals =
      sort === 'featured'
        ? rankDealsByYield(paged.deals, { kpiMap: kpis, diversify: false, tieBreakByDiscount: true })
        : paged.deals;
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages); // repo clamps the data the same way

  // Query params each pagination link must preserve (including store filter).
  const linkParams: Record<string, string> = {};
  for (const k of ['q', 'category', 'brand', 'shop', 'sort', 'minDiscount', 'minPrice', 'maxPrice', 'dept'] as const) {
    const v = one(sp[k]);
    if (v) linkParams[k] = v;
  }
  if (seed !== undefined) linkParams.seed = String(seed); // keep this shuffle across pages

  return (
    <div>
      {category === 'health' && <HealthDisclaimer />}
      <FilterBar brands={brands} shops={shops} defaultSort="featured" />
      <section aria-live="polite">
        <h1 className="mb-6 text-xl font-semibold tracking-tight">
          {filters.q
            ? t('resultsFor', { q: filters.q })
            : deptNode
              ? t('resultsFor', { q: categoryTerm(deptNode.name, locale) })
              : t('allResults')}
          <span className="ml-2 text-sm font-normal tabular-nums text-zinc-400">({formatCount(total, locale)})</span>
        </h1>
        {deals.length > 0 ? (
          <DealGrid deals={deals} listName="search_results" />
        ) : (
          <p className="rounded-lg border border-dashed border-zinc-200 p-10 text-center text-zinc-500">
            {t('noResults')}
          </p>
        )}
        <Pagination
          basePath="/search"
          params={linkParams}
          page={page}
          totalPages={totalPages}
          prevLabel={t('prevPage')}
          nextLabel={t('nextPage')}
        />
      </section>
    </div>
  );
}

function toNum(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
