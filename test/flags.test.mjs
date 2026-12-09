import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tokenFlags, riskScore, liquidityTier, exitLoss, summarize, chainFlags, holderOverlap, top10Of, tickerTwins } from '../site/lib/flags.mjs'
import { onCurve } from '../site/lib/solana.mjs'
import { parseTokenInfo } from '../site/lib/parse.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))
const NOW = Date.parse('2026-12-02T08:00:00Z')
const base = { liq_usd: 300_000, vol24: 100_000, buys24: 500, sells24: 400, chg1h: 2, pool_created_at: '2026-10-01T00:00:00Z', cg_id: 'x' }
const ids = (f) => f.map((x) => x.id)

test('a healthy, deep, listed token gets no warnings', () => {
  const f = tokenFlags(base, parseTokenInfo(fx('token_info')), NOW)
  assert.deepEqual(f.filter((x) => x.level !== 'info'), [])
  assert.deepEqual(riskScore(f), { score: 0, level: 'low' })
})

test('live authorities, honeypot and blocked sells are dangers', () => {
  const info = { mint_authority: true, freeze_authority: true, honeypot: true, gt_score: 50, dist: null }
  const f = tokenFlags({ ...base, buys24: 40, sells24: 0 }, info, NOW)
  assert.deepEqual(ids(f.filter((x) => x.level === 'danger')).sort(), ['freeze', 'honeypot', 'mint', 'nosells'])
  assert.equal(riskScore(f).level, 'high')
  assert.equal(riskScore(f).score, 100)
})

test('liquidity bands, churn, concentration, dev, holders, age', () => {
  assert.equal(tokenFlags({ ...base, liq_usd: 4000 }, null, NOW).find((x) => x.id === 'thin').level, 'danger')
  assert.equal(tokenFlags({ ...base, liq_usd: 30_000 }, null, NOW).find((x) => x.id === 'shallow').level, 'warn')
  assert.ok(ids(tokenFlags({ ...base, vol24: 300_000 * 25 }, null, NOW)).includes('churn'))
  const info = { gt_score: 10, holders: 40, dev_pct: 12, dist: { top10: 64 } }
  const f = tokenFlags({ ...base, pool_created_at: '2026-12-02T07:40:00Z', top_holders: [{ address: 'a', pct: 64 }] }, info, NOW)
  assert.equal(f.find((x) => x.id === 'top10').level, 'danger')
  assert.ok(['dev', 'holders', 'gtscore', 'age'].every((id) => f.find((x) => x.id === id)?.level === 'warn'))
  assert.match(f.find((x) => x.id === 'age').text, /20 minutes/)
  assert.equal(tokenFlags({ ...base, top_holders: [{ address: 'a', pct: 35 }] }, {}, NOW).find((x) => x.id === 'top10').level, 'warn')
})

test('the brand-new pump.fun fixture is pending details and thin', () => {
  const t = { liq_usd: 1611, vol24: 0, buys24: 1, sells24: 0, chg1h: 4.9, pool_created_at: '2026-12-02T06:44:43Z', cg_id: null }
  const f = tokenFlags(t, parseTokenInfo(fx('token_info_new')), NOW)
  assert.deepEqual(ids(f).sort(), ['age', 'gtscore', 'thin', 'unlisted'])
})

test('tiers and exit loss math', () => {
  assert.deepEqual([5e3, 2e4, 1e5, 1e6, null].map(liquidityTier), ['thin', 'shallow', 'medium', 'deep', 'unknown'])
  assert.equal(exitLoss(1000, 2000), 0.5) // selling the whole quote side halves the value
  assert.ok(Math.abs(exitLoss(1000, 1_000_000) - 1000 / 501_000) < 1e-12) // 0.2% on a $1M pool
  assert.equal(exitLoss(10, 0), 1)
})

test('summarize counts shares and groups by dex', () => {
  const mk = (dex, level, info, flags, top) => ({ dex, liq_usd: 1e4, vol24: 5e3, risk: { level }, info, flags, top_holders: top && [{ address: 'a', pct: top }] })
  const s = summarize([
    mk('pumpswap', 'high', { mint_authority: true }, [{ id: 'mint', level: 'danger' }], 70),
    mk('pumpswap', 'low', { mint_authority: false }, [], 10),
    mk('meteora', 'medium', null, [{ id: 'thin', level: 'danger' }, { id: 'pending', level: 'info' }]),
  ])
  assert.equal(s.tokens, 3)
  assert.equal(s.high, 1)
  assert.equal(s.mint_live_share, 0.5)
  assert.equal(s.top10_over_50_share, 0.5)
  assert.equal(s.flagged_share, 2 / 3)
  assert.deepEqual(s.by_dex[0], { dex: 'pumpswap', n: 2, high: 1, liq: 2e4 })
})

