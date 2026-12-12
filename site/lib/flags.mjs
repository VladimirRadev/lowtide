// Plain risk and liquidity rules. Shared by the data job (CoinGecko data) and the browser (live chain data).
// Every flag is one readable sentence built from a number the user can check.

import { onCurve } from './solana.mjs'

export const WEIGHT = { danger: 30, warn: 10, info: 0 }

// Regulated tokenized stocks (xStocks, Backpack Securities) keep issuer powers on purpose: shown as context, not risk.
export const isTokenizedStock = (t, info) =>
  (info?.categories ?? []).some((c) => /tokeni[sz]ed stocks?/i.test(c)) || / - Backpack Securities$/.test(t?.name ?? '')
const BY_DESIGN = 'by design for a regulated tokenized stock'

export const usd = (v) =>
  v == null ? 'n/a' : '$' + (v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : v.toFixed(v >= 1 ? 0 : 2))

export function liquidityTier(liq) {
  if (liq == null) return 'unknown'
  return liq < 10_000 ? 'thin' : liq < 50_000 ? 'shallow' : liq < 250_000 ? 'medium' : 'deep'
}

// Share of supply held by the 10 largest ordinary wallets (pools and program accounts removed), from the
// top-holder list. null until the job has that list: CoinGecko's distribution figure counts pools too.
export function top10Of(t) {
  return t.top_holders?.length ? t.top_holders.slice(0, 10).reduce((s, h) => s + h.pct, 0) : null
}

// t: a radar row from buildTokens(); info: parseTokenInfo() output or null; now: ms
export function tokenFlags(t, info, now) {
  const f = []
  const add = (id, level, text) => f.push({ id, level, text })
  const stock = isTokenizedStock(t, info)
  if (info?.honeypot === true) add('honeypot', 'danger', 'Flagged as a honeypot: buyers may not be able to sell')
  if (info?.mint_authority === true) stock ? add('mint', 'info', `Mint authority is live: ${BY_DESIGN} (the issuer mints and redeems)`) : add('mint', 'danger', 'Mint authority is live: the supply can still be increased')
  if (info?.freeze_authority === true) stock ? add('freeze', 'info', `Freeze authority is live: ${BY_DESIGN}`) : add('freeze', 'danger', 'Freeze authority is live: holder accounts can be frozen')

  const liq = t.liq_usd
  if (liq != null && liq < 10_000) add('thin', 'danger', `Liquidity is only ${usd(liq)}: selling $500 costs about ${pct(exitLoss(500, liq))} of the value`)
  else if (liq != null && liq < 50_000) add('shallow', 'warn', `Liquidity is ${usd(liq)}: selling $2k costs about ${pct(exitLoss(2000, liq))} of the value`)
  const ex = freshExit(t, now)
  const hhmm = ex && ex.at.slice(11, 16) + ' UTC'
  const listed = liq ? `, although CoinGecko lists ${usd(liq)} of liquidity` : ''
  if (ex && !ex.route) add('exit', 'danger', `Jupiter found no route to sell $1,000 of it at ${hhmm}${listed}`)
  else if (ex && ex.out < 1) add('exit', 'danger', `Selling $1,000 through Jupiter returned less than $1 at ${hhmm}${listed}: the pool has been emptied`)
  else if (ex && ex.loss >= 0.1) add('exit', ex.loss >= 0.25 ? 'danger' : 'warn', `Selling $1,000 through Jupiter returned ${usd(ex.out)} at ${hhmm}: ${pct(ex.loss)} less`)
  if (t.vol24 && liq && t.vol24 / liq > 20) add('churn', 'warn', `24h volume is ${Math.round(t.vol24 / liq)}x the liquidity: hype spike or wash trading`)

  const top10 = top10Of(t)
  const who = 'The 10 largest holders (pools and program accounts excluded)'
  if (top10 != null && top10 > 30 && stock) add('top10', 'info', `${who} own ${top10.toFixed(1)}%: ${BY_DESIGN} (issuer and custody accounts)`)
  else if (top10 != null && top10 > 50) add('top10', 'danger', `${who} own ${top10.toFixed(1)}% of the supply`)
  else if (top10 != null && top10 > 30) add('top10', 'warn', `${who} own ${top10.toFixed(1)}% of the supply`)
  else if (top10 == null && info?.dist?.top10 > 30) add('top10', 'info', `CoinGecko's top-10 share, pools included: ${info.dist.top10.toFixed(1)}% (the pools-excluded figure comes with the next holder refresh)`)
  if (info?.dev_pct != null && info.dev_pct > 5) add('dev', 'warn', `The developer wallet still holds ${info.dev_pct.toFixed(1)}%`)
  if (info?.holders != null && info.holders < 100) add('holders', 'warn', `Only ${info.holders} holders`)
  if (info && info.gt_score != null && info.gt_score < 30) add('gtscore', 'warn', `GeckoTerminal trust score is ${Math.round(info.gt_score)}/100`)
  if (info && info.gt_score == null) add('gtscore', 'info', 'No GeckoTerminal trust score yet')

  const shared = `${t.overlap?.wallets} of its top 20 holders are also top holders of ${t.overlap?.linked.length} other radar tokens; together they hold ${t.overlap?.pct.toFixed(1)}%`
  if (t.overlap?.wallets >= 3) stock ? add('cluster', 'info', `${shared}: ${BY_DESIGN} (shared custody accounts)`) : add('cluster', 'warn', shared)
  if (t.buys24 >= 20 && t.sells24 === 0) add('nosells', 'danger', `${t.buys24} buys and 0 sells in 24h: selling may be blocked`)
  else if (t.sells24 >= 30 && t.sells24 > 3 * Math.max(t.buys24, 1)) add('selloff', 'warn', `Sells outnumber buys ${Math.round(t.sells24 / Math.max(t.buys24, 1))} to 1 over 24h`)
  if (t.chg1h != null && Math.abs(t.chg1h) >= 50) add('spike', 'warn', `Price moved ${t.chg1h > 0 ? '+' : ''}${Math.round(t.chg1h)}% in 1 hour`)

  const ageH = t.pool_created_at ? (now - Date.parse(t.pool_created_at)) / 3.6e6 : null
  if (ageH != null && ageH < 1) add('age', 'warn', `Pool is ${Math.max(1, Math.round(ageH * 60))} minutes old`)
  else if (ageH != null && ageH < 24) add('age', 'info', `Pool is ${Math.round(ageH)} hours old`)
  const tw = t.twins
  const gap = Date.parse(t.pool_created_at) - Date.parse(tw?.first_at)
  if (tw?.rank > 0) add('copycat', 'warn', `${plural(tw.n, 'other radar token')} use${tw.n === 1 ? 's' : ''} the ticker ${t.symbol}; the oldest pool among them opened ${gap >= 0 ? span(gap) + ' earlier' : 'first'} (mint ${short(tw.first)}). Check the mint address, not the name`)
  else if (tw) add('copycat', 'info', `Oldest of ${tw.n + 1} radar tokens with the ticker ${t.symbol}: ${plural(tw.n, 'later token')} use${tw.n === 1 ? 's' : ''} the same ticker`)
  if (!t.cg_id && !info?.cg_id) add('unlisted', 'info', 'Not listed on CoinGecko yet: on-chain data only')
  if (!info) add('pending', 'info', 'Token details not loaded yet (next refresh)')
  return f
}

