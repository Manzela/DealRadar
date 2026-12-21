import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MerchantLogo } from '@/components/deals/MerchantLogo';
import { getJoinedProgrammeKpis, resolveMerchantBranding } from '@/lib/db/programmes.repo';
import { loadFreshHubPromotions } from '@/lib/offers/voucher-hub-cache';
import { buildVoucherHubDirectory } from '@/lib/offers/voucher-hub-directory';
import { displayShopName } from '@/lib/utils/shop';
import { siteUrl } from '@/lib/utils/site-url';

export const dynamic = 'force-dynamic';

interface Props {
  params: { locale: string };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: params.locale, namespace: 'vouchersHub' });
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: `${siteUrl()}/de/gutscheine` },
  };
}

export default async function VouchersDirectoryPage({ params }: Props) {
  headers();
  setRequestLocale(params.locale);
  const nowMs = Date.now();
  const [t, promos, kpis] = await Promise.all([
    getTranslations({ locale: params.locale, namespace: 'vouchersHub' }),
    loadFreshHubPromotions(nowMs),
    getJoinedProgrammeKpis(),
  ]);
  const merchants = buildVoucherHubDirectory(promos, nowMs, (id) => t('merchantFallback', { id }));

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent-hover">{t('eyebrow')}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-zinc-900">{t('title')}</h1>
        <p className="mt-2 max-w-2xl text-sm text-zinc-600">{t('subtitle')}</p>
      </header>

      {merchants.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-8 text-center text-sm text-zinc-600">
          {t.rich('emptyState', {
            link: (chunks) => (
              <Link href={`/${params.locale}/setups`} className="font-semibold text-accent-hover underline">
                {chunks}
              </Link>
            ),
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {merchants.map((m) => {
            const branding = resolveMerchantBranding(kpis, {
              advertiserId: m.advertiserId,
              shopName: m.name,
            });
            return (
              <Link
                key={m.slug}
                href={`/${params.locale}/gutscheine/${m.slug}`}
                className="group flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-zinc-200 bg-white p-4 transition-all hover:border-accent/50 hover:shadow-card sm:p-5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <MerchantLogo name={m.name} logoUrl={branding.logoUrl} size="md" className="w-16 sm:w-24" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-bold text-zinc-900 transition-colors group-hover:text-accent-hover">
                          {displayShopName(m.name)}
                        </h2>
                        {branding.displayHost && (
                          <p className="truncate text-xs text-zinc-500">{branding.displayHost}</p>
                        )}
                      </div>
                      <span className="shrink-0 whitespace-nowrap rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-hover">
                        {t('activeCount', { count: m.activeCount })}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-zinc-600">{m.bestTitle}</p>
                  </div>
                </div>
                {m.revokedCount > 0 && (
                  <p className="mt-3 border-t border-zinc-100 pt-2.5 text-xs text-zinc-500">
                    {t('revokedCount', { count: m.revokedCount })}
                  </p>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
