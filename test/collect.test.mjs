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

// opts: failList (a list call answers 404), prevStatus (status of the previous radar.json), ohlcvFails
async function run(opts = {}) {
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body ?? '{}') }
    const p = u.pathname
    if (p === '/prev/data/radar.json') return opts.prevStatus ? send(opts.prevStatus) : send(200, JSON.stringify(PREV_RADAR))
    if (p === `/prev/data/c/${CLAUDIA}.json`) return send(200, JSON.stringify(OLD_CHART))
    if (p.startsWith('/prev/')) return send(404)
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
  const env = { ...process.env, COINGECKO_API_KEY: 'test-key', COINGECKO_API_BASE: `${base}/api/v3`, PREV_BASE: `${base}/prev/`, OUT_DIR: out }
  const result = await new Promise((resolve) =>
    execFile(process.execPath, [new URL('../scripts/collect.mjs', import.meta.url).pathname], { env, timeout: 60000 }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code ?? 1 : 0, stdout, stderr })))
  server.close()
  const read = (n) => (existsSync(join(out, n)) ? JSON.parse(readFileSync(join(out, n), 'utf8')) : null)
  return { ...result, radar: read('radar.json'), chart: read(`c/${CLAUDIA}.json`) }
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
