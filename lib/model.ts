// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed
// into the ranked board.
//
// Implied value is peer-calibrated (MODEL_VERSION 'radar-2'). Protocols that already trade pin down
// what a dollar of TVL is worth on the market, two ways at once:
//
//   traded      = protocols with mcap_usd > 0 and tvl_usd > 0
//   xs, ys      = log10(tvl_usd), log10(mcap_usd) over traded; ys outliers beyond
//                 median(ys) +/- 3 x 1.4826 x MAD(ys) are dropped, then OLS fits
//                 ys = intercept + slope x xs  (r2, residual_sd come with it)
//   fitted      = 10^(intercept + slope x log10(max(tvl_usd, 1)))     (the regression line)
//   peer        = (category_multiple ?? global_multiple) x tvl_usd    (the peer multiple)
//   base        = sqrt(fitted x peer)                                 (geometric mean of both)
//   growthMult  = 1 + clamp(change_7d, -60, 120) / 100 x 0.5          (null change counts as 0)
//   maturity    = 0.6 + min(age_days, 1095) / 1095 x 0.4              (unknown age = 365 days)
//   implied     = max(1, round(base x growthMult x maturity))
//   sd_total    = sqrt(residual_sd^2 + 0.15^2)
//   low / high  = implied x exp(-/+ 1.2816 x sd_total), clamped so 1 <= low <= implied < high
//   multiple    = implied / tvl_usd
//   verdict     = "worth" when low >= tvl_usd, "marginal" when high >= tvl_usd, else "skip"
//
// global_multiple is the median mcap/tvl over all traded protocols; a category's multiple is the
// median over its traded protocols when it has at least five, else the global figure stands in.
// One function scores every pre-token protocol: no name is special-cased, no row is hand-picked.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/**
 * The model's constants, as the dashboard states them. `base_multiple` is the v1 constant kept for
 * shape compatibility: radar-2's peer leg replaces it with the traded protocols' own median
 * multiple, so the scoring below never reads it (the board row still records it, see BoardRow).
 */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the summary line quotes it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Whether the model judges a pre-token protocol's implied token worth farming (low/high band vs TVL). */
export type Verdict = 'worth' | 'marginal' | 'skip';

/** One category's traded-peer evidence: how many traded protocols, and their median mcap/TVL. */
export interface CategoryMultiple {
  category: string;
  n: number;
  median_multiple: number;
}

/**
 * What the traded protocols say, fitted once from the snapshot and shared by every row.
 * `traded_n` counts every traded protocol before the outlier drop; `kept_n` is the number of
 * points the regression actually fitted. Multiples are stored at full double precision so the
 * dashboard recomputes the very same dollars board.json carries.
 */
export interface PeerFit {
  traded_n: number;
  kept_n: number;
  slope: number;
  intercept: number;
  r2: number;
  residual_sd: number;
  global_multiple: number;
  category_multiples: CategoryMultiple[];
}

