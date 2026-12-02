// Regression tests for the 2 Dec review findings, on API and RPC responses saved that day.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseTopHolders, parseTokenInfo } from '../site/lib/parse.mjs'
import { tokenFlags, holderOverlap, top10Of, summarize, chainFlags, riskScore, isTokenizedStock } from '../site/lib/flags.mjs'
import { POOL_AUTHORITIES, concentration, parseMint, findProgramAddress, isOnCurve, b58decode } from '../site/lib/solana.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))
const toks = fx('fixture_tokens')
const NOW = Date.parse('2026-12-02T12:00:00Z')
const base = { liq_usd: 300_000, vol24: 100_000, buys24: 500, sells24: 400, chg1h: 2, pool_created_at: '2026-10-01T00:00:00Z', cg_id: 'x' }
const onCurve = (a) => isOnCurve(b58decode(a))
const holders = (name) => parseTopHolders(fx(`top_holders_${name.toLowerCase()}`), toks[name].pools)
// the raw list as an older data job stored it (no curve filter), to test holderOverlap on its own
const rawHolders = (name) => fx(`top_holders_${name.toLowerCase()}`).data.attributes.holders
  .filter((h) => !toks[name].pools.includes(h.address) && h.label !== 'LP').slice(0, 20)
  .map((h) => ({ address: h.address, pct: Math.round(Number(h.percentage) * 100) / 100 }))

