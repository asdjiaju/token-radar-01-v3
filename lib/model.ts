// The token radar's model (radar-3): one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol on the snapshot's watchlist (the floor, never
// a ceiling) plus the early radar: pre-token protocols the watchlist leaves out
// that could plausibly launch a token of their own. Wrapped, staked and bridged
// products of tokens that already trade are left out of the early set, because
// a wrapped product is not a protocol still waiting on a launch of its own;
// the one watchlist row that sits in such a category is still ranked, because
// the gate requires every watchlist slug on the board. Live-token protocols are
// kept apart and shown with the market's own values, never mixed into the ranking.
//
// Implied value is priced from the snapshot's own listed protocols, the way a
// market prices a new listing: by its listed peers. For each category the model
// takes the median market-cap-per-dollar-of-TVL of the listed protocols in that
// category (the median, because the mean is skewed by a few protocols whose
// market cap is many times their TVL). A token that does not exist yet is worth
// less than one that trades, so the model takes PRETOKEN_DISCOUNT of the peer
// multiple. A category with too few listed peers to price from uses the whole
// market's median instead, and the row says which one priced it.
//
//   multiple  = clamp(compMedian(category) x PRETOKEN_DISCOUNT, FLOOR, CAP)
//   base      = tvl_usd x multiple
//   growth    = clamp(change_7d, -60, 120) per cent
//   growthM   = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity  = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365 days)
//   breadth   = 1 + 0.05 x min(chains, 8)   (each chain widens the launch's reach)
//   implied   = max(1, round(base x growthM x maturity x breadth))
//
// No protocol name is ever special-cased: the same function scores every row,
// the multiples are computed from the snapshot at run time (nothing about any
// category is hardcoded), and the dashboard states the constants and the peer
// table so a reader can check any row.

/** One protocol as the sealed snapshot carries it: exactly ten fields. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  pretoken_discount: number;
  comp_min_count: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_cap_chains: number;
}

export const MODEL: ModelConstants = {
  pretoken_discount: 0.7,
  comp_min_count: 3,
  multiple_floor: 0.05,
  multiple_cap: 0.6,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_per_chain: 0.05,
  breadth_cap_chains: 8,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Categories that mark a wrapped, staked or bridged product of a traded token. */
export const WRAPPED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
  'Stablecoin Wrapper',
]);

/** One category's peer pricing: the median listed multiple, and the multiple the model uses. */
export interface CompRow {
  category: string;
  comp_count: number;
  median: number;
  multiple: number;
  source: 'category' | 'global';
}

/** The peer table the model priced from: every category on the board, plus the market median. */
export interface CompTable {
  global_median: number;
  global_comp_count: number;
  rows: CompRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a sorted list of numbers; null when the list is empty. */
export function medianOf(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the early radar may add: pre-token, and plausibly its own launch. */
export function isEarlyCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  return true;
}

/**
 * The peer table: for every category the board ranks, the median market-cap-per-
 * dollar-of-TVL of its listed protocols, and the multiple the model uses for it.
 * A category with fewer listed peers than `comp_min_count` is priced off the
 * whole market's median instead, and the row says so. Nothing about any
 * category is hardcoded: the table is computed from this snapshot at run time.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): CompTable {
  const listed = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const byCategory = new Map<string, number[]>();
  for (const p of listed) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(key, list);
  }
  const allRatios = listed.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const globalMedian = round4(medianOf(allRatios) ?? 0);
  const clampMultiple = (m: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, m));
  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Other');
  const rows: CompRow[] = [...categories].sort().map((category) => {
    const ratios = (byCategory.get(category) ?? []).sort((a, b) => a - b);
    // The multiple is priced off the rounded median, so the dashboard's
    // recompute from the row's median gives the same multiple the board used.
    if (ratios.length >= model.comp_min_count) {
      const median = round4(medianOf(ratios)!);
      return { category, comp_count: ratios.length, median, multiple: round4(clampMultiple(median * model.pretoken_discount)), source: 'category' as const };
    }
    return { category, comp_count: ratios.length, median: globalMedian, multiple: round4(clampMultiple(globalMedian * model.pretoken_discount)), source: 'global' as const };
  });
  return { global_median: globalMedian, global_comp_count: listed.length, rows };
}

/** The multiple one protocol is priced at, from the peer table. */
export function multipleFor(category: string | null, table: CompTable): CompRow {
  const key = category ?? 'Other';
  const row = table.rows.find((r) => r.category === key);
  if (row) return row;
  return { category: key, comp_count: 0, median: table.global_median, multiple: table.rows.find((r) => r.category === 'Other')?.multiple ?? 0.05, source: 'global' };
}

/** The multipliers and the implied value one protocol gets under `model` and `table`. */
export function scoreProtocol(
  protocol: SnapshotProtocol,
  asOf: string,
  table: CompTable,
  model: ModelConstants,
): { implied: number; multiple: number; compCount: number; multipleSource: 'category' | 'global'; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const comp = multipleFor(protocol.category, table);
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_per_chain * Math.min(protocol.chains.length, model.breadth_cap_chains);
  const base = protocol.tvl_usd * comp.multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, multiple: comp.multiple, compCount: comp.comp_count, multipleSource: comp.source, growthPct, growthMult, maturityMult, breadthMult, age };
}
