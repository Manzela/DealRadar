import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { NormalizedDeal } from '@/lib/providers/types';

vi.mock('server-only', () => ({}));

import { resolveMerchantBranding, type ProgrammeKpis } from '@/lib/db/programmes.repo';
import { rankFeaturedDeals, visualProductStem } from '@/lib/offers/featured-deals';
import { formatCount } from '@/lib/utils/format';

const req = createRequire(import.meta.url);
const { cleanDisplayText } = req('../../../scripts/lib/text-sanitize.cjs');
const ROOT = path.resolve(__dirname, '../../..');

function makeDeal(over: Partial<NormalizedDeal>): NormalizedDeal {
  return {
    productId: 'awin:DE:adv1:1',
    productName: 'SharkNinja PowerDetect Saugroboter',
    shopName: 'SharkNinja DE',
    shopUrl: 'https://www.awin1.com/cread.php?awinmid=19810',
    shopLogoUrl: null,
    originalPrice: 699,
    salePrice: 499,
    discountPercent: 29,
    currency: 'EUR',
    category: 'electronics',
    brand: 'Shark',
    imageUrl: 'https://img.example/a.jpg',
    country: 'DE',
    city: null,
    isSponsored: true,
    source: 'awin',
    lastUpdated: '2026-12-21T00:00:00Z',
    merchantId: '19810',
    ...over,
  };
}

describe('display text emoji sanitization', () => {
  it('strips merchant feed emojis while preserving German characters, units, and trademarks', () => {
    expect(cleanDisplayText('🔥AutoFull M6 Ultra+ 2.0 Shiatsu Massage Gaming Chair - Black/Gold')).toBe(
      'AutoFull M6 Ultra+ 2.0 Shiatsu Massage Gaming Chair - Black/Gold',
    );
    expect(cleanDisplayText('🎁12% Rabatt🎁 bei SharkNinja über die Feiertage!')).toBe(
      '12% Rabatt bei SharkNinja über die Feiertage!',
    );
    expect(cleanDisplayText('10,24 kWh Solaranlage | Pro 4 × 200Ah · 19% MwSt. ®')).toBe(
      '10,24 kWh Solaranlage | Pro 4 × 200Ah · 19% MwSt. ®',
    );
  });

  it('keeps emoji pictographs out of all 13 locale message files and UI components', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/u;
    const msgDir = path.join(ROOT, 'src/messages');
    for (const file of fs.readdirSync(msgDir)) {
      if (!file.endsWith('.json')) continue;
      const content = fs.readFileSync(path.join(msgDir, file), 'utf8');
      expect(emojiRe.test(content), `emoji found in ${file}`).toBe(false);
    }
    for (const rel of [
      'src/components/deals/DealAttributes.tsx',
      'src/components/tools/ChairFitCalculator.tsx',
      'src/components/deals/DealCard.tsx',
      'src/components/deals/VoucherBox.tsx',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(emojiRe.test(content), `emoji/symbol glyph found in ${rel}`).toBe(false);
    }
  });
});

describe('official merchant branding resolution', () => {
  it('resolves HTTPS logo URLs and store domains by advertiserId, productId, or shop name', () => {
    const kpis = new Map<string, ProgrammeKpis>([
      [
        '19810',
        {
          programmeId: '19810',
          name: 'SharkNinja DE',
          logoUrl: 'https://ui.awin.com/images/upload/merchant/profile/19810.png',
          displayUrl: 'https://www.sharkninja.de/',
          commissionMinPct: 5,
          commissionMaxPct: 8,
          approvalRate: 90,
          epcEur: 0.5,
        },
      ],
      [
        '11684',
        {
          programmeId: '11684',
          name: 'Aosom DE/AT',
          logoUrl: 'https://ui.awin.com/images/upload/merchant/profile/11684.png',
          displayUrl: 'https://www.aosom.de',
          commissionMinPct: 8,
          commissionMaxPct: 8,
          approvalRate: 85,
          epcEur: 0.4,
        },
      ],
    ]);

    expect(resolveMerchantBranding(kpis, { advertiserId: '19810' })).toEqual({
      logoUrl: 'https://ui.awin.com/images/upload/merchant/profile/19810.png',
      displayHost: 'sharkninja.de',
    });
    expect(resolveMerchantBranding(kpis, { productId: 'awin:DE:adv19810:item-9' })).toEqual({
      logoUrl: 'https://ui.awin.com/images/upload/merchant/profile/19810.png',
      displayHost: 'sharkninja.de',
    });
    expect(resolveMerchantBranding(kpis, { shopName: 'Aosom DE/AT' })).toEqual({
      logoUrl: 'https://ui.awin.com/images/upload/merchant/profile/11684.png',
      displayHost: 'aosom.de',
    });
  });
});

