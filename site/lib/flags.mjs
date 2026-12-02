// Plain risk and liquidity rules. Shared by the data job (CoinGecko data) and the browser (live chain data).
// Every flag is one readable sentence built from a number the user can check.

export const WEIGHT = { danger: 30, warn: 10, info: 0 }

export const usd = (v) =>
  v == null ? 'n/a' : '$' + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : v.toFixed(v >= 1 ? 0 : 2))

export function liquidityTier(liq) {
  if (liq == null) return 'unknown'
  return liq < 10_000 ? 'thin' : liq < 50_000 ? 'shallow' : liq < 250_000 ? 'medium' : 'deep'
}

// Share of supply held by the 10 largest holders that are not pools: from the top-holder list when the
// job has it (pools removed), else CoinGecko's distribution figure (which counts pool vaults too).
export function top10Of(t) {
  if (t.top_holders?.length) return t.top_holders.slice(0, 10).reduce((s, h) => s + h.pct, 0)
  return t.info?.dist?.top10 ?? null
}

// t: a radar row from buildTokens(); info: parseTokenInfo() output or null; now: ms
export function tokenFlags(t, info, now) {
  const f = []
  const add = (id, level, text) => f.push({ id, level, text })
  if (info?.honeypot === true) add('honeypot', 'danger', 'Flagged as a honeypot: buyers may not be able to sell')
  if (info?.mint_authority === true) add('mint', 'danger', 'Mint authority is live: the supply can still be increased')
  if (info?.freeze_authority === true) add('freeze', 'danger', 'Freeze authority is live: holder accounts can be frozen')

  const liq = t.liq_usd
  if (liq != null && liq < 10_000) add('thin', 'danger', `Liquidity is only ${usd(liq)}: selling $500 costs about ${pct(exitLoss(500, liq))} of the value`)
  else if (liq != null && liq < 50_000) add('shallow', 'warn', `Liquidity is ${usd(liq)}: selling $2k costs about ${pct(exitLoss(2000, liq))} of the value`)
  if (t.vol24 && liq && t.vol24 / liq > 20) add('churn', 'warn', `24h volume is ${Math.round(t.vol24 / liq)}x the liquidity: hype spike or wash trading`)

  const top10 = t.top_holders?.length ? top10Of(t) : info?.dist?.top10
  const who = t.top_holders?.length ? 'The 10 largest holders (pools excluded)' : 'The 10 largest holders'
  if (top10 != null && top10 > 50) add('top10', 'danger', `${who} own ${top10.toFixed(1)}% of the supply`)
  else if (top10 != null && top10 > 30) add('top10', 'warn', `${who} own ${top10.toFixed(1)}% of the supply`)
  if (info?.dev_pct != null && info.dev_pct > 5) add('dev', 'warn', `The developer wallet still holds ${info.dev_pct.toFixed(1)}%`)
  if (info?.holders != null && info.holders < 100) add('holders', 'warn', `Only ${info.holders} holders`)
  if (info && info.gt_score != null && info.gt_score < 30) add('gtscore', 'warn', `GeckoTerminal trust score is ${Math.round(info.gt_score)}/100`)
  if (info && info.gt_score == null) add('gtscore', 'info', 'No GeckoTerminal trust score yet')

  if (t.overlap?.wallets >= 3) add('cluster', 'warn', `${t.overlap.wallets} of its top 20 holders are also top holders of ${t.overlap.linked.length} other radar tokens; together they hold ${t.overlap.pct.toFixed(1)}%`)
  if (t.buys24 >= 20 && t.sells24 === 0) add('nosells', 'danger', `${t.buys24} buys and 0 sells in 24h: selling may be blocked`)
  else if (t.sells24 >= 30 && t.sells24 > 3 * Math.max(t.buys24, 1)) add('selloff', 'warn', `Sells outnumber buys ${Math.round(t.sells24 / Math.max(t.buys24, 1))} to 1 over 24h`)
  if (t.chg1h != null && Math.abs(t.chg1h) >= 50) add('spike', 'warn', `Price moved ${t.chg1h > 0 ? '+' : ''}${Math.round(t.chg1h)}% in 1 hour`)

  const ageH = t.pool_created_at ? (now - Date.parse(t.pool_created_at)) / 3.6e6 : null
  if (ageH != null && ageH < 1) add('age', 'warn', `Pool is ${Math.max(1, Math.round(ageH * 60))} minutes old`)
  else if (ageH != null && ageH < 24) add('age', 'info', `Pool is ${Math.round(ageH)} hours old`)
  if (!t.cg_id && !info?.cg_id) add('unlisted', 'info', 'Not listed on CoinGecko yet: on-chain data only')
  if (!info) add('pending', 'info', 'Token details not loaded yet (next refresh)')
  return f
}

