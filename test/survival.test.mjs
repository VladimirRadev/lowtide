import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { newCohort, checkResult, dueChecks, sampleDue, prune, survivalSummary, samplePath, multiPath } from '../site/lib/survival.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))
const AT = '2026-12-13T00:00:00.000Z'
const H = 3.6e6
const tok = (address, liq, vol, completed) => ({ attributes: { address, total_reserve_in_usd: String(liq), volume_usd: { h24: String(vol) }, launchpad_details: completed == null ? null : { completed } } })

test('a cohort holds the distinct mints of the sampled pools and their creation range', () => {
  const page = fx('megafilter')
  const c = newCohort('pump-fun', [page, page], AT) // the same page twice: every mint once
  const mints = new Set(page.data.map((p) => p.relationships.base_token.data.id.replace('solana_', '')))
  assert.equal(c.lp, 'pump-fun')
  assert.equal(c.at, AT)
  assert.equal(c.n, c.mints.length)
  assert.ok(c.n > 0 && c.n <= mints.size)
  assert.equal(new Set(c.mints).size, c.n)
  assert.ok(c.from <= c.to)
  assert.deepEqual(c.checks, {})
})

test('a check counts real liquidity, graduation, and mints the API no longer returns as dead', () => {
  const r = checkResult(['a', 'b', 'c', 'd', 'e'], [
    { data: [tok('a', 25_000, 5_000, true), tok('b', 25_000, 200, true), tok('c', 4_000, 9_000, false)] },
    { data: [tok('d', 10_000, 1_000, null)] },
  ], AT)
  // a: alive; b: liquidity but almost no trading; c: thin; d: exactly at both thresholds; e: missing
  assert.deepEqual(r, { at: AT, n: 5, alive: 2, graduated: 2, grad_known: 3, missing: 1 })
})

test('the real tokens/multi answer parses: 7-day-old pump.fun tokens, none alive', () => {
  const resp = fx('tokens_multi')
  const mints = resp.data.map((d) => d.attributes.address)
  const r = checkResult(mints, [resp], AT)
  assert.equal(r.n, 20)
  assert.equal(r.missing, 0)
  assert.equal(r.alive, 0)
  assert.equal(r.grad_known, 20)
})

test('checkpoints fall due 0, 23, 71 and 167 hours after sampling, each for 6 hours', () => {
  const c = { at: AT, checks: {} }
  const at = (h) => Date.parse(AT) + h * H
  assert.deepEqual(dueChecks(c, at(0)), ['h1'])
  assert.deepEqual(dueChecks(c, at(7)), []) // h1 missed its window: never measured late
  assert.deepEqual(dueChecks(c, at(23.2)), ['d1'])
  c.checks.d1 = { n: 1 }
  assert.deepEqual(dueChecks(c, at(24)), [])
  assert.deepEqual(dueChecks(c, at(71)), ['d3'])
  assert.deepEqual(dueChecks(c, at(170)), ['d7'])
  assert.deepEqual(dueChecks(c, at(173)), [])
})

test('a launchpad is sampled again 3 hours after its last cohort', () => {
  const cohorts = [{ lp: 'pump-fun', at: AT }]
  const at = (h) => Date.parse(AT) + h * H
  assert.equal(sampleDue(cohorts, 'pump-fun', at(2)), false)
  assert.equal(sampleDue(cohorts, 'pump-fun', at(2.9)), true) // runs are 15 minutes apart: 10 minutes of slack
  assert.equal(sampleDue(cohorts, 'meteora-dbc', at(0)), true)
})

test('mint lists are dropped after the last checkpoint; the counts stay', () => {
  const old = { lp: 'pump-fun', at: AT, n: 2, mints: ['a', 'b'], checks: { h1: { n: 2 } } }
  const young = { ...old, at: '2026-12-19T00:00:00.000Z', mints: ['a', 'b'] }
  prune([old, young], Date.parse(AT) + 174 * H)
  assert.equal(old.mints, undefined)
  assert.equal(old.n, 2)
  assert.deepEqual(young.mints, ['a', 'b'])
})

test('the summary adds up each checkpoint per launchpad and starts at the first sample', () => {
  const c = (lp, at, checks) => ({ lp, at, n: 10, checks })
  const s = survivalSummary([
    c('pump-fun', '2026-12-13T03:00:00.000Z', { h1: { n: 10, alive: 2, graduated: 1, grad_known: 10, missing: 0 }, d1: { n: 10, alive: 1, graduated: 1, grad_known: 9, missing: 1 } }),
    c('pump-fun', AT, { h1: { n: 10, alive: 4, graduated: 2, grad_known: 10, missing: 0 } }),
    c('meteora-dbc', '2026-12-13T06:00:00.000Z', {}),
  ])
  assert.equal(s.since, AT)
  const pf = s.lps.find((x) => x.lp === 'pump-fun')
  assert.equal(pf.n, 20)
  assert.equal(pf.cohorts, 2)
  assert.deepEqual(pf.checks.h1, { cohorts: 2, n: 20, alive: 6, graduated: 3, grad_known: 20, missing: 0 })
  assert.deepEqual(pf.checks.d1, { cohorts: 1, n: 10, alive: 1, graduated: 1, grad_known: 9, missing: 1 })
  assert.equal(pf.checks.d7, null)
  assert.equal(s.lps.find((x) => x.lp === 'meteora-dbc').checks.h1, null)
  assert.equal(survivalSummary([]).since, null)
})

test('request paths: launches aged 1-2 hours on one launchpad, 30 mints per tokens/multi call', () => {
  assert.equal(samplePath('pump-fun', 2), '/onchain/pools/megafilter?networks=solana&dexes=pump-fun&pool_created_hour_min=1&pool_created_hour_max=2&sort=pool_created_at_desc&include=base_token&page=2')
  assert.equal(multiPath(['a', 'b']), '/onchain/networks/solana/tokens/multi/a,b')
})