test('chainFlags reads authorities, risky extensions and disagreements with CoinGecko', () => {
  const mint = { mintAuthority: 'Mint1111111111111111111111111111111111111111', freezeAuthority: null, extensions: [
    { name: 'permanentDelegate', state: { delegate: 'Dele1111111111111111111111111111111111111111' } },
    { name: 'transferFeeConfig', state: { newerTransferFee: { transferFeeBasisPoints: 250 } } },
    { name: 'metadataPointer', state: {} },
  ] }
  const f = chainFlags(mint, { top10ExLp: 55 }, { mint_authority: false, freeze_authority: false })
  assert.deepEqual(ids(f), ['mint', 'ext-permanentDelegate', 'ext-transferFeeConfig', 'top10', 'mismatch-mint'])
  assert.match(f[2].text, /2\.50%/)
  assert.deepEqual(chainFlags({ mintAuthority: null, freezeAuthority: null, extensions: [] }, { top10ExLp: 12 }, null), [])
})

test('holderOverlap finds wallets shared by 3+ tokens and flags the tokens they sit in', () => {
  // ordinary wallets (on curve) taken from the CLAUDIA holder fixture
  const owners = fx('rpc_largest_owners').result.value.map((a) => a.data.parsed.info.owner).filter(onCurve)
  const W = (n) => owners[n]
  const mk = (address, holders) => ({ ...base, address, top_holders: holders.map((n) => ({ address: W(n), pct: 2 })) })
  const tokens = [mk('A', [1, 2, 3, 9]), mk('B', [1, 2, 3]), mk('C', [1, 2, 3, 4]), mk('D', [4, 5]), { ...base, address: 'E', top_holders: null }]
  const wallets = holderOverlap(tokens)
  assert.deepEqual(wallets.map((w) => w.address).sort(), [W(1), W(2), W(3)].sort())
  assert.deepEqual(tokens[0].overlap, { wallets: 3, pct: 6, linked: ['B', 'C'] })
  assert.equal(tokens[3].overlap.wallets, 0) // wallet 4 is in only two tokens
  const f = tokenFlags(tokens[0], null, NOW).find((x) => x.id === 'cluster')
  assert.equal(f.level, 'warn')
  assert.match(f.text, /3 of its top 20 holders are also top holders of 2 other radar tokens; together they hold 6\.0%/)
  assert.equal(tokenFlags(tokens[3], null, NOW).find((x) => x.id === 'cluster'), undefined)
})

test('top-10 concentration prefers the pool-free holder list over the raw distribution', () => {
  const holders = Array.from({ length: 12 }, (_, i) => ({ address: 'h' + i, pct: 3 }))
  assert.equal(top10Of({ top_holders: holders, info: { dist: { top10: 99 } } }), 30)
  assert.equal(top10Of({ top_holders: null, info: { dist: { top10: 64 } } }), null) // pools-included figure is not used
  assert.equal(top10Of({}), null)
  const f = tokenFlags({ ...base, top_holders: holders.map((h) => ({ ...h, pct: 6 })) }, { dist: { top10: 20 } }, NOW).find((x) => x.id === 'top10')
  assert.equal(f.level, 'danger')
  assert.match(f.text, /pools and program accounts excluded\) own 60\.0%/)
})

test('copycat tickers: same ticker on different mints, oldest pool first', () => {
  const mk = (address, symbol, at) => ({ ...base, address, symbol, pool_created_at: at })
  const toks = [mk('A', 'QC', '2026-12-01T10:00:00Z'), mk('B', '$qc', '2026-12-01T10:40:00Z'), mk('C', 'QC ', '2026-12-01T09:00:00Z'), mk('D', 'OTHER', '2026-12-01T09:00:00Z')]
  const groups = tickerTwins(toks)
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].map((t) => t.address), ['C', 'A', 'B'])
  assert.equal(toks[3].twins, null)
  const oldest = tokenFlags(toks[2], null, NOW).find((x) => x.id === 'copycat')
  assert.equal(oldest.level, 'info')
  const late = tokenFlags(toks[1], null, NOW).find((x) => x.id === 'copycat')
  assert.equal(late.level, 'warn')
  assert.match(late.text, /2 other radar tokens use the ticker \$qc; the oldest pool among them opened 100 minutes earlier/)
  for (const t of toks) { t.flags = tokenFlags(t, null, NOW); t.risk = riskScore(t.flags) }
  assert.equal(summarize(toks).copycat_share, 0.75)
})