test('1a: one list of pool authorities, matching the official PDAs, used by the chain check', async () => {
  const e = (s) => new TextEncoder().encode(s)
  assert.ok(POOL_AUTHORITIES.has(await findProgramAddress([e('amm authority')], '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')))
  assert.ok(POOL_AUTHORITIES.has(await findProgramAddress([e('vault_and_lp_mint_auth_seed')], 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C')))
  assert.ok(POOL_AUTHORITIES.has(await findProgramAddress([e('pool_authority')], 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG')))
  assert.ok(POOL_AUTHORITIES.has('HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC'))
  // a vault owned by the Meteora DAMM v2 authority counts as a pool on chain
  const c = concentration([{ address: 'v', amount: '600' }, { address: 'w', amount: '400' }],
    [{ data: { parsed: { info: { owner: 'HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC' } } } }, { data: { parsed: { info: { owner: '49KBrKBiG91fHRrfDcf9xWyrwuzhiRaP2Ag4TmUADbTw' } } } }], 1000n)
  assert.equal(c.rows[0].isPool, true)
  assert.equal(c.top10ExLp, 40)
})

test('1b: holderOverlap skips program-owned addresses and holdings under 0.1%', () => {
  // XTEN, Grok AI and BUFFET share pump.fun program accounts (off curve) and dust holders; OKKZ, NEAR and REY
  // share one ordinary wallet that holds 99.87% of each
  const tokens = ['XTEN', 'GROKAI', 'BUFFET', 'OKKZ', 'NEAR', 'REY'].map((n) => ({ ...base, address: toks[n].address, top_holders: rawHolders(n) }))
  const wallets = holderOverlap(tokens)
  assert.ok(wallets.length >= 1)
  for (const w of wallets) assert.ok(onCurve(w.address), `${w.address} is program-owned`)
  const okkz = wallets.find((w) => w.address === '9xktsfVwZqWfCFYusFpWvYZYU9MZJXfPaYqYco3ckZyg')
  assert.equal(okkz?.tokens.length, 3)
  for (const t of tokens) for (const h of tokens.find((x) => x === t).top_holders) if (!onCurve(h.address) || h.pct < 0.1) {
    assert.ok(!wallets.some((w) => w.address === h.address), `${h.address} must not be a shared whale`)
  }
})

test('1c: the pools-excluded top 10 also drops program-owned holders (FUNNY, BUFFETT)', () => {
  const funny = holders('FUNNY'), buffett = holders('BUFFETT')
  for (const h of [...funny, ...buffett]) assert.ok(onCurve(h.address), `${h.address} is program-owned`)
  assert.ok(top10Of({ top_holders: funny }) < 50, `FUNNY ${top10Of({ top_holders: funny })}`)
  const b = top10Of({ top_holders: buffett })
  assert.ok(b > 15 && b < 30, `BUFFETT ${b}`)
})

test("2: CoinGecko's pools-included top-10 figure alone is context, never a red flag", () => {
  const f = tokenFlags(base, { dist: { top10: 95, t11_20: 2, t21_40: 1, rest: 2 } }, NOW).find((x) => x.id === 'top10')
  assert.equal(f.level, 'info')
  assert.match(f.text, /pools included/)
  // with the pool-free list the rule still applies
  const g = tokenFlags({ ...base, top_holders: [{ address: 'a', pct: 60 }] }, { dist: { top10: 95 } }, NOW).find((x) => x.id === 'top10')
  assert.equal(g.level, 'danger')
})

test('5: tokenized stocks show issuer powers as by-design context and stay out of the high-risk count', () => {
  const info = parseTokenInfo(fx('token_info_ttwo'))
  const ttwo = { ...base, name: 'Take-Two Interactive Software - Backpack Securities', top_holders: [{ address: 'a', pct: 37 }], overlap: { wallets: 3, pct: 5, linked: ['x', 'y'] } }
  assert.ok(isTokenizedStock(ttwo, info))
  assert.ok(isTokenizedStock({ name: 'Berkshire Hathaway xStock' }, { categories: ['Tokenized Stocks'] }))
  assert.ok(!isTokenizedStock({ name: 'Claudia' }, { categories: ['Pump Fun'] }))
  const f = tokenFlags(ttwo, info, NOW)
  for (const id of ['mint', 'freeze', 'top10', 'cluster']) {
    const x = f.find((y) => y.id === id)
    assert.equal(x.level, 'info', id)
    assert.match(x.text, /by design for a regulated tokenized stock/)
  }
  assert.equal(riskScore(f).level, 'low')
  const mint = parseMint(fx('rpc_mint_ttwo').result.value)
  const cf = chainFlags(mint, { top10ExLp: 37 }, info, { tokenized: true, epoch: 1103 })
  assert.deepEqual(cf.filter((x) => x.level !== 'info'), [])
  assert.ok(cf.some((x) => x.id === 'ext-permanentDelegate' && /by design/.test(x.text))) // the on-chain fact stays visible
  const high = { ...base, risk: { level: 'high' }, flags: [], info: {} }
  const s = summarize([{ ...high, tokenized: true }, { ...high, tokenized: false }])
  assert.equal(s.high, 1)
  assert.equal(s.by_dex[0].high, 1)
})

test('6: all-zero holder data from CoinGecko shows n/a, not 0%', () => {
  const info = parseTokenInfo(fx('token_info_ant'))
  assert.equal(info.dist, null)
  const t = { ...base, top_holders: parseTopHolders(fx('top_holders_ant'), toks.ANT.pools), info }
  assert.equal(top10Of(t), null)
})

test('7: the transfer fee shown is the one active at the current epoch, and 0% shows no flag', () => {
  const epoch = fx('rpc_epoch').result.epoch // 1103
  const bern = parseMint(fx('rpc_mint_bern').result.value) // older 4.20% from epoch 624, newer 2.69% from epoch 698
  const fee = (e) => chainFlags(bern, null, null, { epoch: e }).find((x) => x.id === 'ext-transferFeeConfig')?.text
  assert.match(fee(epoch), /2\.69%/)
  assert.match(fee(650), /4\.20%/)
  const pyusd = parseMint(fx('rpc_mint_pyusd').result.value) // fee config present, 0 bps
  assert.equal(chainFlags(pyusd, null, null, { epoch }).find((x) => x.id === 'ext-transferFeeConfig'), undefined)
  const zeroNow = { ...bern, extensions: [{ name: 'transferFeeConfig', state: { olderTransferFee: { epoch: 1, transferFeeBasisPoints: 300 }, newerTransferFee: { epoch: 1000, transferFeeBasisPoints: 0 } } }] }
  assert.equal(chainFlags(zeroNow, null, null, { epoch }).find((x) => x.id === 'ext-transferFeeConfig'), undefined)
})
