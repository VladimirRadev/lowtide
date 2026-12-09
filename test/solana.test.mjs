import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { b58decode, b58encode, isAddress, ataAddress, parseMint, concentration, TOKEN_2022 } from '../site/lib/solana.mjs'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)))
const CLAUDIA = '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM'
const POOL = 'Fe7bpDYCs74GqiCUF14HwgUMToPKV1d9mDYVX5BTohFr' // its pumpswap pool, from CoinGecko

test('base58 round trip and address validation', () => {
  for (const a of [CLAUDIA, '11111111111111111111111111111111', TOKEN_2022]) assert.equal(b58encode(b58decode(a)), a)
  assert.equal(b58decode('11111111111111111111111111111111').length, 32)
  assert.ok(isAddress(CLAUDIA))
  assert.ok(!isAddress('0xe74d1A7C'))
  assert.ok(!isAddress('abc'))
})

test('ATA derivation matches the real token accounts returned by mainnet', async () => {
  // fixtures: getTokenLargestAccounts + getMultipleAccounts (jsonParsed) for CLAUDIA, saved 2 Dec 2026
  const largest = fx('rpc_largest').result.value
  const accounts = fx('rpc_largest_owners').result.value
  let checked = 0
  for (let i = 0; i < 5; i++) {
    const owner = accounts[i].data.parsed.info.owner
    const derived = await ataAddress(owner, CLAUDIA, TOKEN_2022)
    if (derived === largest[i].address) checked++
  }
  assert.ok(checked >= 3, `at least 3 of the top 5 accounts are ATAs, got ${checked}`)
})

test('parseMint reads authorities, supply and Token-2022 extensions', () => {
  const m = parseMint(fx('rpc_mint').result.value)
  assert.equal(m.program, 'token-2022')
  assert.equal(m.mintAuthority, null)
  assert.equal(m.freezeAuthority, null)
  assert.equal(m.decimals, 6)
  assert.equal(typeof m.supply, 'bigint')
  assert.deepEqual(m.extensions.map((e) => e.name), ['metadataPointer', 'tokenMetadata'])
  assert.equal(parseMint(null), null)
})

test('concentration aggregates accounts per owner and excludes the pool vault', () => {
  const m = parseMint(fx('rpc_mint').result.value)
  const c = concentration(fx('rpc_largest').result.value, fx('rpc_largest_owners').result.value, m.supply, [POOL])
  const pool = c.rows.find((r) => r.owner === POOL)
  assert.ok(pool.isPool)
  const multi = c.rows.find((r) => r.owner === 'BxSyCeHn7v6JUzRrLonRf2QjVv8TQvHTUa8jfD3VqewA')
  assert.equal(multi.accounts, 2) // two token accounts, one owner
  assert.ok(c.top10 > c.top10ExLp - 1e-9)
  assert.ok(c.top10ExLp > 10 && c.top10ExLp < 25, String(c.top10ExLp))
  assert.ok(Math.abs(c.poolPct - pool.pct) < 1e-9)
})

test('rpc moves to the next node on a rate limit and reports the host that answered', async () => {
  const { rpc } = await import('../site/lib/solana.mjs')
  const real = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url) => {
    seen.push(new URL(url).host)
    if (url.includes('first')) return new Response(JSON.stringify({ statusCode: 429, message: 'limit' }), { status: 429 })
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: 7 } }))
  }
  try {
    const used = new Set()
    assert.deepEqual(await rpc(['https://first.example', 'https://second.example'], 'getBalance', [], used), { value: 7 })
    assert.deepEqual(seen, ['first.example', 'second.example'])
    assert.deepEqual([...used], ['second.example'])
    await assert.rejects(rpc(['https://first.example'], 'getBalance', []), /few calls per minute/)
  } finally { globalThis.fetch = real }
})
