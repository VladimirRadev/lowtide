#!/usr/bin/env node
// Data job: reads Solana long-tail pools and token details from the CoinGecko API, computes the
// risk flags and writes static JSON into site/data/ for the web app. Runs in GitHub Actions on a
// cron, so the API key stays a secret and never reaches the browser.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { parsePools, parseTokenInfo, parseOhlcv, parseTopHolders, keepWallets, buildTokens } from '../site/lib/parse.mjs'
import { tokenFlags, riskScore, liquidityTier, summarize, holderOverlap, isTokenizedStock, tickerTwins } from '../site/lib/flags.mjs'

const KEY = process.env.COINGECKO_API_KEY
if (!KEY) { console.error('COINGECKO_API_KEY is not set (see .env.example)'); process.exit(1) }
const API = process.env.COINGECKO_API_BASE ?? 'https://pro-api.coingecko.com/api/v3' // overridden only by the tests
const OUT = process.env.OUT_DIR ? pathToFileURL(process.env.OUT_DIR.replace(/\/?$/, '/')) : new URL('../site/data/', import.meta.url)
const PREV = process.env.PREV_BASE ? new URL('data/', process.env.PREV_BASE.replace(/\/?$/, '/')) : OUT

// Call budget per run (see README "Call budget"): 7 list calls + at most INFO_CAP + HOLDERS_CAP + OHLCV_CAP.
const INFO_TTL = 2 * 3600e3, HOLDERS_TTL = 3 * 3600e3, OHLCV_TTL = 3600e3
const INFO_CAP = 40, HOLDERS_CAP = 20, OHLCV_CAP = 30

const LONGTAIL = 'networks=solana&reserve_in_usd_min=5000&reserve_in_usd_max=3000000&fdv_usd_max=50000000&include=base_token,quote_token,dex'
const LISTS = [
  ['longtail', `/onchain/pools/megafilter?${LONGTAIL}&sort=h24_volume_usd_desc&h24_volume_usd_min=5000&page=1`],
  ['longtail', `/onchain/pools/megafilter?${LONGTAIL}&sort=h24_volume_usd_desc&h24_volume_usd_min=5000&page=2`],
  ['longtail', `/onchain/pools/megafilter?${LONGTAIL}&sort=h24_volume_usd_desc&h24_volume_usd_min=5000&page=3`],
  ['new', `/onchain/pools/megafilter?${LONGTAIL}&sort=pool_created_at_desc&h24_volume_usd_min=1000&page=1`],
  ['new', `/onchain/pools/megafilter?${LONGTAIL}&sort=pool_created_at_desc&h24_volume_usd_min=1000&page=2`],
  ['trending', '/onchain/networks/solana/trending_pools?include=base_token,quote_token,dex&duration=24h&page=1'],
]

let calls = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function cg(path) {
  for (let attempt = 1; ; attempt++) {
    calls++
    const r = await fetch(API + path, { headers: { 'x-cg-pro-api-key': KEY, accept: 'application/json' } })
    if (r.ok) return r.json()
    // error text names the path only; the key travels in a header and is never logged
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await sleep(3000 * attempt); continue }
    throw new Error(`HTTP ${r.status} on ${path.split('?')[0]}`)
  }
}

// The previous run's output. Missing (404, first deploy) gives null; any other failure stops the run, so a
// broken read never publishes a site that silently lost its token details and charts.
async function readPrev(name) {
  const u = new URL(name, PREV)
  if (u.protocol === 'file:') {
    try { return JSON.parse(await readFile(u, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  }
  const r = await fetch(u)
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`HTTP ${r.status} reading the previous ${name}`)
  return r.json()
}

// Runs fn over items with a small concurrency, well under the 500 calls/minute limit.
async function pool(items, n, fn) {
  const queue = [...items]
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = queue.shift()); ) await fn(x) }))
}

const now = Date.now()
const errors = []
const prev = await readPrev('radar.json')
const prevByMint = new Map((prev?.tokens ?? []).map((t) => [t.address, t]))

// Every list must arrive: a partial radar would drop tokens and skew the headline numbers, so a failed
// list fails the run and GitHub Pages keeps serving the last complete one.
const lists = await Promise.all(LISTS.map(([src, path]) => cg(path).then((r) => parsePools(r, src))))
const tokens = buildTokens(lists.flat())
if (!tokens.length) throw new Error('the CoinGecko lists returned no pools')

// Token details (trust score, holders, authorities): reuse the last copy for 2 hours, refresh the
// oldest first, and fetch at most INFO_CAP per run. Tokens from the long-tail and trending lists go first.
for (const t of tokens) {
  const p = prevByMint.get(t.address)
  for (const k of ['info', 'info_at', 'top_holders', 'holders_at']) t[k] = p?.[k] ?? null
  if (t.top_holders) t.top_holders = keepWallets(t.top_holders) // lists saved by an older run may hold program accounts
}
const rank = (t) => (t.sources.includes('new') && t.sources.length === 1 ? 1 : 0)
const due = (at, ttl, cap) => tokens
  .filter((t) => !t[at] || now - Date.parse(t[at]) > ttl)
  .sort((a, b) => rank(a) - rank(b) || (t0(a[at]) - t0(b[at])))
  .slice(0, cap)