/** One row of board.json: the ranked board's row, with the model inputs that produced its value. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  /** The effective peer multiple used (the row's own `peer_multiple` too, at full precision). */
  peer_multiple: number | null;
  implied_low_usd: number;
  implied_high_usd: number;
  verdict: Verdict;
  /** Traded protocols in the same category (0 when the category is null or has no traded peers). */
  category_peers: number;
  model: {
    /** Legacy key: under radar-2 this records the effective peer multiple, not the v1 constant. */
    base_multiple: number;
    peer_multiple: number;
    fitted_usd: number;
    peer_usd: number;
    base_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  verdict: Verdict;
  implied_low_usd: number;
  implied_high_usd: number;
  peer_multiple: number;
  category_peers: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** How the board's verdicts and dollars add up, for the summary line and the dashboard cards. */
export interface BoardTotals {
  implied_usd: number;
  worth: number;
  marginal: number;
  skip: number;
}

/** Everything the dashboard needs: the board, the live set, the peer fit, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  /** Watchlist slugs actually present among the board rows (the coverage the gate checks). */
  watchlist_covered: number;
  board_size: number;
  early_size: number;
  live_size: number;
  peer: PeerFit;
  totals: BoardTotals;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Code-unit order: locale-free, so generated data never depends on the host's collation. */
function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The median: the middle value, or the average of the two middles for an even count. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * Fit the peer evidence from the traded protocols: OLS of log10(mcap) on log10(TVL) with MAD
 * outlier rejection on log10(mcap), the global median multiple, and each category's median
 * multiple (categories with at least five traded protocols only). Degenerate inputs degrade to
 * a flat line at the median instead of crashing; MAD = 0 disables the drop rather than keeping
 * only points exactly on the median.
 */
export function peerFit(protocols: SnapshotProtocol[]): PeerFit {
  const traded = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const globalMultiple = traded.length > 0 ? median(traded.map((p) => p.mcap_usd! / p.tvl_usd)) : 1;

  const byCategory = new Map<string, number[]>();
  for (const p of traded) {
    if (p.category === null) continue;
    const list = byCategory.get(p.category) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(p.category, list);
  }
  const categoryMultiples: CategoryMultiple[] = [...byCategory.entries()]
    .filter(([, multiples]) => multiples.length >= 5)
    .map(([category, multiples]) => ({ category, n: multiples.length, median_multiple: median(multiples) }))
    .sort((a, b) => byCodeUnit(a.category, b.category));

  const points = traded.map((p) => ({ x: Math.log10(p.tvl_usd), y: Math.log10(p.mcap_usd!) }));
  let kept = points;
  if (points.length > 0) {
    const ys = points.map((pt) => pt.y);
    const centre = median(ys);
    const mad = median(ys.map((y) => Math.abs(y - centre)));
    if (mad > 0) {
      const span = 3 * 1.4826 * mad;
      kept = points.filter((pt) => pt.y >= centre - span && pt.y <= centre + span);
    }
  }

  let slope = 0;
  let intercept = kept.length > 0 ? median(kept.map((pt) => pt.y)) : 0;
  let r2 = 0;
  let residualSd = 0.05;
  if (kept.length >= 2) {
    const n = kept.length;
    const meanX = kept.reduce((sum, pt) => sum + pt.x, 0) / n;
    const meanY = kept.reduce((sum, pt) => sum + pt.y, 0) / n;
    let sxx = 0;
    let sxy = 0;
    for (const pt of kept) {
      sxx += (pt.x - meanX) * (pt.x - meanX);
      sxy += (pt.x - meanX) * (pt.y - meanY);
    }
    slope = sxx === 0 ? 0 : sxy / sxx;
    intercept = meanY - slope * meanX;
    let ssRes = 0;
    let ssTot = 0;
    const residuals: number[] = [];
    for (const pt of kept) {
      const residual = pt.y - (intercept + slope * pt.x);
      residuals.push(residual);
      ssRes += residual * residual;
      ssTot += (pt.y - meanY) * (pt.y - meanY);
    }
    r2 = ssTot === 0 ? (ssRes === 0 ? 1 : 0) : 1 - ssRes / ssTot;
    const meanResidual = residuals.reduce((sum, r) => sum + r, 0) / n;
    const variance = residuals.reduce((sum, r) => sum + (r - meanResidual) * (r - meanResidual), 0) / n;
    residualSd = Math.max(0.05, Math.sqrt(variance));
  }

  const fit: PeerFit = { traded_n: traded.length, kept_n: kept.length, slope, intercept, r2, residual_sd: residualSd, global_multiple: globalMultiple, category_multiples: categoryMultiples };
  categoryPeerCounts.set(fit, new Map([...byCategory.entries()].map(([category, multiples]) => [category, multiples.length])));
  return fit;
}

/**
 * One pre-token protocol's implied value under `model` and the `peer` fit: fitted line and peer
 * multiple averaged geometrically, then growth and maturity, with the low/high band and verdict.
 * The dashboard's recompute check runs this same arithmetic in the page.
 */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  peer: PeerFit,
): {
  implied: number;
  multiple: number;
  low: number;
  high: number;
  verdict: Verdict;
  peerMultiple: number;
  categoryPeers: number;
  fitted: number;
  peerUsd: number;
  base: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;

  const categoryMultiple = protocol.category === null ? undefined : peer.category_multiples.find((c) => c.category === protocol.category)?.median_multiple;
  const peerMultiple = categoryMultiple ?? peer.global_multiple;
  const categoryPeers = protocol.category === null ? 0 : countCategoryPeers(peer, protocol.category);
  const fitted = 10 ** (peer.intercept + peer.slope * Math.log10(Math.max(protocol.tvl_usd, 1)));
  const peerUsd = peerMultiple * protocol.tvl_usd;
  const base = Math.sqrt(fitted * peerUsd);
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  const sdTotal = Math.sqrt(peer.residual_sd * peer.residual_sd + 0.15 * 0.15);
  const low = Math.max(1, Math.round(implied * Math.exp(-1.2816 * sdTotal)));
  const high = Math.max(low + 1, Math.round(implied * Math.exp(1.2816 * sdTotal)));
  const multiple = protocol.tvl_usd > 0 ? implied / protocol.tvl_usd : 0;
  const verdict: Verdict = low >= protocol.tvl_usd ? 'worth' : high >= protocol.tvl_usd ? 'marginal' : 'skip';
  return { implied, multiple, low, high, verdict, peerMultiple, categoryPeers, fitted, peerUsd, base, growthPct, growthMult, maturityMult, age };
}

