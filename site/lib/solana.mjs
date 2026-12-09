// Read-only Solana helpers for the browser: base58, associated-token-account (ATA) derivation,
// JSON-RPC calls to public mainnet endpoints, and parsers for the answers. No keys, no transactions.

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

// Public RPCs that answer browser (CORS) requests without a key, each list tried in order. Measured 9 Dec 2026:
// publicnode serves account reads (max 10 accounts per getMultipleAccounts) but refuses getTokenLargestAccounts;
// Helium's public node serves both; Tatum's keyless gateway serves both at 5 requests a minute.
// api.mainnet-beta.solana.com answers 403 to any request that carries a browser Origin header.
export const RPC = {
  accounts: ['https://solana-rpc.publicnode.com', 'https://solana-rpc.web.helium.io', 'https://solana-mainnet.gateway.tatum.io'],
  largest: ['https://solana-rpc.web.helium.io', 'https://solana-mainnet.gateway.tatum.io'],
}

// Sends one JSON-RPC call, moving to the next node on a refusal, a rate limit or 8 s of silence.
// used (optional Set) collects the hosts that answered, so the page can say where the data came from.
export async function rpc(urls, method, params, used) {
  let last
  for (const url of [urls].flat()) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) })
      const j = await r.json().catch(() => null)
      if (r.status === 429 || j?.statusCode === 429) throw new Error(`${method}: the free RPC nodes allow only a few calls per minute, try again in a minute`)
      if (!r.ok || j?.error || !j || !('result' in j)) throw new Error(`${method}: ${j?.error?.message ?? j?.message ?? 'HTTP ' + r.status}`)
      used?.add(new URL(url).host)
      return j.result
    } catch (e) {
      last = e.name === 'TimeoutError' ? new Error(`${method}: no answer from ${new URL(url).host} within 8 s`) : e
    }
  }
  throw last
}

// ---------- base58 ----------
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function b58decode(s) {
  let n = 0n
  for (const c of s) {
    const i = ALPHABET.indexOf(c)
    if (i < 0) throw new Error('not base58')
    n = n * 58n + BigInt(i)
  }
  const out = []
  while (n > 0n) { out.unshift(Number(n & 0xffn)); n >>= 8n }
  for (const c of s) { if (c !== '1') break; out.unshift(0) }
  return Uint8Array.from(out)
}

export function b58encode(bytes) {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
  let s = ''
  while (n > 0n) { s = ALPHABET[Number(n % 58n)] + s; n /= 58n }
  for (const b of bytes) { if (b !== 0) break; s = '1' + s }
  return s
}

export const isAddress = (s) => {
  try { return typeof s === 'string' && s.length >= 32 && s.length <= 44 && b58decode(s).length === 32 } catch { return false }
}

// ---------- program-derived addresses ----------
const P = 2n ** 255n - 19n
const modpow = (b, e) => { let r = 1n; b %= P; while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n } return r }
const D = (((-121665n * modpow(121666n, P - 2n)) % P) + P) % P

// Same rule as curve25519-dalek's CompressedEdwardsY::decompress, which Solana uses to reject PDAs on the curve.
export function isOnCurve(bytes) {
  let y = 0n
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i])
  y %= P
  const y2 = (y * y) % P
  const u = (y2 - 1n + P) % P
  const v = (D * y2 + 1n) % P
  const x2 = (u * modpow(v, P - 2n)) % P
  return x2 === 0n || modpow(x2, (P - 1n) / 2n) === 1n
}

const enc = new TextEncoder()
export async function findProgramAddress(seeds, programId) {
  const prog = b58decode(programId)
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds, Uint8Array.of(bump), prog, enc.encode('ProgramDerivedAddress')]
    const buf = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
    let o = 0
    for (const p of parts) { buf.set(p, o); o += p.length }
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
    if (!isOnCurve(h)) return b58encode(h)
  }
  throw new Error('no PDA')
}

export const ataAddress = (owner, mint, tokenProgram) =>
  findProgramAddress([b58decode(owner), b58decode(tokenProgram), b58decode(mint)], ATA_PROGRAM)

