import { getTranslations, getLocale } from 'next-intl/server';
import { TrackViewItemList } from '@/components/analytics/TrackView';
import { HomeDealFeed } from '@/components/home/HomeDealFeed';
import { gaItem } from '@/lib/analytics/items';
import { isEmailDeliveryConfigured } from '@/lib/email/config';
import { countryName } from '@/lib/geo/countries';
import { getFeaturedFeedPage, HOME_FEED_PAGE_SIZE } from '@/lib/offers/featured-deals';
import type { CountryCode } from '@/lib/providers/types';

/** Hero: top deals in the user's country, mixed across stores (server-rendered)
 *  with inline pagination powered by the same unified ranking. */
export async function HeroDeals({ country, city }: { country: CountryCode; city: string | null }) {
  const [t, locale, page] = await Promise.all([
    getTranslations('home'),
    getLocale(),
    getFeaturedFeedPage({ country, city, offset: 0, limit: HOME_FEED_PAGE_SIZE }),
  ]);
  const alertsAvailable = isEmailDeliveryConfigured();

  return (
    <section aria-labelledby="hero-heading">
      <div className="mb-6 flex items-baseline justify-between">
        <h2 id="hero-heading" className="text-2xl font-semibold tracking-tight text-zinc-900">
          {t('topDeals', { country: countryName(country, locale) })}
        </h2>
      </div>
      {page.cards.length > 0 ? (
        <>
          <TrackViewItemList listName="home_hero" items={page.cards.map(gaItem)} />
          <HomeDealFeed
            initialCards={page.cards}
            total={page.total}
            initialHasMore={page.hasMore}
            country={country}
            city={city}
            alertsAvailable={alertsAvailable}
            listName="home_hero"
          />
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-zinc-200 p-10 text-center text-zinc-500">
          {t('noDeals')}
        </p>
      )}
    </section>
  );
}
