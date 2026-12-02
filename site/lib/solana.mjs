// Read-only Solana helpers for the browser: base58, associated-token-account (ATA) derivation,
// JSON-RPC calls to public mainnet endpoints, and parsers for the answers. No keys, no transactions.

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

// Public RPCs that answer browser (CORS) requests without a key, tested 2 Dec 2026:
// publicnode serves getAccountInfo/getMultipleAccounts (max 10 accounts per call) but refuses
// "indexed" methods; Tatum's keyless gateway serves getTokenLargestAccounts at 5 requests per minute.
// api.mainnet-beta.solana.com answers 403 to any request that carries a browser Origin header.
export const RPC = {
  accounts: 'https://solana-rpc.publicnode.com',
  largest: 'https://solana-mainnet.gateway.tatum.io',
}

export async function rpc(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const j = await r.json().catch(() => null)
  if (r.status === 429 || j?.statusCode === 429) throw new Error(`${method}: the free RPC allows only a few calls per minute, try again in a minute`)
  if (!r.ok || j?.error || !j || !('result' in j)) throw new Error(`${method}: ${j?.error?.message ?? j?.message ?? 'HTTP ' + r.status}`)
  return j.result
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
  const acct = await rpc(RPC.accounts, 'getAccountInfo', [mintAddress, { encoding: 'jsonParsed' }])
  const mint = parseMint(acct?.value)
  if (!mint) throw new Error('This address is not a token mint on Solana mainnet')
  let conc = null, concError = null
  try {
    const largest = (await rpc(RPC.largest, 'getTokenLargestAccounts', [mintAddress])).value
    const accounts = []
    for (let i = 0; i < largest.length; i += 10)
      accounts.push(...(await rpc(RPC.accounts, 'getMultipleAccounts', [largest.slice(i, i + 10).map((a) => a.address), { encoding: 'jsonParsed' }])).value)
    conc = concentration(largest, accounts, mint.supply, poolAddresses)
  } catch (e) {
    concError = /too big/i.test(e.message) ? 'Too many holder accounts for a free RPC node to rank; the CoinGecko figure applies' : e.message
  }
  const epoch = (await rpc(RPC.accounts, 'getEpochInfo', []).catch(() => null))?.epoch ?? null // picks the active transfer fee
  return { mint, conc, concError, epoch, slot: acct.context?.slot ?? null }
}

// Finds which radar tokens a wallet holds by reading the wallet's associated token accounts
// (both token programs) in batches of 10, because free RPCs refuse getTokenAccountsByOwner.
// shortcut: tokens held outside an associated token account are missed; rare for normal wallets.
export async function walletHoldings(owner, tokens) {
  const pairs = []
  for (const t of tokens) for (const prog of [TOKEN_PROGRAM, TOKEN_2022]) pairs.push({ token: t, ata: await ataAddress(owner, t.address, prog) })
  const chunks = []
  for (let i = 0; i < pairs.length; i += 10) chunks.push(pairs.slice(i, i + 10))
  const found = []
  const worker = async () => {
    for (let c; (c = chunks.shift()); ) {
      const res = await rpc(RPC.accounts, 'getMultipleAccounts', [c.map((p) => p.ata), { encoding: 'jsonParsed' }])
      res.value.forEach((acc, i) => {
        const amt = acc?.data?.parsed?.info?.tokenAmount
        if (amt && Number(amt.uiAmountString) > 0) found.push({ token: c[i].token, amount: Number(amt.uiAmountString), ata: c[i].ata })
      })
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  const lamports = (await rpc(RPC.accounts, 'getBalance', [owner])).value
  return { found, sol: lamports / 1e9, checked: tokens.length }
}
