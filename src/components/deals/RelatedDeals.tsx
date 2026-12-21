import { DealCard } from './DealCard';
import { TrackViewItemList } from '@/components/analytics/TrackView';
import { gaItem } from '@/lib/analytics/items';
import { getJoinedProgrammeKpis, resolveMerchantBranding } from '@/lib/db/programmes.repo';
import { toDealCardData } from '@/lib/deals/card-data';
import { isEmailDeliveryConfigured } from '@/lib/email/config';
import { resolveCardVouchers } from '@/lib/offers/card-vouchers';
import type { NormalizedDeal } from '@/lib/providers/types';

/**
 * Crawlable related-deals grid for PDP internal linking (`T-SEO-7`) and
 * unavailable-deal conversion rescue. Uses 3 columns inside the max-w-4xl PDP
 * container (~277px/card) so buttons, price history, and disclosures never cramp.
 */
export async function RelatedDeals({
  deals,
  title,
  listName,
}: {
  deals: NormalizedDeal[];
  title: string;
  listName: string;
}) {
  const visible = deals.slice(0, 6);
  if (visible.length === 0) return null;
  const headingId = `${listName}-heading`;
  const [vouchers, kpis] = await Promise.all([resolveCardVouchers(visible), getJoinedProgrammeKpis()]);
  const alertsAvailable = isEmailDeliveryConfigured();

  return (
    <section
      aria-labelledby={headingId}
      data-block="related-deals"
      className="mt-10 border-t border-zinc-100 pt-8"
    >
      <h2 id={headingId} className="mb-4 text-lg font-semibold text-zinc-900">
        {title}
      </h2>
      <TrackViewItemList listName={listName} items={visible.map(gaItem)} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((deal) => {
          const logoUrl =
            deal.shopLogoUrl ||
            resolveMerchantBranding(kpis, {
              advertiserId: deal.merchantId,
              productId: deal.productId,
              shopName: deal.shopName,
            }).logoUrl;
          return (
            <DealCard
              key={deal.productId}
              deal={toDealCardData(logoUrl ? { ...deal, shopLogoUrl: logoUrl } : deal, vouchers.get(deal.productId) ?? null)}
              listName={listName}
              alertsAvailable={alertsAvailable}
            />
          );
        })}
      </div>
    </section>
  );
}