// Wallets that sit among the top 20 holders of at least 3 radar tokens at once (shared whales,
// often the same snipers, bundlers or market makers across a wave of launches). Sets t.overlap.
export function holderOverlap(tokens, minTokens = 3) {
  const byWallet = new Map()
  for (const t of tokens) for (const h of t.top_holders ?? []) {
    if (!byWallet.has(h.address)) byWallet.set(h.address, [])
    byWallet.get(h.address).push(t.address)
  }
  const wallets = [...byWallet].filter(([, ts]) => ts.length >= minTokens).map(([address, ts]) => ({ address, tokens: ts }))
  const shared = new Set(wallets.map((w) => w.address))
  for (const t of tokens) {
    const mine = (t.top_holders ?? []).filter((h) => shared.has(h.address))
    const linked = new Set(mine.flatMap((h) => byWallet.get(h.address)).filter((a) => a !== t.address))
    t.overlap = { wallets: mine.length, pct: mine.reduce((s, h) => s + h.pct, 0), linked: [...linked] }
  }
  return wallets.sort((a, b) => b.tokens.length - a.tokens.length)
}

export function riskScore(flags) {
  const score = Math.min(100, flags.reduce((s, x) => s + WEIGHT[x.level], 0))
  return { score, level: score >= 60 ? 'high' : score >= 25 ? 'medium' : 'low' }
}

// Share of value lost when selling a position worth v USD into a pool holding liq USD in total.
// shortcut: assumes a constant-product pool with half the liquidity on each side and no fee;
// concentrated-liquidity pools and bonding curves differ, upgrade with a per-DEX quote if it matters.
export function exitLoss(v, liq) {
  if (!liq || liq <= 0) return 1
  return v / (liq / 2 + v)
}

const pct = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%'

// Headline numbers for the radar page, from the rows the job just built.
export function summarize(tokens) {
  const withInfo = tokens.filter((t) => t.info)
  const share = (arr, pred) => (arr.length ? arr.filter(pred).length / arr.length : 0)
  const counts = {}
  for (const t of tokens) for (const f of t.flags) if (f.level !== 'info') counts[f.id] = (counts[f.id] ?? 0) + 1
  const topFlag = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? null
  const byDex = {}
  for (const t of tokens) {
    const d = (byDex[t.dex ?? 'unknown'] ??= { dex: t.dex ?? 'unknown', n: 0, high: 0, liq: 0 })
    d.n++
    d.liq += t.liq_usd ?? 0
    if (t.risk.level === 'high') d.high++
  }
  const liqs = tokens.map((t) => t.liq_usd ?? 0).sort((a, b) => a - b)
  return {
    tokens: tokens.length,
    high: tokens.filter((t) => t.risk.level === 'high').length,
    medium: tokens.filter((t) => t.risk.level === 'medium').length,
    flagged_share: share(tokens, (t) => t.flags.some((f) => f.level !== 'info')),
    mint_live_share: share(withInfo, (t) => t.info.mint_authority === true),
    top10_over_50_share: share(tokens.filter((t) => top10Of(t) != null), (t) => top10Of(t) > 50),
    thin_share: share(tokens, (t) => (t.liq_usd ?? 0) < 10_000),
    unlisted_share: share(tokens, (t) => !t.cg_id && !t.info?.cg_id),
    median_liq: liqs.length ? liqs[Math.floor(liqs.length / 2)] : null,
    vol24: tokens.reduce((s, t) => s + (t.vol24 ?? 0), 0),
    top_flag: topFlag ? { id: topFlag[0], count: topFlag[1] } : null,
    cluster_share: share(tokens.filter((t) => t.top_holders), (t) => t.overlap?.wallets >= 3),
    by_dex: Object.values(byDex).sort((a, b) => b.n - a.n),
  }
}

