// Runs the real data job against a local fake of the CoinGecko API and of the previously published site,
// both served from saved fixtures, and checks how it behaves when something fails.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync, existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'

const fx = (n) => readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8')
const CLAUDIA = '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM'
const CLAUDIA_POOL = 'Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr'
const OLD_CHART = { pool: CLAUDIA_POOL, ohlcv_at: '2026-12-02T07:00:00.000Z', candles: [[1796000000, 1, 1, 1, 1, 1]] }
const PREV_RADAR = { tokens: [{ address: CLAUDIA, pool: CLAUDIA_POOL, ohlcv_at: OLD_CHART.ohlcv_at }] }

const NO_ROUTE_MINT = JSON.parse(fx('megafilter')).data[0].relationships.base_token.data.id.replace('solana_', '')

// opts: failList (a list call answers 404), prevStatus (status of the previous radar.json), ohlcvFails,
// prevSurvival (the previous survival.json), jupLimited (Jupiter answers 429 to everything)
async function run(opts = {}) {
  const hits = { quote: 0, multi: 0, sample: 0, empty: 0, prevFlaky: 0 }
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body ?? '{}') }
    const p = u.pathname
    if (p === '/prev/data/radar.json') {
      if (opts.prevEmpty) return send(200, '')
      if (opts.prevFlaky && !hits.prevFlaky) { hits.prevFlaky = 1; return send(503) }
      return opts.prevStatus ? send(opts.prevStatus) : send(200, JSON.stringify(PREV_RADAR))
    }
    if (p === `/prev/data/c/${CLAUDIA}.json`) return send(200, JSON.stringify(OLD_CHART))
    if (p === '/prev/data/survival.json') return opts.prevSurvival ? send(200, JSON.stringify(opts.prevSurvival)) : send(404)
    if (p.startsWith('/prev/')) return send(404)
    if (p === '/jup/swap/v1/quote') {
      hits.quote++
      if (opts.jupLimited) return send(429, '{"error":"Rate limit exceeded"}')
      return u.searchParams.get('inputMint') === NO_ROUTE_MINT ? send(400, fx('jup_noroute')) : send(200, fx('jup_quote'))
    }
    if (p.endsWith('/simple/price')) return send(200, '{"solana":{"usd":125}}')
    if (p.includes('/tokens/multi/')) { hits.multi++; return send(200, fx('tokens_multi')) }
    if (p.endsWith('/onchain/pools/megafilter') && u.searchParams.get('dexes')) { hits.sample++; return send(200, fx('megafilter')) }
    if (p.endsWith('/onchain/pools/megafilter') && opts.emptyOnce && u.searchParams.get('page') === '3' && !hits.empty) { hits.empty = 1; return send(200, '') }
    if (p.endsWith('/onchain/pools/megafilter')) return opts.failList && u.searchParams.get('page') === '2' ? send(404) : send(200, fx('megafilter'))
    if (p.endsWith('/trending_pools')) return send(200, fx('trending_pools'))
    if (p.endsWith('/info')) return send(200, fx('token_info'))
    if (p.endsWith('/top_holders')) return send(200, fx('top_holders'))
    if (p.includes('/ohlcv/')) return opts.ohlcvFails ? send(404) : send(200, fx('ohlcv'))
    if (p.endsWith('/key')) return send(200, fx('key'))
    send(404)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const out = mkdtempSync(join(tmpdir(), 'lowtide-'))
  const env = { ...process.env, COINGECKO_API_KEY: 'test-key', COINGECKO_API_BASE: `${base}/api/v3`, PREV_BASE: `${base}/prev/`, OUT_DIR: out, JUP_BASE: `${base}/jup`, JUP_GAP_MS: '0' }
  const result = await new Promise((resolve) =>
    execFile(process.execPath, [new URL('../scripts/collect.mjs', import.meta.url).pathname], { env, timeout: 60000 }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code ?? 1 : 0, stdout, stderr })))
  server.close()
  const read = (n) => (existsSync(join(out, n)) ? JSON.parse(readFileSync(join(out, n), 'utf8')) : null)
  return { ...result, hits, radar: read('radar.json'), chart: read(`c/${CLAUDIA}.json`), survival: read('survival.json') }
}

test('3c: any failed list call fails the run and writes nothing', async () => {
  const r = await run({ failList: true })
  assert.notEqual(r.code, 0)
  assert.equal(r.radar, null)
})

test('3b: a previous site that answers 500 fails the run; a 404 (first deploy) is fine', async () => {
  const bad = await run({ prevStatus: 500 })
  assert.notEqual(bad.code, 0)
  assert.equal(bad.radar, null)
  const first = await run({ prevStatus: 404 })
  assert.equal(first.code, 0, first.stderr)
  assert.ok(first.radar.tokens.length > 0)
})