describe('curated featured feed ranking and visual deduplication', () => {
  it('collapses visually identical mount/flare siblings while keeping distinct products', () => {
    const blue = makeDeal({
      productId: 'awin:DE:adv128645:blue',
      merchantId: '128645',
      shopName: 'SIRUI Optical GmbH',
      productName:
        'SIRUI IronStar 75/100/135 mm T1,9 1,5-fach Vollformat-Anamorphot-Cineobjektiv - 6 Lens Set / User-interchangeable EF/PL Mount / Blue',
      salePrice: 6352,
      originalPrice: 7058,
      discountPercent: 10,
    });
    const neutral = makeDeal({
      ...blue,
      productId: 'awin:DE:adv128645:neutral',
      productName:
        'SIRUI IronStar 75/100/135 mm T1,9 1,5-fach Vollformat-Anamorphot-Cineobjektiv - 6 Lens Set / User-interchangeable EF/PL Mount / Neutral',
    });
    const other = makeDeal({
      productId: 'awin:DE:adv128645:tripod',
      merchantId: '128645',
      shopName: 'SIRUI Optical GmbH',
      productName: 'SIRUI Carbon Reisestativ Traveler X-I',
      salePrice: 149,
      originalPrice: 199,
      discountPercent: 25,
    });

    expect(visualProductStem(blue.productName)).toBe(visualProductStem(neutral.productName));
    const ranked = rankFeaturedDeals([blue, neutral, other]);
    expect(ranked.map((d) => d.productId)).toEqual(['awin:DE:adv128645:blue', 'awin:DE:adv128645:tripod']);
  });

  it('caps repeated merchants inside each 12-card window and filters junk offers', () => {
    const deals = [
      makeDeal({ productId: 'a1', merchantId: '1', shopName: 'Shop A', productName: 'Alpha One', salePrice: 500 }),
      makeDeal({ productId: 'a2', merchantId: '1', shopName: 'Shop A', productName: 'Beta Two', salePrice: 480 }),
      makeDeal({ productId: 'a3', merchantId: '1', shopName: 'Shop A', productName: 'Gamma Three', salePrice: 460 }),
      makeDeal({ productId: 'b1', merchantId: '2', shopName: 'Shop B', productName: 'Delta Four', salePrice: 440 }),
      makeDeal({ productId: 'junk', merchantId: '3', shopName: 'Shop C', productName: 'Geschenkgutschein 50 €', salePrice: 50 }),
    ];
    const ranked = rankFeaturedDeals(deals, { pageSize: 3, maxPerMerchantPerPage: 2 });
    expect(ranked.map((d) => d.productId)).toEqual(['a1', 'a2', 'b1', 'a3']);
  });
});

describe('count formatting and layout regression guards', () => {
  it('formats catalog totals per locale and guards browse-card and PDP layout contracts', () => {
    expect(formatCount(19391, 'en')).toBe('19,391');
    expect(formatCount(19391, 'de')).toBe('19.391');

    const card = fs.readFileSync(path.join(ROOT, 'src/components/deals/DealCard.tsx'), 'utf8');
    expect(card).toContain('MerchantLogo');
    expect(card).toContain('showCodePill={false}');
    expect(card).toContain('h-10 w-full');
    expect(card).not.toContain('whitespace-nowrap');

    const related = fs.readFileSync(path.join(ROOT, 'src/components/deals/RelatedDeals.tsx'), 'utf8');
    expect(related).toContain('lg:grid-cols-3');
    expect(related).not.toContain('lg:grid-cols-4');

    const heroBanner = fs.readFileSync(path.join(ROOT, 'src/components/home/HeroBanner.tsx'), 'utf8');
    expect(heroBanner).toContain('overflow-hidden rounded-2xl');

    const pdp = fs.readFileSync(path.join(ROOT, 'src/app/[locale]/deal/[slug]/page.tsx'), 'utf8');
    expect(pdp).toContain('flex min-w-0 flex-col');
    expect(pdp).toContain('break-words');

    const header = fs.readFileSync(path.join(ROOT, 'src/components/layout/Header.tsx'), 'utf8');
    expect(header).not.toContain('bg-white/95');

    const search = fs.readFileSync(path.join(ROOT, 'src/app/[locale]/search/page.tsx'), 'utf8');
    const category = fs.readFileSync(path.join(ROOT, 'src/app/[locale]/category/[slug]/page.tsx'), 'utf8');
    const gutscheine = fs.readFileSync(path.join(ROOT, 'src/app/[locale]/gutscheine/page.tsx'), 'utf8');
    expect(search).toContain('formatCount(total, locale)');
    expect(category).toContain('formatCount(total, locale)');
    expect(gutscheine).toContain('grid grid-cols-1 gap-4 sm:grid-cols-2');
    expect(gutscheine).toContain('min-w-0 flex-col justify-between overflow-hidden');
  });
});