// Wallets that sit among the top 20 holders of at least 3 radar tokens at once (shared whales,
// often the same snipers, bundlers or market makers across a wave of launches). Sets t.overlap.
// Only ordinary wallets (on the ed25519 curve) holding at least 0.1% count: program accounts such as pump.fun
// vaults and dust holders sit in every launch and say nothing about who owns it.
export function holderOverlap(tokens, minTokens = 3) {
  const real = (t) => (t.top_holders ?? []).filter((h) => h.pct >= 0.1 && onCurve(h.address))
  const byWallet = new Map()
  for (const t of tokens) for (const h of real(t)) {
    if (!byWallet.has(h.address)) byWallet.set(h.address, [])
    byWallet.get(h.address).push(t.address)
  }
  const wallets = [...byWallet].filter(([, ts]) => ts.length >= minTokens).map(([address, ts]) => ({ address, tokens: ts }))
  const shared = new Set(wallets.map((w) => w.address))
  for (const t of tokens) {
    const mine = real(t).filter((h) => shared.has(h.address))
    const linked = new Set(mine.flatMap((h) => byWallet.get(h.address)).filter((a) => a !== t.address))
    t.overlap = { wallets: mine.length, pct: mine.reduce((s, h) => s + h.pct, 0), linked: [...linked] }
  }
  return wallets.sort((a, b) => b.tokens.length - a.tokens.length)
}