/**
 * Traded-peer counts per category, registered by peerFit beside the fit object. The fit's
 * serialized category_multiples list stops at qualifying categories (five or more traded),
 * but a board row's category_peers is the traded count in its category whatever the size —
 * hence this side table, keyed by the fit itself and never serialized into data.js.
 */
const categoryPeerCounts = new WeakMap<PeerFit, Map<string, number>>();

/** The traded-peer count for a category under a fit (0 for a null category or none traded). */
function countCategoryPeers(peer: PeerFit, category: string): number {
  return categoryPeerCounts.get(peer)?.get(category) ?? 0;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peer = peerFit(snapshot.protocols);

  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || byCodeUnit(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const s = impliedValue(p, snapshot.as_of, model, peer);
    return { p, ...s };
  });
  scored.sort((a, b) => b.implied - a.implied || byCodeUnit(a.p.slug, b.p.slug));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    peer_multiple: s.peerMultiple,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    verdict: s.verdict,
    category_peers: s.categoryPeers,
    model: {
      base_multiple: s.peerMultiple,
      peer_multiple: s.peerMultiple,
      fitted_usd: Math.round(s.fitted * 100) / 100,
      peer_usd: Math.round(s.peerUsd * 100) / 100,
      base_usd: Math.round(s.base * 100) / 100,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, borrow a small amount against it, and keep both positions open.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small long and one small short.`;
  if (c.includes('dex') || c.includes('leveraged') || c.includes('liquidity')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and spend the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('synthetic')) return `Mint $${capital} of a synthetic asset from ${name} on ${chain} and keep the collateral locked.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one position in a market that resolves soon.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('curators')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('yield') || c.includes('aggregator')) return `Deposit $${capital} into ${name}'s main vault on ${chain} and let the rewards compound.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the shares.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s tokenized yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy for the full term.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain}, use its main feature once, and keep the position open.`;
}

/** The weekly qualifying action, matched to the category so the habit fits the protocol. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Borrow a little against your supply, hold it two days, and repay.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Open and close one small position so fees and volume register.';
  if (c.includes('dex') || c.includes('leveraged') || c.includes('liquidity')) return 'Swap a small amount through the pool and add a little more liquidity.';
  if (c.includes('bridge')) return 'Bridge a small amount back again and spend it in the destination app.';
  if (c.includes('staking') || c.includes('restak')) return 'Add a small amount to the stake and restake any rewards.';
  if (c.includes('prediction')) return 'Enter one more small market and comment or vote once.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('curators')) return 'Move a small amount between vaults or vote on a live proposal.';
  if (c.includes('yield') || c.includes('aggregator')) return 'Deposit a little more and harvest or restake the rewards.';
  if (c.includes('synthetic')) return 'Mint a small amount of a second synthetic asset.';
  if (c.includes('stable')) return 'Mint and redeem a small amount so both sides of the peg register.';
  return 'Make one deposit, borrow, swap or vote on the protocol\'s own page.';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 * The dashboard generates the identical strings in the page.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyFor(p);
  return [
    {
      text: `Open a fresh wallet that holds only the funds you plan to farm, fund it from your main wallet, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Once a week, ${weekly[0]!.toLowerCase()}${weekly.slice(1)}`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot window.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes there.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || byCodeUnit(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.tvl_usd > 0 ? row.implied_value_usd / row.tvl_usd : 0,
    verdict: row.verdict,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    peer_multiple: row.peer_multiple ?? 0,
    category_peers: row.category_peers,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const present = new Set(board.map((r) => r.slug));
  const totals: BoardTotals = { implied_usd: 0, worth: 0, marginal: 0, skip: 0 };
  for (const r of board) {
    totals.implied_usd += r.implied_value_usd;
    totals[r.verdict] += 1;
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: snapshot.watchlist.filter((s) => present.has(s)).length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    peer: peerFit(snapshot.protocols),
    totals,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd} over the $100 trillion gate cap`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