// ---------- parsers for jsonParsed RPC answers ----------
export function parseMint(value) {
  const parsed = value?.data?.parsed
  if (!parsed || parsed.type !== 'mint') return null
  const i = parsed.info
  return {
    program: value.owner === TOKEN_2022 ? 'token-2022' : 'token',
    mintAuthority: i.mintAuthority ?? null,
    freezeAuthority: i.freezeAuthority ?? null,
    supply: BigInt(i.supply),
    decimals: i.decimals,
    extensions: (i.extensions ?? []).map((e) => ({ name: e.extension, state: e.state ?? null })),
  }
}

// Pool vault owners that are not the pool address itself: shared AMM authorities. The one list used by the
// data job (parse.mjs) and by the chain check (concentration below). Each is a PDA of the DEX program, checked
// on 2 Dec 2026 against the official source and re-derived from its seed (test/review.test.mjs).
// shortcut: Raydium and Meteora DAMM v2 only; other DEX vaults are still caught by the off-curve rule.
export const POOL_AUTHORITIES = new Set([
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', // Raydium AMM v4, seed "amm authority" (raydium-sdk-V2 poolLpAuthority)
  '3uaZBfHPfmpAHW7dsimC1SnyR61X4bJqQZKWmRSCXJxv', // Raydium AMM, also in raydium-sdk-V2 poolLpAuthority
  'GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL', // Raydium CPMM, seed "vault_and_lp_mint_auth_seed" (CREATE_CPMM_POOL_AUTH)
  'HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC', // Meteora DAMM v2, seed "pool_authority" (Meteora docs, damm-v2)
])

// True for an ordinary wallet key; false for a program-derived (program-owned) address or an invalid one.
export const onCurve = (address) => { try { return isOnCurve(b58decode(address)) } catch { return false } }

// largest: getTokenLargestAccounts value; accounts: getMultipleAccounts value for the same addresses;
// poolAddresses: the token's pools from CoinGecko, so pool vaults are not counted as whales.
export function concentration(largest, accounts, supply, poolAddresses = []) {
  const pools = new Set(poolAddresses)
  const byOwner = new Map()
  largest.forEach((a, i) => {
    const owner = accounts[i]?.data?.parsed?.info?.owner ?? a.address
    const isPool = pools.has(owner) || POOL_AUTHORITIES.has(owner)
    const row = byOwner.get(owner) ?? { owner, amount: 0n, accounts: 0, isPool, isProgram: !isPool && !onCurve(owner) }
    row.amount += BigInt(a.amount)
    row.accounts++
    byOwner.set(owner, row)
  })
  const pctOf = (x) => (supply > 0n ? Number((x * 1_000_000n) / supply) / 10_000 : 0)
  const rows = [...byOwner.values()].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0)).map((r) => ({ ...r, pct: pctOf(r.amount) }))
  const sum = (rs) => rs.reduce((s, r) => s + r.pct, 0)
  // pools and other program-owned accounts are left out, the same rule the data job applies to CoinGecko's list
  return { rows, top10: sum(rows.slice(0, 10)), top10ExLp: sum(rows.filter((r) => !r.isPool && !r.isProgram).slice(0, 10)), poolPct: sum(rows.filter((r) => r.isPool)), programPct: sum(rows.filter((r) => r.isProgram)) }
}

// ---------- live reads ----------
export async function verifyToken(mintAddress, poolAddresses) {
  const used = new Set()
  const acct = await rpc(RPC.accounts, 'getAccountInfo', [mintAddress, { encoding: 'jsonParsed' }], used)
  const mint = parseMint(acct?.value)
  if (!mint) throw new Error('This address is not a token mint on Solana mainnet')
  let conc = null, concError = null
  try {
    const largest = (await rpc(RPC.largest, 'getTokenLargestAccounts', [mintAddress], used)).value
    const accounts = []
    for (let i = 0; i < largest.length; i += 10)
      accounts.push(...(await rpc(RPC.accounts, 'getMultipleAccounts', [largest.slice(i, i + 10).map((a) => a.address), { encoding: 'jsonParsed' }], used)).value)
    conc = concentration(largest, accounts, mint.supply, poolAddresses)
  } catch (e) {
    // each node words it differently when a token has too many holder accounts to rank
    concError = /too big|overloaded|invalid response from upstream/i.test(e.message) ? 'Too many holder accounts for a free RPC node to rank; the CoinGecko figure applies' : e.message
  }
  const epoch = (await rpc(RPC.accounts, 'getEpochInfo', [], used).catch(() => null))?.epoch ?? null // picks the active transfer fee
  return { mint, conc, concError, epoch, slot: acct.context?.slot ?? null, hosts: [...used] }
}