const t0 = (iso) => (iso ? Date.parse(iso) : 0)
const infoQueue = due('info_at', INFO_TTL, INFO_CAP)
await pool(infoQueue, 4, async (t) => {
  try {
    t.info = parseTokenInfo(await cg(`/onchain/networks/solana/tokens/${t.address}/info`))
    t.info_at = new Date().toISOString()
  } catch (e) { errors.push(e.message) }
})

// Top holders (Analyst endpoint, max 40 per call), kept 3 hours: feeds the shared-whale analysis.
const holdersQueue = due('holders_at', HOLDERS_TTL, HOLDERS_CAP)
await pool(holdersQueue, 4, async (t) => {
  try {
    t.top_holders = parseTopHolders(await cg(`/onchain/networks/solana/tokens/${t.address}/top_holders?holders=40`), t.pools)
    t.holders_at = new Date().toISOString()
  } catch (e) { errors.push(e.message) }
})

// Hourly candles of the deepest pool for the token page. The previous chart is always carried forward;
// it is replaced only by a successful refresh (after 1 hour, or when the deepest pool changed), at most OHLCV_CAP per run.
await mkdir(new URL('c/', OUT), { recursive: true })
const chartPool = new Map()
await pool(tokens, 8, async (t) => {
  if (!prevByMint.get(t.address)?.ohlcv_at) return
  const c = await readPrev(`c/${t.address}.json`)
  if (!c) return
  t.ohlcv_at = c.ohlcv_at
  chartPool.set(t.address, c.pool)
  if (PREV.href !== OUT.href) await writeJson(`c/${t.address}.json`, c)
})
const stale = tokens
  .filter((t) => !t.ohlcv_at || chartPool.get(t.address) !== t.pool || now - Date.parse(t.ohlcv_at) >= OHLCV_TTL)
  .sort((a, b) => (b.vol24 ?? 0) - (a.vol24 ?? 0))
await pool(stale.slice(0, OHLCV_CAP), 4, async (t) => {
  try {
    const candles = parseOhlcv(await cg(`/onchain/networks/solana/pools/${t.pool}/ohlcv/hour?aggregate=1&limit=168&currency=usd`))
    t.ohlcv_at = new Date().toISOString()
    await writeJson(`c/${t.address}.json`, { pool: t.pool, ohlcv_at: t.ohlcv_at, candles })
  } catch (e) { errors.push(e.message) }
})

const clusters = holderOverlap(tokens)
const twins = tickerTwins(tokens)
const symbolOf = new Map(tokens.map((t) => [t.address, t.symbol]))
for (const t of tokens) {
  t.tokenized = isTokenizedStock(t, t.info)
  t.flags = tokenFlags(t, t.info, now)
  t.risk = riskScore(t.flags)
  t.tier = liquidityTier(t.liq_usd)
}
tokens.sort((a, b) => (b.vol24 ?? 0) - (a.vol24 ?? 0))

let usage = null
try {
  const k = await cg('/key')
  usage = { used: k.current_total_monthly_calls, limit: k.monthly_call_credit }
} catch (e) { errors.push(e.message) }

const summary = {
  ...summarize(tokens),
  clusters: clusters.slice(0, 12).map((w) => ({ address: w.address, n: w.tokens.length, symbols: w.tokens.map((a) => symbolOf.get(a)) })),
  copycats: twins.slice(0, 12).map((g) => ({ symbol: g[0].symbol, names: [...new Set(g.map((t) => t.name))], n: g.length, first_at: g[0].pool_created_at, last_at: g.at(-1).pool_created_at, liq: g.reduce((s, t) => s + (t.liq_usd ?? 0), 0), mints: g.map((t) => t.address) })),
  copycat_groups: twins.length,
}
const radar = { generated_at: new Date(now).toISOString(), calls_this_run: calls, usage, errors: [...new Set(errors)].slice(0, 10), summary, tokens }
const text = JSON.stringify(radar)
if (text.includes(KEY)) throw new Error('refusing to write output that contains the API key')
await writeFile(new URL('radar.json', OUT), text)
console.log(`radar: ${tokens.length} tokens, ${infoQueue.length} details and ${holdersQueue.length} holder lists refreshed, ${clusters.length} shared wallets, ${Math.min(stale.length, OHLCV_CAP)} charts refreshed, ${calls} API calls, ${errors.length} errors`)
if (errors.length) console.log('errors:', [...new Set(errors)].join('; '))

async function writeJson(name, obj) { await writeFile(new URL(name, OUT), JSON.stringify(obj)) }
