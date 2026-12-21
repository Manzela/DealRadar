/**
 * Affiliate programme KPI repository — reads commercial KPIs
 * (`commission_min_pct`, `commission_max_pct`, `approval_rate`, `epc_eur`) for
 * joined programmes from `affiliate_programmes`.
 *
 * Intentionally avoids `server-only` and `next/cache` so routes and Vitest
 * suites can import it directly without Next.js runtime/mock boilerplate. Uses a
 * lightweight process-local 1-hour TTL cache and degrades gracefully to an
 * empty Map when Supabase is unconfigured or unreachable.
 */
import { createClient } from '@supabase/supabase-js';

export interface ProgrammeKpis {
  programmeId: string;
  name?: string | null;
  logoUrl?: string | null;
  displayUrl?: string | null;
  commissionMinPct: number | null;
  commissionMaxPct: number | null;
  approvalRate: number | null;
  epcEur: number | null;
}

export interface MerchantBranding {
  logoUrl: string | null;
  displayHost: string | null;
}

const CACHE_TTL_MS = 60 * 60 * 1000;
const REST_PAGE = 900;

export interface ProgrammeKpisReadResult {
  kpis: Map<string, ProgrammeKpis>;
  ok: boolean;
}

let cachedKpis: Map<string, ProgrammeKpis> | null = null;
let cachedAtMs = 0;
let inflight: Promise<ProgrammeKpisReadResult> | null = null;

function readSupabaseEnv(): { url: string; key: string } | null {
  const rawUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!rawUrl || !key) return null;
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  return { url, key };
}

function toNullableNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function sanitizeHttpsUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function normalizeMerchantLookupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+online(\s?shop)?$/i, '')
    .replace(/\s*\((de|at|ch|eu|dach)\)\s*$/i, '')
    .replace(/\s+(de|at|ch|eu|dach)$/i, '')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

function fromProgrammeRow(r: Record<string, unknown>): ProgrammeKpis | null {
  if (r.programme_id === null || r.programme_id === undefined) return null;
  const programmeId = String(r.programme_id).trim();
  if (!programmeId) return null;
  return {
    programmeId,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : null,
    logoUrl: sanitizeHttpsUrl(r.logo_url),
    displayUrl: sanitizeHttpsUrl(r.display_url),
    commissionMinPct: toNullableNumber(r.commission_min_pct),
    commissionMaxPct: toNullableNumber(r.commission_max_pct),
    approvalRate: toNullableNumber(r.approval_rate),
    epcEur: toNullableNumber(r.epc_eur),
  };
}

/**
 * Resolves official merchant brand assets (logo + store domain) from the cached
 * joined-programmes map. Matches by advertiserId first, then by normalized shop
 * name for legacy feed rows whose product_id omits the advertiser segment.
 */
export function resolveMerchantBranding(
  kpis: ReadonlyMap<string, ProgrammeKpis>,
  input: { advertiserId?: string | null; productId?: string | null; shopName?: string | null },
): MerchantBranding {
  let hit: ProgrammeKpis | undefined;
  const advId =
    input.advertiserId?.trim() ||
    input.productId?.match(/^awin:[A-Z]{2}:adv(\d+):/i)?.[1] ||
    null;
  if (advId) hit = kpis.get(advId);
  if (!hit && input.shopName) {
    const rawLower = input.shopName.trim().toLowerCase();
    const norm = normalizeMerchantLookupKey(input.shopName);
    for (const p of kpis.values()) {
      if (!p.name) continue;
      if (p.name.toLowerCase() === rawLower || (norm && normalizeMerchantLookupKey(p.name) === norm)) {
        hit = p;
        break;
      }
    }
  }
  let displayHost: string | null = null;
  if (hit?.displayUrl) {
    try {
      displayHost = new URL(hit.displayUrl).hostname.replace(/^www\./i, '');
    } catch {
      displayHost = null;
    }
  }
  return { logoUrl: hit?.logoUrl ?? null, displayHost };
}

export function resetProgrammeKpisCache(): void {
  cachedKpis = null;
  cachedAtMs = 0;
  inflight = null;
}

async function fetchJoinedProgrammeKpis(url: string, key: string): Promise<ProgrammeKpisReadResult> {
  const map = new Map<string, ProgrammeKpis>();
  try {
    const client = createClient(url, key, { auth: { persistSession: false } });
    for (let offset = 0; ; offset += REST_PAGE) {
      const { data, error } = await client
        .from('affiliate_programmes')
        .select('programme_id, name, logo_url, display_url, commission_min_pct, commission_max_pct, approval_rate, epc_eur')
        .eq('relationship', 'joined')
        .order('programme_id', { ascending: true })
        .range(offset, offset + REST_PAGE - 1);

      if (error) {
        console.warn('[programmes.repo] KPI query warning:', error.message);
        return { kpis: cachedKpis ?? new Map(), ok: false };
      }

      const rows = (data ?? []) as Record<string, unknown>[];
      for (const row of rows) {
        const parsed = fromProgrammeRow(row);
        if (parsed) map.set(parsed.programmeId, parsed);
      }

      if (rows.length < REST_PAGE) break;
    }

    cachedKpis = map;
    cachedAtMs = Date.now();
    return { kpis: map, ok: true };
  } catch (err) {
    console.warn(
      '[programmes.repo] KPI query failed:',
      err instanceof Error ? err.message : String(err),
    );
    return { kpis: cachedKpis ?? new Map(), ok: false };
  }
}

export async function getJoinedProgrammeKpisResult(): Promise<ProgrammeKpisReadResult> {
  const env = readSupabaseEnv();
  if (!env) return { kpis: new Map(), ok: process.env.NODE_ENV !== 'production' };

  if (cachedKpis && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return { kpis: cachedKpis, ok: true };
  }

  if (!inflight) {
    inflight = fetchJoinedProgrammeKpis(env.url, env.key).finally(() => {
      inflight = null;
    });
  }

  return inflight;
}

export async function getJoinedProgrammeKpis(): Promise<Map<string, ProgrammeKpis>> {
  return (await getJoinedProgrammeKpisResult()).kpis;
}