// Flags from the live chain read (see lib/solana.mjs), compared with what CoinGecko reported.
// mint: parseMint() output; conc: concentration() output; info: parseTokenInfo() output or null
export function chainFlags(mint, conc, info) {
  const f = []
  const add = (id, level, text) => f.push({ id, level, text })
  if (mint.mintAuthority) add('mint', 'danger', `Mint authority is live on chain: ${short(mint.mintAuthority)} can create new tokens`)
  if (mint.freezeAuthority) add('freeze', 'danger', `Freeze authority is live on chain: ${short(mint.freezeAuthority)} can freeze holder accounts`)
  for (const e of mint.extensions) {
    const rule = RISKY_EXTENSIONS[e.name]
    if (rule && rule.when(e.state)) add('ext-' + e.name, rule.level, rule.text(e.state))
  }
  if (conc) {
    if (conc.top10ExLp > 50) add('top10', 'danger', `On chain, the 10 largest non-pool owners hold ${conc.top10ExLp.toFixed(1)}%`)
    else if (conc.top10ExLp > 30) add('top10', 'warn', `On chain, the 10 largest non-pool owners hold ${conc.top10ExLp.toFixed(1)}%`)
  }
  if (info) {
    if (info.mint_authority != null && info.mint_authority !== !!mint.mintAuthority)
      add('mismatch-mint', 'warn', `CoinGecko data says mint authority is ${info.mint_authority ? 'live' : 'revoked'}, the chain says ${mint.mintAuthority ? 'live' : 'revoked'} (it changed since the last refresh)`)
    if (info.freeze_authority != null && info.freeze_authority !== !!mint.freezeAuthority)
      add('mismatch-freeze', 'warn', `CoinGecko data says freeze authority is ${info.freeze_authority ? 'live' : 'revoked'}, the chain says ${mint.freezeAuthority ? 'live' : 'revoked'}`)
  }
  return f
}

const short = (a) => a.slice(0, 4) + '…' + a.slice(-4)

// Token-2022 extensions that let someone other than the holder control the holder's tokens.
const RISKY_EXTENSIONS = {
  permanentDelegate: { level: 'danger', when: (s) => !!s?.delegate, text: (s) => `Permanent delegate ${short(s.delegate)} can move or burn anyone's tokens` },
  transferHook: { level: 'warn', when: (s) => !!s?.programId, text: (s) => `Every transfer runs program ${short(s.programId)}, which can block sells` },
  transferFeeConfig: {
    level: 'warn',
    when: (s) => (s?.newerTransferFee?.transferFeeBasisPoints ?? 0) > 0 || (s?.olderTransferFee?.transferFeeBasisPoints ?? 0) > 0,
    text: (s) => `Transfer fee of ${((s.newerTransferFee?.transferFeeBasisPoints ?? 0) / 100).toFixed(2)}% on every transfer`,
  },
  nonTransferable: { level: 'danger', when: () => true, text: () => 'Token is non-transferable' },
  defaultAccountState: { level: 'danger', when: (s) => s?.accountState === 'frozen', text: () => 'New holder accounts start frozen' },
  pausableConfig: { level: 'danger', when: (s) => !!s?.authority, text: (s) => `Transfers can be paused by ${short(s.authority)}` },
  mintCloseAuthority: { level: 'warn', when: (s) => !!s?.closeAuthority, text: (s) => `Mint can be closed by ${short(s.closeAuthority)}` },
}
