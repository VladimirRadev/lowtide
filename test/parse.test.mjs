import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parsePools, parseTokenInfo, parseOhlcv, parseTopHolders, buildTokens, MAJORS } from '../site/lib/parse.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))

test('parsePools reads megafilter, trending and new pools with their tokens', () => {
  for (const [name, src] of [['megafilter', 'longtail'], ['trending_pools', 'trending'], ['new_pools', 'new']]) {
    const pools = parsePools(fx(name), src)
    assert.equal(pools.length, 20, name)
    for (const p of pools) {
      assert.match(p.base.address, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
      assert.equal(typeof p.reserve_usd, 'number')
      assert.equal(p.source, src)
      assert.ok(p.base.symbol, `${name}: base symbol resolved from included`)
    }
  }
  const claudia = parsePools(fx('trending_pools'), 'trending').find((p) => p.base.symbol === 'CLAUDIA')
  assert.equal(claudia.dex, 'pumpswap')
  assert.equal(claudia.base.cg_id, 'claudia-2')
  assert.equal(claudia.buys24, 46351)
})

test('parseTokenInfo maps trust score, holders and authorities', () => {
  const c = parseTokenInfo(fx('token_info'))
  assert.equal(Math.round(c.gt_score), 93)
  assert.equal(c.holders, 18594)
  assert.equal(c.dist.top10, 20.3117)
  assert.equal(c.mint_authority, false)
  assert.equal(c.freeze_authority, false)
  assert.equal(c.honeypot, null) // "unknown"
  const n = parseTokenInfo(fx('token_info_new'))
  assert.equal(n.gt_score, null)
  assert.equal(n.holders, null)
  assert.equal(n.dist, null)
  assert.equal(parseTokenInfo({}), null)
})

test('parseOhlcv returns oldest-first numeric candles', () => {
  const c = parseOhlcv(fx('ohlcv'))
  assert.equal(c.length, 168)
  assert.ok(c[0][0] < c[167][0])
  assert.ok(c.every((r) => r.length === 6 && r.every(Number.isFinite)))
})

test('buildTokens groups pools per token, drops majors, keeps the deepest pool', () => {
  const pools = [...parsePools(fx('megafilter'), 'longtail'), ...parsePools(fx('trending_pools'), 'trending'), ...parsePools(fx('new_pools'), 'new')]
  const tokens = buildTokens(pools)
  assert.ok(tokens.length > 20 && tokens.length < 60)
  assert.ok(tokens.every((t) => !MAJORS.has(t.address)))
  assert.equal(new Set(tokens.map((t) => t.address)).size, tokens.length)
  const c = tokens.find((t) => t.symbol === 'CLAUDIA')
  assert.deepEqual(c.sources.sort(), ['longtail', 'trending'])
  assert.equal(c.pool, 'Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr') // its deepest pool (pumpswap)
  // the pool appears in two lists; it is counted once in the liquidity sum
  const once = [...new Map(pools.filter((p) => p.base.address === c.address).map((p) => [p.pool, p.reserve_usd])).values()].reduce((a, b) => a + b, 0)
  assert.equal(c.liq_usd, once)
})

test('parseTopHolders keeps the 20 largest non-pool holders', () => {
  const h = parseTopHolders(fx('top_holders'), ['Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr'])
  assert.equal(h.length, 20)
  assert.ok(!h.some((x) => x.address === 'Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr'))
  assert.equal(h[0].address, 'BxSyCeHn7v6JUzRrLonRf2QjVv8TQvHTUa8jfD3VqewA')
  assert.ok(h.every((x, i) => i === 0 || x.pct <= h[i - 1].pct))
  assert.equal(parseTopHolders(fx('top_holders')).length, 20) // the "LP" label alone also drops the pool
  assert.ok(!parseTopHolders(fx('top_holders')).some((x) => x.address === 'Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr'))
})