test('3a: the previous chart is carried forward when its refresh fails, and replaced when it succeeds', async () => {
  const failed = await run({ ohlcvFails: true })
  assert.equal(failed.code, 0, failed.stderr)
  assert.deepEqual(failed.chart, OLD_CHART)
  assert.equal(failed.radar.tokens.find((t) => t.address === CLAUDIA).ohlcv_at, OLD_CHART.ohlcv_at)
  const ok = await run()
  assert.equal(ok.code, 0, ok.stderr)
  assert.equal(ok.chart.candles.length, 168)
  assert.notEqual(ok.chart.ohlcv_at, OLD_CHART.ohlcv_at)
})

test('4a: each token gets a measured $1k sale; no route is kept as a result and counted in the summary', async () => {
  const r = await run()
  assert.equal(r.code, 0, r.stderr)
  const none = r.radar.tokens.find((t) => t.address === NO_ROUTE_MINT)
  assert.equal(none.exit.route, false)
  assert.equal(none.flags.find((f) => f.id === 'exit').level, 'danger')
  const sold = r.radar.tokens.filter((t) => t.exit?.route)
  assert.ok(sold.length > 0)
  assert.ok(sold.every((t) => t.exit.usd === 1000 && t.exit.out > 0 && t.exit.via.length > 0))
  assert.equal(r.radar.summary.exit.no_route, 1)
  assert.equal(r.radar.summary.exit.dead, 1)
  assert.equal(r.radar.summary.exit.checked, sold.length + 1)
})

test('4b: when Jupiter rate-limits, the run stops asking, keeps going and publishes without sale checks', async () => {
  const r = await run({ jupLimited: true })
  assert.equal(r.code, 0, r.stderr)
  assert.ok(r.hits.quote <= 2, `asked Jupiter ${r.hits.quote} times`)
  assert.ok(r.radar.tokens.every((t) => t.exit == null))
  assert.equal(r.radar.summary.exit.checked, 0)
})

test('5a: the first run samples every launchpad once and measures the 1-hour checkpoint', async () => {
  const r = await run()
  assert.equal(r.code, 0, r.stderr)
  const lps = r.survival.cohorts.map((c) => c.lp)
  assert.deepEqual(lps, ['pump-fun', 'raydium-launchlab', 'meteora-dbc', 'bags-fm'])
  assert.equal(r.hits.sample, 4 * 5) // the fake answers full pages, so every launchpad reads its 5 pages
  for (const c of r.survival.cohorts) {
    assert.ok(c.n > 0 && c.mints.length === c.n)
    assert.equal(c.checks.h1.n, c.n)
  }
  const pf = r.radar.summary.survival.lps.find((x) => x.lp === 'pump-fun')
  assert.equal(pf.checks.h1.n, r.survival.cohorts[0].n)
  assert.equal(r.radar.summary.survival.since, r.survival.cohorts[0].at)
})

test('5b: the next run carries the cohorts forward, does not sample again, and measures the 1-day checkpoint when due', async () => {
  const day = new Date(Date.now() - 23.5 * 3.6e6).toISOString()
  const recent = new Date(Date.now() - 3600e3).toISOString()
  const cohort = (lp, at, checks) => ({ lp, at, from: at, to: at, n: 2, mints: ['m1', 'm2'], checks })
  const prevSurvival = { cohorts: [
    cohort('pump-fun', day, { h1: { at: day, n: 2, alive: 1, graduated: 0, grad_known: 2, missing: 0 } }),
    ...['pump-fun', 'raydium-launchlab', 'meteora-dbc', 'bags-fm'].map((lp) => cohort(lp, recent, { h1: { at: recent, n: 2, alive: 0, graduated: 0, grad_known: 2, missing: 0 } })),
  ] }
  const r = await run({ prevSurvival })
  assert.equal(r.code, 0, r.stderr)
  assert.equal(r.hits.sample, 0)
  assert.equal(r.survival.cohorts.length, 5)
  assert.deepEqual(r.survival.cohorts[0].checks.d1, { at: r.survival.cohorts[0].checks.d1.at, n: 2, alive: 0, graduated: 0, grad_known: 0, missing: 2 })
  assert.equal(r.hits.multi, 1)
})

test('6a: an empty 200 answer from the API is retried like a 5xx (13 Dec: 14 runs died on "Unexpected end of JSON input")', async () => {
  const r = await run({ emptyOnce: true })
  assert.equal(r.code, 0, r.stderr)
  assert.equal(r.hits.empty, 1)
  assert.ok(r.radar.tokens.length > 0)
})

test('6b: the previous site gets one retry after a 503; an unreadable previous file fails the run and names it', async () => {
  const flaky = await run({ prevFlaky: true })
  assert.equal(flaky.code, 0, flaky.stderr)
  const empty = await run({ prevEmpty: true })
  assert.notEqual(empty.code, 0)
  assert.equal(empty.radar, null)
  assert.match(empty.stderr, /previous radar\.json is not valid JSON/)
})
