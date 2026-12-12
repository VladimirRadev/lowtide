// Parsers for CoinGecko on-chain (GeckoTerminal) API responses.
// Shared by the data job (scripts/collect.mjs) and the tests; the browser only reads their output.
import { POOL_AUTHORITIES, onCurve } from './solana.mjs'

const num = (v) => (v == null || v === '' ? null : Number(v))
const yesNo = (v) => (v === 'yes' ? true : v === 'no' ? false : null)
const addr = (id) => (id ? id.replace(/^solana_/, '') : null)

// Majors that appear as the base token of big pools; they are not long-tail tokens.
export const MAJORS = new Set([
  'So11111111111111111111111111111111111111112', // wrapped SOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
])

// /onchain/networks/solana/{new_pools,trending_pools} and /onchain/pools/megafilter, with include=base_token,quote_token,dex
export function parsePools(resp, source) {
  const inc = new Map((resp?.included ?? []).map((x) => [x.id, x.attributes]))
  return (resp?.data ?? []).map((p) => {
    const a = p.attributes
    const r = p.relationships ?? {}
    const tok = (rel) => {
      const id = rel?.data?.id
      const t = inc.get(id)
      return { address: addr(id), symbol: t?.symbol ?? null, name: t?.name ?? null, image: t?.image_url ?? null, cg_id: t?.coingecko_coin_id ?? null, decimals: t?.decimals ?? null }
    }
    const tx = a.transactions?.h24 ?? {}
    return {
      pool: a.address,
      name: a.name,
      dex: r.dex?.data?.id ?? null,
      source,
      base: tok(r.base_token),
      quote: tok(r.quote_token),
      price_usd: num(a.base_token_price_usd),
      reserve_usd: num(a.reserve_in_usd),
      fdv_usd: num(a.fdv_usd),
      mcap_usd: num(a.market_cap_usd),
      vol1h: num(a.volume_usd?.h1),
      vol24: num(a.volume_usd?.h24),
      chg1h: num(a.price_change_percentage?.h1),
      chg24: num(a.price_change_percentage?.h24),
      buys24: tx.buys ?? 0,
      sells24: tx.sells ?? 0,
      buyers24: tx.buyers ?? 0,
      sellers24: tx.sellers ?? 0,
      created_at: a.pool_created_at ?? null,
    }
  })
}

// /onchain/networks/solana/tokens/{address}/info
export function parseTokenInfo(resp) {
  const a = resp?.data?.attributes
  if (!a) return null
  const d = a.holders?.distribution_percentage
  return {
    address: a.address,
    gt_score: a.gt_score ?? null,
    gt_details: a.gt_score_details ?? null,
    gt_verified: !!a.gt_verified,
    holders: a.holders?.count ?? null,
    // CoinGecko answers 0 everywhere when it has no real distribution (seen for tokenized stocks): that is n/a, not 0%
    dist: d && (num(d.top_10) || num(d['11_20']) || num(d['21_40'])) ? { top10: num(d.top_10), t11_20: num(d['11_20']), t21_40: num(d['21_40']), rest: num(d.rest) } : null,
    mint_authority: yesNo(a.mint_authority),
    freeze_authority: yesNo(a.freeze_authority),
    honeypot: yesNo(a.is_honeypot),
    dev_pct: num(a.developer_holding_percentage),
    cg_id: a.coingecko_coin_id ?? null,
    twitter: a.twitter_handle ?? null,
    telegram: a.telegram_handle ?? null,
    websites: a.websites ?? [],
    categories: a.categories ?? [],
    launchpad_done: a.launchpad_details?.completed ?? null,
  }
}

// /onchain/networks/solana/pools/{pool}/ohlcv/hour -> [[unix, open, high, low, close, volume]] oldest first
export function parseOhlcv(resp) {
  return (resp?.data?.attributes?.ohlcv_list ?? []).map((r) => r.map(Number)).sort((x, y) => x[0] - y[0])
}

// Groups pools by base token: one radar row per long-tail token, described by its deepest pool.
export function buildTokens(pools) {
  const byToken = new Map()
  for (const p of pools) {
    const mint = p.base.address
    if (!mint || MAJORS.has(mint)) continue
    let t = byToken.get(mint)
    if (!t) {
      t = { address: mint, symbol: p.base.symbol, name: p.base.name, image: p.base.image, cg_id: p.base.cg_id, decimals: p.base.decimals, sources: [], pools: [], _pools: new Map() }
      byToken.set(mint, t)
    }
    if (!t.sources.includes(p.source)) t.sources.push(p.source)
    t._pools.set(p.pool, p) // the same pool can come from two lists; keep one copy
  }
  return [...byToken.values()].map(({ _pools, ...t }) => {
    const ps = [..._pools.values()].sort((a, b) => (b.reserve_usd ?? 0) - (a.reserve_usd ?? 0))
    const top = ps[0]
    return {
      ...t,
      pools: ps.map((p) => p.pool),
      pool: top.pool,
      pool_name: top.name,
      dex: top.dex,
      price_usd: top.price_usd,
      liq_usd: ps.reduce((s, p) => s + (p.reserve_usd ?? 0), 0),
      fdv_usd: top.fdv_usd,
      mcap_usd: top.mcap_usd,
      vol24: ps.reduce((s, p) => s + (p.vol24 ?? 0), 0),
      vol1h: ps.reduce((s, p) => s + (p.vol1h ?? 0), 0),
      chg1h: top.chg1h,
      chg24: top.chg24,
      buys24: top.buys24,
      sells24: top.sells24,
      buyers24: top.buyers24,
      sellers24: top.sellers24,
      pool_created_at: ps.map((p) => p.created_at).filter(Boolean).sort()[0] ?? null,
    }
  })
}

// /onchain/networks/solana/tokens/{address}/top_holders?holders=40 -> the 20 largest holders that are ordinary
// wallets: pools, pool authorities and other program-owned (off-curve) accounts are dropped.
export function parseTopHolders(resp, poolAddresses = []) {
  const pools = new Set(poolAddresses)
  const list = (resp?.data?.attributes?.holders ?? [])
    .filter((h) => !pools.has(h.address) && !/^(LP|Pool Authority)$/i.test(h.label ?? ''))
    .map((h) => ({ address: h.address, pct: Math.round(Number(h.percentage) * 100) / 100 }))
  return keepWallets(list)
}

// Also applied to holder lists carried over from an earlier run.
export function keepWallets(list) {
  const kept = list.filter((h) => !POOL_AUTHORITIES.has(h.address) && onCurve(h.address)).slice(0, 20)
  return kept.some((h) => h.pct > 0) ? kept : [] // all zeros means CoinGecko has no shares for this token
}
