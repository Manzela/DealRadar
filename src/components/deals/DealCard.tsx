'use client';

import { SmartImage as Image } from '@/components/deals/SmartImage';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { ExternalLink, Ticket } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PriceHeatBar } from './PriceHeatBar';
import { PriceAlertButton } from './PriceAlertButton';
import { DealIndexBadge } from './DealIndexBadge';
import { SponsoredBadge } from './SponsoredBadge';
import { DealGoButton } from './DealGoButton';
import { MerchantLogo } from './MerchantLogo';
import { useVoucherExpired } from './voucher-client';
import { formatPrice, formatDiscount } from '@/lib/utils/format';
import { priceWindow, priceSeries } from '@/lib/utils/price-history';
import { displayShopName } from '@/lib/utils/shop';
import { gaItemAttr } from '@/lib/analytics/items';
import { slugify } from '@/lib/utils/slug';
import { DEAL_CARD_IMAGE, type DealCardData } from '@/lib/deals/card-data';

/**
 * One deal. Clicking the image or title navigates to the SSR deal page; action buttons act directly.
 * A verified voucher (resolved server-side by the same engine as the product page) is shown with its
 * effective price and a copy-and-go CTA, so a shopper never reaches checkout without the code.
 */
export function DealCard({
  deal,
  priority = false,
  listName,
  alertsAvailable,
}: {
  deal: DealCardData;
  priority?: boolean;
  listName?: string;
  alertsAvailable: boolean;
}) {
  const t = useTranslations('deal');
  const locale = useLocale();
  const [voucherExpired, setVoucherExpired] = useVoucherExpired(deal.voucher?.endsAt ?? null);
  const activeVoucher = deal.voucher && !voucherExpired ? deal.voucher : null;
  // Recorded series (batch-fetched in DealGrid) → the card plots the SAME real
  // cardiogram as the detail page; empty falls back to the compare-at range.
  const history = deal.priceHistory ?? [];
  const pw = priceWindow(deal, history);
  const series = priceSeries(deal, history);
  const dealSlug = deal.slug || `${slugify(deal.productName)}-${deal.productId.replace(/[^a-z0-9]/gi, '-')}`;
  const dealPageUrl = `/${locale}/deal/${dealSlug}`;
  const href = `/go/${encodeURIComponent(dealSlug)}?c=card`;
  const voucherHref = `/go/${encodeURIComponent(dealSlug)}?c=voucher`;
  const basisLabel =
    deal.discountPercent > 0
      ? deal.referencePriceBasis === 'uvp'
        ? t('basisUvp')
        : deal.referencePriceBasis === 'observed_history'
          ? t('basisObservedHistory')
          : deal.referencePriceBasis === 'merchant_previous'
            ? t('basisMerchantPrevious')
            : null
      : null;

  return (
    <Card className="group flex flex-col overflow-hidden">
      {/* The Deal-Index button must be a SIBLING of the image link, not a
          child: a tap on it opens the explainer instead of navigating (and
          button-inside-anchor is invalid HTML). */}
      <div className="relative">
        <Link
          href={dealPageUrl}
          aria-label={deal.productName}
          className="relative block aspect-[4/3] w-full bg-white text-left"
        >
          {deal.imageUrl ? (
            <Image
              src={deal.imageUrl}
              alt={deal.productName}
              width={DEAL_CARD_IMAGE.width}
              height={DEAL_CARD_IMAGE.height}
              priority={priority}
              className="h-full w-full object-contain p-3"
            />
          ) : (
            <span className="flex h-full items-center justify-center text-zinc-300">—</span>
          )}
          {deal.discountPercent > 0 ? (
            <Badge variant="deal" className="absolute left-2 top-2 text-sm">
              {formatDiscount(deal.discountPercent)}
            </Badge>
          ) : (
            // Not discounted right now (2026-08-02 policy: published, not hidden)
            // — an honest neutral chip, never a "-0%" pseudo-deal.
            <Badge variant="sponsored" className="absolute left-2 top-2 text-sm">
              {t('regularPrice')}
            </Badge>
          )}
        </Link>
        {deal.dealIndex != null && <DealIndexBadge score={deal.dealIndex} />}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="mb-1.5 flex min-w-0 items-center gap-2 text-xs text-zinc-600">
          <MerchantLogo name={deal.shopName} logoUrl={deal.shopLogoUrl} size="xs" />
          <span className="truncate font-medium">{displayShopName(deal.shopName)}</span>
        </div>

        <Link
          href={dealPageUrl}
          className="line-clamp-2 min-h-[2.5rem] cursor-pointer text-sm font-semibold leading-snug text-zinc-900 transition-colors hover:text-accent-hover"
        >
          {deal.productName}
        </Link>

        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-lg font-bold tabular-nums text-zinc-900">
            {formatPrice(deal.salePrice, deal.currency, locale)}
          </span>
          {deal.discountPercent > 0 && (
            <span className="inline-flex flex-wrap items-baseline gap-1 text-zinc-500">
              <s className="text-sm tabular-nums">
                {formatPrice(deal.originalPrice, deal.currency, locale)}
              </s>
              {basisLabel && <span className="text-[11px] leading-tight">({basisLabel})</span>}
            </span>
          )}
        </div>
        {/* Regular-price rows: the last RECORDED deal price as honest context
            ("wait for the next one?") — only when our own history saw one. */}
        {deal.discountPercent <= 0 && deal.lastDealPrice != null && deal.lastDealDay && (
          <p className="mt-1 text-xs text-zinc-500">
            {t('lastDeal', {
              price: formatPrice(deal.lastDealPrice, deal.currency, locale),
              date: new Date(`${deal.lastDealDay}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
            })}
          </p>
        )}

        {activeVoucher && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-orange-200/80 bg-accent-soft/80 px-2.5 py-1.5 text-xs text-zinc-800">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Ticket className="h-3.5 w-3.5 shrink-0 text-accent-hover" aria-hidden />
              <span className="truncate">
                {t('voucherEffectivePrice')}:{' '}
                <strong className="font-semibold tabular-nums text-zinc-900">
                  {formatPrice(activeVoucher.effectivePrice, deal.currency, locale)}
                </strong>
              </span>
            </span>
            <span className="shrink-0 rounded border border-dashed border-accent/50 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wide text-zinc-900">
              {activeVoucher.code}
            </span>
          </div>
        )}

        <div className="mt-auto flex flex-col gap-2 pt-3">
          {/* Same cardiogram as the detail page: recorded `series` renders the
              real curve; without ≥2 varying days PriceHeatBar self-selects range
              mode and the rangeCaptionLabel, so a synthetic line is never
              captioned as measured history [FR-4.4]. */}
          <PriceHeatBar
            window={pw}
            series={series}
            currency={deal.currency}
            locale={locale}
            captionLabel={t('priceHistory')}
            rangeCaptionLabel={t('priceRangeTitle')}
            todayLabel={t('today')}
          />

          <div className="flex items-center justify-between gap-2">
            <SponsoredBadge />
          </div>
          {deal.voucher ? (
            <DealGoButton
              href={voucherHref}
              regularHref={href}
              label={t('voucherCopyAndGo')}
              regularLabel={t('goToShop', { shop: displayShopName(deal.shopName) })}
              voucherCode={deal.voucher.code}
              voucherEndsAt={deal.voucher.endsAt}
              voucherExpiredOverride={voucherExpired}
              onVoucherExpired={() => setVoucherExpired(true)}
              copiedLabel={t('voucherCopied')}
              analyticsSource="card"
              analyticsList={listName ?? 'grid'}
              analyticsItem={gaItemAttr(deal)}
              showCodePill={false}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent-hover px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep"
            />
          ) : (
            <a
              href={href}
              target="_blank"
              rel="noopener nofollow sponsored"
              data-analytics-event="cta_go_to_deal"
              data-analytics-source="card"
              data-analytics-list={listName}
              data-analytics-item={gaItemAttr(deal)}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent-hover px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep"
            >
              <span className="truncate">{t('goToShop', { shop: displayShopName(deal.shopName) })}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
            </a>
          )}
          <p className="text-center text-[11px] leading-snug text-zinc-500">{t('priceNote')}</p>

          <PriceAlertButton
            productId={deal.productId}
            productName={deal.productName}
            price={deal.salePrice}
            currency={deal.currency}
            available={alertsAvailable}
          />
        </div>
      </div>
    </Card>
  );
}
