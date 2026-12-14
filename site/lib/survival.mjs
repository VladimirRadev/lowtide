// Launchpad survival: every 3 hours the data job stores a sample of each launchpad's new tokens while they are
// 1-2 hours old, then re-checks the same mints 1, 3 and 7 days later with CoinGecko's tokens/multi endpoint.
// The cohort is fixed at launch because old dead pools leave the index: on 12 Dec 2026 a one-hour window of pump.fun
// launches held more than 1,200 pools at 1 day old, one at 7 days 592 and one at 30 days 15, so counting survivors
// among the pools still listed would inflate the rate. A mint the API no longer returns counts as dead.
import { parsePools, MAJORS } from './parse.mjs'

export const LAUNCHPADS = [['pump-fun', 'Pump.fun'], ['raydium-launchlab', 'Raydium LaunchLab'], ['meteora-dbc', 'Meteora DBC'], ['bags-fm', 'Bags']]
export const SAMPLE_EVERY_H = 3
export const SAMPLE_PAGES = 5 // 20 pools a page: at most 100 newest launches of the hour per launchpad
// "real liquidity": what the radar's red "thin" flag needs (>= $10k) plus some trading in the last 24 hours
export const REAL_LIQ = 10_000, REAL_VOL = 1_000
// hours after sampling (the tokens are 1-2 h old then); each checkpoint is measured only within GRACE_H of falling due
export const CHECKPOINTS = { h1: 0, d1: 23, d3: 71, d7: 167 }
const GRACE_H = 6
const H = 3.6e6

export const samplePath = (lp, page) => `/onchain/pools/megafilter?networks=solana&dexes=${lp}&pool_created_hour_min=1&pool_created_hour_max=2&sort=pool_created_at_desc&include=base_token&page=${page}`
export const multiPath = (mints) => `/onchain/networks/solana/tokens/multi/${mints.join(',')}`

// megafilter pages of one launchpad -> a cohort: the distinct new mints and the creation times they span
export function newCohort(lp, responses, at) {
  const pools = responses.flatMap((r) => parsePools(r, lp))
  const mints = [...new Set(pools.map((p) => p.base.address).filter((m) => m && !MAJORS.has(m)))]
  const times = pools.map((p) => p.created_at).filter(Boolean).sort()
  return { lp, at, from: times[0] ?? null, to: times.at(-1) ?? null, n: mints.length, mints, checks: {} }
}

// tokens/multi answers for a cohort's mints -> one checkpoint
export function checkResult(mints, responses, at) {
  const by = new Map(responses.flatMap((r) => r?.data ?? []).map((d) => [d.attributes?.address, d.attributes]))
  const r = { at, n: mints.length, alive: 0, graduated: 0, grad_known: 0, missing: 0 }
  for (const m of mints) {
    const a = by.get(m)
    if (!a) { r.missing++; continue }
    if (Number(a.total_reserve_in_usd) >= REAL_LIQ && Number(a.volume_usd?.h24) >= REAL_VOL) r.alive++
    if (a.launchpad_details) { r.grad_known++; if (a.launchpad_details.completed) r.graduated++ }
  }
  return r
}

export function dueChecks(c, now) {
  const age = (now - Date.parse(c.at)) / H
  return Object.entries(CHECKPOINTS).filter(([k, h]) => !c.checks[k] && age >= h && age < h + GRACE_H).map(([k]) => k)
}

// 10 minutes of slack: the job runs about every 15 minutes
export function sampleDue(cohorts, lp, now) {
  const last = Math.max(0, ...cohorts.filter((c) => c.lp === lp).map((c) => Date.parse(c.at)))
  return now - last >= SAMPLE_EVERY_H * H - 600e3
}

// The mint list is needed only until the 7-day checkpoint has passed; the counts stay.
export function prune(cohorts, now) {
  for (const c of cohorts) if (c.mints && now - Date.parse(c.at) >= (CHECKPOINTS.d7 + GRACE_H) * H) delete c.mints
  return cohorts
}

export function survivalSummary(cohorts) {
  const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0)
  const lps = LAUNCHPADS.map(([lp, name]) => {
    const mine = cohorts.filter((c) => c.lp === lp)
    const checks = {}
    for (const k of Object.keys(CHECKPOINTS)) {
      const done = mine.map((c) => c.checks[k]).filter(Boolean)
      checks[k] = done.length ? { cohorts: done.length, ...Object.fromEntries(['n', 'alive', 'graduated', 'grad_known', 'missing'].map((f) => [f, sum(done, f)])) } : null
    }
    return { lp, name, cohorts: mine.length, n: sum(mine, 'n'), checks }
  })
  const since = cohorts.map((c) => c.at).sort()[0] ?? null
  return { since, every_h: SAMPLE_EVERY_H, sample: SAMPLE_PAGES * 20, real_liq: REAL_LIQ, real_vol: REAL_VOL, lps }
}