// Finds which radar tokens a wallet holds by reading the wallet's associated token accounts
// (both token programs) in batches of 10, because free RPCs refuse getTokenAccountsByOwner.
// shortcut: tokens held outside an associated token account are missed; rare for normal wallets.
export async function walletHoldings(owner, tokens) {
  const used = new Set()
  const pairs = []
  for (const t of tokens) for (const prog of [TOKEN_PROGRAM, TOKEN_2022]) pairs.push({ token: t, ata: await ataAddress(owner, t.address, prog) })
  const chunks = []
  for (let i = 0; i < pairs.length; i += 10) chunks.push(pairs.slice(i, i + 10))
  const found = []
  const worker = async () => {
    for (let c; (c = chunks.shift()); ) {
      const res = await rpc(RPC.accounts, 'getMultipleAccounts', [c.map((p) => p.ata), { encoding: 'jsonParsed' }], used)
      res.value.forEach((acc, i) => {
        const amt = acc?.data?.parsed?.info?.tokenAmount
        if (amt && Number(amt.uiAmountString) > 0) found.push({ token: c[i].token, amount: Number(amt.uiAmountString), ata: c[i].ata })
      })
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  const lamports = (await rpc(RPC.accounts, 'getBalance', [owner], used)).value
  return { found, sol: lamports / 1e9, checked: tokens.length, hosts: [...used] }
}

// ---------- live sell quote ----------
// Jupiter's keyless API answers browser requests (CORS open for this site, measured 9 Dec 2026). Quote only:
// nothing is signed or sent. It shows what selling would return now, through real Solana pools and routes.
const JUP = ['https://lite-api.jup.ag', 'https://api.jup.ag']
// Quotes sell into SOL: on 9 Dec 2026 Jupiter answered "not tradable" for USDC as the output token.
export const SOL = 'So11111111111111111111111111111111111111112'
async function jup(path) {
  let last
  for (const base of JUP) {
    try {
      const r = await fetch(base + path, { signal: AbortSignal.timeout(8000) })
      const j = await r.json().catch(() => null)
      if (r.ok || j?.errorCode) return j // errorCode: a real answer such as NO_ROUTES_FOUND
      last = new Error(`Jupiter answered HTTP ${r.status}`)
    } catch (e) { last = e.name === 'TimeoutError' ? new Error('Jupiter did not answer within 8 s') : e }
  }
  throw last
}

// usd: position size; fallbackPrice: CoinGecko price, used when Jupiter has no price for the token.
// Returns { ok: true, out, loss, impact, via } or { ok: false, reason } plus Jupiter's liquidity and 24h change.
export async function sellQuote(mint, usd, fallbackPrice) {
  const prices = await jup(`/price/v3?ids=${mint},${SOL}`)
  const p = prices?.[mint] ?? null, solUsd = prices?.[SOL]?.usdPrice
  const price = p?.usdPrice ?? fallbackPrice
  const decimals = p?.decimals ?? parseMint((await rpc(RPC.accounts, 'getAccountInfo', [mint, { encoding: 'jsonParsed' }]))?.value)?.decimals
  const ctx = { liq: p?.liquidity ?? null, chg24: p?.priceChange24h ?? null }
  if (!price || decimals == null) return { ok: false, reason: 'no price for this token', ...ctx }
  if (!solUsd) return { ok: false, reason: 'no SOL price', ...ctx }
  const amount = BigInt(Math.round((usd / price) * 10 ** decimals))
  const q = await jup(`/swap/v1/quote?inputMint=${mint}&outputMint=${SOL}&amount=${amount}&slippageBps=5000&restrictIntermediateTokens=true`)
  if (!q?.outAmount) return { ok: false, reason: q?.errorCode === 'NO_ROUTES_FOUND' || q?.errorCode === 'COULD_NOT_FIND_ANY_ROUTE' ? 'no route' : (q?.error ?? 'no quote'), ...ctx }
  const out = (Number(q.outAmount) / 1e9) * solUsd // SOL has 9 decimals
  return { ok: true, out, loss: Math.max(0, 1 - out / usd), impact: Number(q.priceImpactPct), via: [...new Set((q.routePlan ?? []).map((r) => r.swapInfo?.label).filter(Boolean))], ...ctx }
}