// Copycat tickers: different mints on the radar that use the same ticker (case and a leading "$" ignored),
// the usual sign of a ticker being re-launched to catch buyers who search by name. Sets t.twins on every
// member (rank 0 = oldest pool) and returns the groups, biggest first, each ordered from oldest to newest pool.
export function tickerTwins(tokens) {
  const by = new Map()
  for (const t of tokens) {
    const k = (t.symbol ?? '').trim().replace(/^\$/, '').toLowerCase()
    if (k) by.set(k, [...(by.get(k) ?? []), t])
  }
  const at = (t) => Date.parse(t.pool_created_at) || Infinity
  const groups = [...by.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => at(a) - at(b)))
  for (const t of tokens) t.twins = null
  for (const g of groups) g.forEach((t, rank) => { t.twins = { n: g.length - 1, rank, first: g[0].address, first_at: g[0].pool_created_at } })
  return groups.sort((a, b) => b.length - a.length || b.reduce((s, t) => s + (t.liq_usd ?? 0), 0) - a.reduce((s, t) => s + (t.liq_usd ?? 0), 0))
}

export function riskScore(flags) {
  const score = Math.min(100, flags.reduce((s, x) => s + WEIGHT[x.level], 0))
  return { score, level: score >= 60 ? 'high' : score >= 25 ? 'medium' : 'low' }
}

// The data job's $1,000 sell quote from Jupiter (q: the /swap/v1/quote answer, solUsd: CoinGecko's SOL price).
// "No route" is a result; any other error (rate limit, outage) is not a measurement and gives null.
const NO_ROUTE = /^(NO_ROUTES_FOUND|COULD_NOT_FIND_ANY_ROUTE|TOKEN_NOT_TRADABLE)$/
export function exitCheck(q, usdIn, solUsd, at) {
  if (q?.outAmount) {
    const out = (Number(q.outAmount) / 1e9) * solUsd // SOL has 9 decimals
    return { at, usd: usdIn, route: true, out, loss: Math.max(0, 1 - out / usdIn), via: [...new Set((q.routePlan ?? []).map((r) => r.swapInfo?.label).filter(Boolean))].slice(0, 3) }
  }
  if (NO_ROUTE.test(q?.errorCode ?? '')) return { at, usd: usdIn, route: false, reason: q.errorCode }
  return null
}
// a sale checked more than 6 hours ago no longer describes the token
const freshExit = (t, now) => (t.exit && now - Date.parse(t.exit.at) < 6 * 3.6e6 ? t.exit : null)

// Share of value lost when selling a position worth v USD into a pool holding liq USD in total.
// shortcut: assumes a constant-product pool with half the liquidity on each side and no fee;
// concentrated-liquidity pools and bonding curves differ, upgrade with a per-DEX quote if it matters.
export function exitLoss(v, liq) {
  if (!liq || liq <= 0) return 1
  return v / (liq / 2 + v)
}

const pct = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%'
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
// a time span in plain words: "40 minutes", "5 hours", "3 days"
export const span = (ms) => { const m = Math.max(0, ms) / 60000; return m < 120 ? plural(Math.round(m), 'minute') : m < 2880 ? plural(Math.round(m / 60), 'hour') : plural(Math.round(m / 1440), 'day') }

// Headline numbers for the radar page, from the rows the job just built.
export function summarize(tokens, now = Date.now()) {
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
    if (t.risk.level === 'high' && !t.tokenized) d.high++
  }
  const liqs = tokens.map((t) => t.liq_usd ?? 0).sort((a, b) => a - b)
  const checked = tokens.filter((t) => freshExit(t, now))
  // nothing comes back: no route at all, or a route that returns under $1 (the pool was emptied)
  const dead = checked.filter((t) => !t.exit.route || t.exit.out < 1).sort((a, b) => (b.liq_usd ?? 0) - (a.liq_usd ?? 0))
  return {
    tokens: tokens.length,
    high: tokens.filter((t) => t.risk.level === 'high' && !t.tokenized).length,
    medium: tokens.filter((t) => t.risk.level === 'medium' && !t.tokenized).length,
    tokenized: tokens.filter((t) => t.tokenized).length,
    flagged_share: share(tokens, (t) => t.flags.some((f) => f.level !== 'info')),
    mint_live_share: share(withInfo.filter((t) => !t.tokenized), (t) => t.info.mint_authority === true),
    top10_over_50_share: share(tokens.filter((t) => top10Of(t) != null), (t) => top10Of(t) > 50),
    thin_share: share(tokens, (t) => (t.liq_usd ?? 0) < 10_000),
    unlisted_share: share(tokens, (t) => !t.cg_id && !t.info?.cg_id),
    median_liq: liqs.length ? liqs[Math.floor(liqs.length / 2)] : null,
    vol24: tokens.reduce((s, t) => s + (t.vol24 ?? 0), 0),
    top_flag: topFlag ? { id: topFlag[0], count: topFlag[1] } : null,
    cluster_share: share(tokens.filter((t) => t.top_holders), (t) => t.overlap?.wallets >= 3),
    copycat_share: share(tokens, (t) => t.twins),
    by_dex: Object.values(byDex).sort((a, b) => b.n - a.n),
    exit: {
      checked: checked.length,
      lossy: checked.filter((t) => !t.exit.route || t.exit.loss >= 0.1).length,
      no_route: checked.filter((t) => !t.exit.route).length,
      dead: dead.length,
      paper_liq: dead.reduce((s, t) => s + (t.liq_usd ?? 0), 0),
      vol24: dead.reduce((s, t) => s + (t.vol24 ?? 0), 0),
      worst: dead.slice(0, 5).map((t) => ({ symbol: t.symbol, address: t.address, liq: t.liq_usd })),
    },
  }
}

// Flags from the live chain read (see lib/solana.mjs), compared with what CoinGecko reported.
// mint: parseMint() output; conc: concentration() output; info: parseTokenInfo() output or null;
// epoch: current epoch (picks the active transfer fee); tokenized: issuer powers are context, not risk
export function chainFlags(mint, conc, info, { epoch = null, tokenized = false } = {}) {
  const f = []
  const add = (id, level, text) => f.push({ id, level, text })
  const issuer = (id, level, text) => (tokenized ? add(id, 'info', `${text}: ${BY_DESIGN}`) : add(id, level, text))
  if (mint.mintAuthority) issuer('mint', 'danger', `Mint authority is live on chain: ${short(mint.mintAuthority)} can create new tokens`)
  if (mint.freezeAuthority) issuer('freeze', 'danger', `Freeze authority is live on chain: ${short(mint.freezeAuthority)} can freeze holder accounts`)
  for (const e of mint.extensions) {
    const rule = RISKY_EXTENSIONS[e.name]
    if (!rule || !rule.when(e.state, epoch)) continue
    ;(rule.issuer ? issuer : add)('ext-' + e.name, rule.level, rule.text(e.state, epoch))
  }
  if (conc) {
    const text = `On chain, the 10 largest owners (pools and program accounts excluded) hold ${conc.top10ExLp.toFixed(1)}%`
    if (conc.top10ExLp > 30 && tokenized) add('top10', 'info', `${text}: ${BY_DESIGN}`)
    else if (conc.top10ExLp > 50) add('top10', 'danger', text)
    else if (conc.top10ExLp > 30) add('top10', 'warn', text)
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

// Token-2022 transfer fee in force: the newer fee applies from its epoch on, the older one before it.
const activeFeeBps = (s, epoch) =>
  (epoch != null && s?.newerTransferFee && epoch < s.newerTransferFee.epoch ? s.olderTransferFee : s?.newerTransferFee)?.transferFeeBasisPoints ?? 0

// Token-2022 extensions that let someone other than the holder control the holder's tokens.
// issuer: true marks powers a regulated tokenized-stock issuer keeps on purpose.
const RISKY_EXTENSIONS = {
  permanentDelegate: { level: 'danger', issuer: true, when: (s) => !!s?.delegate, text: (s) => `Permanent delegate ${short(s.delegate)} can move or burn anyone's tokens` },
  transferHook: { level: 'warn', issuer: true, when: (s) => !!s?.programId, text: (s) => `Every transfer runs program ${short(s.programId)}, which can block sells` },
  transferFeeConfig: {
    level: 'warn',
    when: (s, epoch) => activeFeeBps(s, epoch) > 0,
    text: (s, epoch) => `Transfer fee of ${(activeFeeBps(s, epoch) / 100).toFixed(2)}% on every transfer`,
  },
  nonTransferable: { level: 'danger', when: () => true, text: () => 'Token is non-transferable' },
  defaultAccountState: { level: 'danger', issuer: true, when: (s) => s?.accountState === 'frozen', text: () => 'New holder accounts start frozen' },
  pausableConfig: { level: 'danger', issuer: true, when: (s) => !!s?.authority, text: (s) => `Transfers can be paused by ${short(s.authority)}` },
  mintCloseAuthority: { level: 'warn', issuer: true, when: (s) => !!s?.closeAuthority, text: (s) => `Mint can be closed by ${short(s.closeAuthority)}` },
}

