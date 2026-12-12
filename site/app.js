// Lowtide web app: a static page that reads data/radar.json (built by the data job from the
// CoinGecko API) and reads Solana mainnet live for the on-chain checks. Read-only throughout.
import { usd, exitLoss, chainFlags, riskScore, top10Of, span } from './lib/flags.mjs'
import { isAddress, verifyToken, walletHoldings, sellQuote } from './lib/solana.mjs'

const $view = document.getElementById('view')
const state = { radar: null, tab: 'all', risk: 'all', minLiq: 0, q: '', sort: 'vol24', dir: -1 }

// ---------- formatting (all external strings go through esc) ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const safeImg = (u) => (typeof u === 'string' && u.startsWith('https://') && !u.includes('missing') ? esc(u) : '')
const price = (v) => (v == null ? 'n/a' : '$' + (v >= 1 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v.toLocaleString('en-US', { maximumSignificantDigits: 4, maximumFractionDigits: 12 })))
const pctTxt = (v) => (v == null ? 'n/a' : `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}%</span>`)
const share = (x) => `${Math.round(x * 100)}%`
const compact = (n) => (n >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : n.toLocaleString('en-US'))
const ago = (iso) => {
  if (!iso) return 'n/a'
  const m = (Date.now() - Date.parse(iso)) / 60000
  return m < 60 ? `${Math.max(1, Math.round(m))}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`
}
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`
const tokImg = (t) => (safeImg(t.image) ? `<img src="${safeImg(t.image)}" alt="" loading="lazy">` : '<span class="tokimg"></span>')
const attribution = () => `<div class="attr"><span>Data powered by</span><a href="https://www.coingecko.com/en/api?utm_source=lowtide&utm_medium=referral" target="_blank" rel="noopener"><img src="assets/coingecko-api-logo-white.svg" alt="Coingecko API"></a><span>Powered by Coingecko API (on-chain data from GeckoTerminal).</span></div>`
const xIntent = (text, url) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`
// names the CoinGecko endpoints behind a panel, so the reader sees where each number comes from
const src = (endpoints) => `<p class="src">CoinGecko API: ${esc(endpoints)}</p>`
const flagList = (flags) => (flags.length ? `<ul class="flags">${flags.map((f) => `<li class="${f.level}">${esc(f.text)}</li>`).join('')}</ul>` : '<p class="ok">No flags: nothing in the data looks unusual.</p>')

async function loadRadar() {
  const r = await fetch('data/radar.json', { cache: 'no-cache' })
  if (!r.ok) throw new Error('radar data is not published yet')
  state.radar = await r.json()
  state.byMint = new Map(state.radar.tokens.map((t) => [t.address, t]))
  const u = state.radar.usage
  document.getElementById('updated').innerHTML = `CoinGecko data refreshed ${ago(state.radar.generated_at)} ago · about every 15 min${u ? ` · ${u.used.toLocaleString('en-US')} of ${u.limit.toLocaleString('en-US')} API calls used this month` : ''}`
}

// ---------- router ----------
async function route() {
  const [, page, arg] = location.hash.split('/')
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('on', a.dataset.nav === (page === 't' ? 'radar' : page || 'radar'))
  try {
    if (!state.radar) await loadRadar()
  } catch (e) {
    $view.innerHTML = `<p class="error">${esc(e.message)}</p>`
    return
  }
  window.scrollTo(0, 0)
  if (page === 't' && isAddress(arg)) return tokenView(arg)
  if (page === 'wallet') return walletView(isAddress(arg) ? arg : '')
  if (page === 'about') return aboutView()
  radarView()
}
addEventListener('hashchange', route)
route()
setInterval(async () => { if (!location.hash.startsWith('#/t/') && !location.hash.startsWith('#/wallet')) { await loadRadar().catch(() => {}); if (!location.hash || location.hash === '#/') renderTable() } }, 5 * 60e3)

// ---------- radar ----------
function radarView() {
  const s = state.radar.summary
  $view.innerHTML = `
    <h1>The long tail of Solana, with the risks spelled out</h1>
    <p class="lead report">${report(s)}</p>
    <p class="small muted">${s.tokens} long-tail Solana tokens from CoinGecko's on-chain data: pools between $5k and $3M of liquidity, new pools that already have real liquidity, and the trending pools. Together they traded ${usd(s.vol24)} in the last 24 hours; the median token has ${usd(s.median_liq)} of pool liquidity. Every token can be checked live on chain. <a class="share" href="${xIntent(reportText(s), location.origin + location.pathname)}" target="_blank" rel="noopener">Share this on X</a></p>
    <div class="grid cols4">
      <div class="card stat"><div class="big danger">${share(s.flagged_share)}</div><p>of radar tokens carry at least one red or amber flag. The most common: ${esc(FLAG_NAMES[s.top_flag?.id] ?? 'none')} (${s.top_flag?.count ?? 0} tokens).</p></div>
      <div class="card stat"><div class="big warn">${share(s.copycat_share ?? 0)}</div><p>share their ticker with another radar token (${s.copycat_groups ?? 0} tickers used more than once). Search by mint address, not by name.</p></div>
      <div class="card stat"><div class="big warn">${share(s.top10_over_50_share)}</div><p>of the tokens with holder data have 10 ordinary wallets (pools and program accounts excluded) holding more than half of the supply.</p></div>
      ${s.exit?.checked ? `<div class="card stat"><div class="big danger">${s.exit.lossy} of ${s.exit.checked}</div><p>lose more than 10% when $1,000 is sold through Jupiter right now; ${s.exit.dead} return nothing at all.</p></div>` : `<div class="card stat"><div class="big info">${share(s.unlisted_share)}</div><p>are not listed on CoinGecko yet. Only on-chain data covers them: this is the long tail.</p></div>`}
    </div>
    ${src('megafilter (by volume and by creation time), trending_pools, tokens/{address}/info, tokens/{address}/top_holders')}
    <div class="grid cols2" style="margin-top:14px">
      <div class="card"><h2>Liquidity on paper: a $1,000 sale, measured</h2>
        ${exitBlock(s.exit)}
        ${src('megafilter (pool liquidity), simple/price (SOL); Jupiter /swap/v1/quote')}
      </div>
      <div class="card"><h2>Launchpad survival: who still has liquidity later</h2>
        ${survivalBlock(s.survival)}
        ${src('megafilter?dexes={launchpad}&pool_created_hour_min=1&pool_created_hour_max=2, tokens/multi/{addresses}')}
      </div>
    </div>
    <div class="grid cols2" style="margin-top:14px">
      <div class="card"><h2>Copycat tickers: one name, many mints</h2>
        <p class="muted small" style="margin-top:-6px">Different tokens on the radar that use the same ticker, oldest pool first. A buyer who searches by name can land on any of them. Click one to list them all.</p>
        ${(s.copycats ?? []).length ? `<table class="small"><tbody id="twins">${s.copycats.slice(0, 6).map((g) => `<tr data-q="${esc(g.symbol)}"><td class="left"><b>${esc(g.symbol)}</b> ×${g.n}</td><td class="flagcell">${esc(g.names.slice(0, 2).join(' / '))}</td><td>${g.first_at && g.last_at ? (g.n === 2 ? `${span(Date.parse(g.last_at) - Date.parse(g.first_at))} apart` : `within ${span(Date.parse(g.last_at) - Date.parse(g.first_at))}`) : ''}</td><td>${usd(g.liq)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No ticker is used by two radar tokens right now.</p>'}
        ${src('megafilter + trending_pools: token symbol, name and pool creation time')}
      </div>
      <div class="card"><h2>Shared whales: the same wallets across many tokens</h2>
        <p class="muted small" style="margin-top:-6px">Ordinary wallets that hold at least 0.1% of three or more radar tokens at once (pools and program-owned accounts left out): the same sniper, bundler or market maker across a wave of launches.${s.cluster_share ? ` ${share(s.cluster_share)} of the tokens with holder data share 3 or more such holders with other radar tokens.` : ''} Click one to check what it holds.</p>
        ${(s.clusters ?? []).length ? `<table class="small"><tbody>${s.clusters.slice(0, 6).map((w) => `<tr><td class="left mono"><a href="#/wallet/${esc(w.address)}">${esc(short(w.address))}</a></td><td>${w.n} tokens</td><td class="flagcell">${esc(w.symbols.slice(0, 6).join(', '))}${w.n > 6 ? '…' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No ordinary wallet holds 0.1%+ of three or more radar tokens right now.</p>'}
        ${src('tokens/{address}/top_holders?holders=40')}
      </div>
    </div>
    <div class="controls">
      <div class="tabs" id="tabs">${[['all', 'All'], ['longtail', 'Long tail'], ['new', 'New with liquidity'], ['trending', 'Trending']].map(([k, l]) => `<button data-tab="${k}" class="${state.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select id="risk"><option value="all">Any risk</option><option value="low">Low risk</option><option value="medium">Medium risk</option><option value="high">High risk</option></select>
      <select id="minliq"><option value="0">Any liquidity</option><option value="10000">≥ $10k liquidity</option><option value="50000">≥ $50k liquidity</option><option value="250000">≥ $250k liquidity</option></select>
      <input type="text" id="q" placeholder="Search symbol, name or mint" value="${esc(state.q)}">
      <span class="muted small" id="count"></span>
    </div>
    <div class="tablewrap"><table><thead><tr>
      ${[['symbol', 'Token', 'left'], ['risk', 'Risk'], ['liq_usd', 'Liquidity'], ['vol24', 'Vol 24h'], ['chg1h', '1h'], ['chg24', '24h'], ['age', 'Age'], ['holders', 'Holders'], ['top10', 'Top 10'], ['gt', 'GT score'], ['flags', 'Flags', 'left']].map(([k, l, c]) => `<th data-sort="${k}" class="${c ?? ''}">${l}</th>`).join('')}
    </tr></thead><tbody id="rows"></tbody></table></div>
    ${attribution()}`
  document.getElementById('risk').value = state.risk
  document.getElementById('minliq').value = String(state.minLiq)
  document.getElementById('tabs').onclick = (e) => { const k = e.target.dataset.tab; if (k) { state.tab = k; radarView() } }
  document.getElementById('risk').onchange = (e) => { state.risk = e.target.value; renderTable() }
  document.getElementById('minliq').onchange = (e) => { state.minLiq = Number(e.target.value); renderTable() }
  document.getElementById('q').oninput = (e) => { state.q = e.target.value; renderTable() }
  for (const th of document.querySelectorAll('th[data-sort]')) th.onclick = () => { const k = th.dataset.sort; state.dir = state.sort === k ? -state.dir : -1; state.sort = k; renderTable() }
  document.getElementById('rows').onclick = (e) => { const tr = e.target.closest('tr[data-mint]'); if (tr) location.hash = `#/t/${tr.dataset.mint}` }
  const tw = document.getElementById('twins')
  if (tw) tw.onclick = (e) => { const tr = e.target.closest('tr[data-q]'); if (!tr) return; state.q = tr.dataset.q; state.tab = 'all'; radarView(); document.querySelector('.controls').scrollIntoView({ behavior: 'smooth' }) }
  renderTable()
}

// The radar's headline, rebuilt from every data refresh: the copycat finding first, then the flag shares.
function reportParts(s) {
  const g = s.copycats?.[0]
  const twins = s.copycat_share ? `${Math.round(s.copycat_share * s.tokens)} of ${s.tokens} long-tail Solana tokens (${share(s.copycat_share)}) share their ticker with another token on the radar` : ''
  const big = g ? `"${g.names[0]}" (${g.symbol}) exists ${g.n} times${g.first_at && g.last_at ? `, all launched within ${span(Date.parse(g.last_at) - Date.parse(g.first_at))}` : ''}` : ''
  const e = s.exit
  const exit = e?.checked >= 10 ? `${e.lossy} of ${e.checked} radar tokens lose more than 10% on a $1,000 sale through Jupiter` : ''
  const dead = exit && e.dead ? `for ${e.dead} of them nothing comes back at all, although CoinGecko's pool lists show ${usd(e.paper_liq)} of liquidity for them` : ''
  return { exit, dead, twins, big, flags: `${share(s.flagged_share)} carry at least one red or amber flag, and ${share(s.mint_live_share)} still have a live mint authority` }
}
function report(s) {
  const p = reportParts(s)
  return [
    p.exit && `Right now, <b>${esc(p.exit)}</b>${p.dead ? `; ${esc(p.dead)}` : ''}.`,
    p.twins && `${p.exit ? '' : 'Right now, '}<b>${esc(p.twins)}</b>: ${esc(p.big)}.`,
    `${esc(p.flags[0].toUpperCase() + p.flags.slice(1))}.`,
  ].filter(Boolean).join(' ')
}
function reportText(s) {
  const p = reportParts(s)
  const lead = p.exit ? `${p.exit}${p.dead ? `; ${p.dead}` : ''}.` : p.twins ? `${p.twins}. ${p.big}.` : `${p.flags[0].toUpperCase() + p.flags.slice(1)}.`
  return `${lead} Data by @coingecko_api, checked live on Solana:`
}

// Launchpad survival table: each cell is "alive of measured", or when the first cohort reaches that age.
const AGES = [['h1', '1–2 hours', 0], ['d1', '1 day', 23], ['d3', '3 days', 71], ['d7', '7 days', 167]]
function survivalBlock(sv) {
  if (!sv?.since) return '<p class="muted">The first launches are sampled with the next data refresh.</p>'
  const utc = (ms) => { const d = new Date(ms).toUTCString(); return `${d.slice(5, 11)} ${d.slice(17, 22)}` } // "13 Dec 20:40" (UTC)
  const ready = (h) => utc(Date.parse(sv.since) + h * 3.6e6)
  const cell = (c, h) => (c ? `<b class="${c.alive / c.n < 0.05 ? 'bad' : c.alive / c.n < 0.2 ? 'amber' : 'ok'}">${share(c.alive / c.n)}</b><br><span class="muted">${c.alive}/${c.n}</span>` : `<span class="muted" title="first result ${ready(h)} UTC">from<br>${ready(h).slice(0, 6)}</span>`)
  const grad = (c) => (c?.grad_known ? `${share(c.graduated / c.grad_known)}<br><span class="muted">${c.graduated}/${c.grad_known}</span>` : 'n/a')
  return `<table class="small surv"><thead><tr><th class="left">Launchpad</th>${AGES.map(([, l]) => `<th>${l}</th>`).join('')}<th>Graduated</th></tr></thead><tbody>
    ${sv.lps.map((x) => `<tr><td class="left"><b>${esc(x.name)}</b><br><span class="muted">${x.n} tokens</span></td>${AGES.map(([k, , h]) => `<td>${cell(x.checks[k], h)}</td>`).join('')}<td>${grad(x.checks.h1)}</td></tr>`).join('')}
  </tbody></table>
  <p class="muted small">Share of sampled launches with real liquidity (at least ${usd(sv.real_liq)} across their pools and ${usd(sv.real_vol)} traded in 24 hours) at each age; "Graduated": left the launchpad's bonding curve by the 1–2 hour check. Times in UTC. Followed since ${utc(Date.parse(sv.since))} UTC: every ${sv.every_h} hours Lowtide stores up to ${sv.sample} of each launchpad's newest launches while they are 1–2 hours old and re-checks the same mints later; a token CoinGecko no longer returns counts as dead. The table is only as old as that window.</p>`
}
function exitBlock(e) {
  if (!e?.checked) return '<p class="muted">The first $1,000 sale checks arrive with the next data refresh.</p>'
  const rows = e.worst.map((w) => { const t = state.byMint.get(w.address); const x = t?.exit; return `<tr><td class="left"><a href="#/t/${esc(w.address)}">${esc(w.symbol)}</a></td><td>${usd(w.liq)}</td><td class="bad">${x?.route ? `${usd(x.out)} back` : 'no route'}</td><td class="muted">${x ? esc(x.at.slice(11, 16)) + ' UTC' : ''}</td></tr>` }).join('')
  return `<p class="muted small" style="margin-top:-6px">Every hour the data job asks Jupiter, Solana's main swap router, for a quote that sells $1,000 of each radar token into SOL (quote only, nothing is signed). Last checks: ${e.checked} tokens. ${e.lossy} lose more than 10%; ${e.no_route} have no route at all.</p>
  ${rows ? `<table class="small"><thead><tr><th class="left">Token</th><th>CoinGecko liquidity</th><th>$1,000 sale</th><th>Checked</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="ok">Every token checked returned something for $1,000.</p>'}`
}

const SORT = {
  symbol: (t) => (t.symbol ?? '').toLowerCase(), risk: (t) => t.risk.score, liq_usd: (t) => t.liq_usd ?? 0, vol24: (t) => t.vol24 ?? 0,
  chg1h: (t) => t.chg1h ?? 0, chg24: (t) => t.chg24 ?? 0, age: (t) => -(Date.parse(t.pool_created_at) || 0), holders: (t) => t.info?.holders ?? -1,
  top10: (t) => top10Of(t) ?? -1, gt: (t) => t.info?.gt_score ?? -1, flags: (t) => t.flags.filter((f) => f.level !== 'info').length,
}

function renderTable() {
  const rows = document.getElementById('rows')
  if (!rows) return
  const q = state.q.trim().toLowerCase()
  const list = state.radar.tokens
    .filter((t) => state.tab === 'all' || t.sources.includes(state.tab))
    .filter((t) => state.risk === 'all' || t.risk.level === state.risk)
    .filter((t) => (t.liq_usd ?? 0) >= state.minLiq)
    .filter((t) => !q || [t.symbol, t.name, t.address].some((x) => (x ?? '').toLowerCase().includes(q)))
    .sort((a, b) => { const x = SORT[state.sort](a), y = SORT[state.sort](b); return (x > y ? 1 : x < y ? -1 : 0) * state.dir })
  document.getElementById('count').textContent = `${list.length} tokens`
  rows.innerHTML = list.map((t) => {
    const loud = t.flags.filter((f) => f.level !== 'info')
    return `<tr data-mint="${esc(t.address)}">
      <td class="left"><div class="tok">${tokImg(t)}<div><b>${esc(t.symbol)}</b>${t.tokenized ? STOCK : ''}<small>${esc(t.name)}</small></div></div></td>
      <td><span class="badge ${t.risk.level}">${t.risk.level} ${t.risk.score}</span></td>
      <td>${usd(t.liq_usd)}<span class="tier ${t.tier}">${t.tier}</span></td>
      <td>${usd(t.vol24)}</td><td>${pctTxt(t.chg1h)}</td><td>${pctTxt(t.chg24)}</td>
      <td>${ago(t.pool_created_at)}</td>
      <td>${t.info?.holders?.toLocaleString('en-US') ?? '<span class="muted">n/a</span>'}</td>
      <td>${top10Of(t) != null ? top10Of(t).toFixed(0) + '%' : '<span class="muted">n/a</span>'}</td>
      <td>${t.info?.gt_score != null ? Math.round(t.info.gt_score) : '<span class="muted">n/a</span>'}</td>
      <td class="flagcell">${loud.slice(0, 2).map((f) => `<span class="dot ${f.level}"></span>${esc(FLAG_NAMES[f.id] ?? f.id)}`).join(' &nbsp; ')}${loud.length > 2 ? ` &nbsp;+${loud.length - 2}` : ''}${loud.length ? '' : t.tokenized ? BYDESIGN : '<span class="ok">clean</span>'}</td>
    </tr>`
  }).join('') || '<tr><td colspan="11" class="left muted">No tokens match these filters.</td></tr>'
}

const FLAG_NAMES = {
  honeypot: 'honeypot', mint: 'mint authority live', freeze: 'freeze authority live', thin: 'thin liquidity', shallow: 'shallow liquidity',
  churn: 'volume far above liquidity', cluster: 'shared whales', top10: 'concentrated holders', dev: 'developer holds a lot', holders: 'few holders', gtscore: 'low trust score',
  nosells: 'no sells', exit: '$1k sale fails', copycat: 'copied ticker', selloff: 'heavy selling', spike: 'price spike', age: 'very new pool', unlisted: 'not on CoinGecko', pending: 'details pending',
}

// ---------- token page ----------
async function tokenView(mint) {
  const t = state.byMint.get(mint)
  if (!t) return offRadarView(mint)
  const i = t.info
  const links = [
    `<a href="https://www.geckoterminal.com/solana/pools/${esc(t.pool)}" target="_blank" rel="noopener">Pool on GeckoTerminal</a>`,
    i?.cg_id || t.cg_id ? `<a href="https://www.coingecko.com/en/coins/${esc(i?.cg_id ?? t.cg_id)}" target="_blank" rel="noopener">CoinGecko page</a>` : '',
    `<a href="https://solscan.io/token/${esc(mint)}" target="_blank" rel="noopener">Solscan</a>`,
    `<a class="share" href="${xIntent(tokenText(t), location.href)}" target="_blank" rel="noopener">Share on X</a>`,
  ].join('')
  $view.innerHTML = `
    <p><a href="#/">← Radar</a></p>
    <div class="head">${safeImg(t.image) ? `<img src="${safeImg(t.image)}" alt="">` : ''}
      <div><h1>${esc(t.symbol)} <span class="muted" style="font-weight:400">${esc(t.name)}</span></h1>
      <div class="mono muted">${esc(mint)} · ${esc(t.pool_name)} on ${esc(t.dex)}</div></div>
      <span class="badge ${t.risk.level}" style="font-size:15px">${t.risk.level} risk · ${t.risk.score}/100</span>${t.tokenized ? STOCK : ''}
      <div class="links">${links}</div></div>
    <div class="kpis">
      ${kpi('Price', price(t.price_usd))}${kpi('Liquidity', `${usd(t.liq_usd)} <span class="tier ${t.tier}" style="display:inline">${t.tier}</span>`)}
      ${kpi('Volume 24h', usd(t.vol24))}${kpi('FDV', usd(t.fdv_usd))}${kpi('Change 1h / 24h', `${pctTxt(t.chg1h)} / ${pctTxt(t.chg24)}`)}
      ${kpi('Buys / sells 24h', `${compact(t.buys24)} / ${compact(t.sells24)}`)}
      ${kpi('Holders', i?.holders?.toLocaleString('en-US') ?? 'n/a')}${kpi('GeckoTerminal score', i?.gt_score != null ? Math.round(i.gt_score) + '/100' : 'n/a')}
    </div>
    <div class="grid cols2">
      <div class="card chart span2"><h2>Price, last 7 days (hourly, deepest pool)</h2><div id="chart" class="muted small">Loading chart…</div><div class="readout" id="readout"></div>${src('pools/{pool}/ohlcv/hour?limit=168')}</div>
      <div class="card"><h2>Flags from CoinGecko data</h2>${flagList(t.flags)}${src('megafilter / trending_pools (market), tokens/{address}/info (authorities, holders, trust score), top_holders')}</div>
      <div class="card verify" id="verify"><h2>Verify on chain</h2>
        <p class="muted small">Reads Solana mainnet now, from your browser: the mint account (authorities, supply, Token-2022 extensions) and the 20 largest token accounts with their owners. Pool vaults (CoinGecko's pool addresses and the Raydium and Meteora pool authorities) and other program-owned accounts are left out of the concentration.</p>
        <button class="primary" id="vbtn">Verify on chain</button><div id="vout"></div></div>
      <div class="card"><h2>Exit liquidity: what selling would cost</h2>
        <p class="muted small">Estimated share of value lost to price impact when selling into the token's pools (constant-product estimate on ${usd(t.liq_usd)} of liquidity).</p>
        <label>Position size, USD <input type="number" id="pos" value="1000" min="1" step="100"></label>
        <p id="posout" style="font-size:18px"></p>
        <div id="jup" class="jup small muted">Asking Jupiter for a live sell quote…</div>
        <table><tbody>${[100, 1000, 10000, 50000].map((v) => `<tr><td class="left">Sell ${usd(v)}</td><td>${lossCell(v, t.liq_usd)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Who holds it</h2>${holdersBlock(i, t)}${src('tokens/{address}/info, tokens/{address}/top_holders?holders=40')}</div>
    </div>
    ${attribution()}`
  const pos = document.getElementById('pos')
  const upd = () => { const v = Number(pos.value) || 0; const l = exitLoss(v, t.liq_usd); document.getElementById('posout').innerHTML = `Selling ${usd(v)} costs about <b class="${l > 0.1 ? 'bad' : l > 0.02 ? 'amber' : 'ok'}">${(l * 100).toFixed(l < 0.1 ? 2 : 1)}%</b> (${usd(v * l)}).` }
  let timer
  pos.oninput = () => { upd(); clearTimeout(timer); timer = setTimeout(() => liveQuote(t, Number(pos.value) || 0), 700) }
  upd()
  liveQuote(t, 1000)
  document.getElementById('vbtn').onclick = () => runVerify(t)
  drawChart(mint)
}

// A shared link can outlive the token's place on the radar: the live checks still work without CoinGecko data.
function offRadarView(mint) {
  const t = { address: mint, symbol: short(mint), pools: [], info: null, top_holders: null, price_usd: null, liq_usd: null, tokenized: false }
  $view.innerHTML = `<p><a href="#/">← Radar</a></p>
    <h1 class="mono" style="font-size:20px">${esc(mint)}</h1>
    <p class="lead">This token is not on the current radar: its pools left the $5k–$3M liquidity band, stopped trading, or never entered it. The live checks below still read Solana and Jupiter now. <a href="https://solscan.io/token/${esc(mint)}" target="_blank" rel="noopener">Solscan</a> · <a href="https://www.geckoterminal.com/solana/tokens/${esc(mint)}" target="_blank" rel="noopener">GeckoTerminal</a></p>
    <div class="grid cols2">
      <div class="card verify" id="verify"><h2>Verify on chain</h2><button class="primary" id="vbtn">Verify on chain</button><div id="vout"></div></div>
      <div class="card"><h2>Can it be sold right now?</h2><div id="jup" class="jup small muted">Asking Jupiter for a live sell quote…</div></div>
    </div>`
  document.getElementById('vbtn').onclick = () => runVerify(t)
  liveQuote(t, 1000)
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const tokenText = (t) => {
  const loud = t.flags.filter((f) => f.level !== 'info').slice(0, 2).map((f) => f.text.split(/[:;.]/)[0])
  return `$${t.symbol} (${t.name}) on Solana: ${t.risk.level} risk, ${t.risk.score}/100.${loud.length ? ' ' + loud.join('. ') + '.' : ' No red or amber flags.'} Checked with Lowtide, data by @coingecko_api:`
}

// Real sell quote through Jupiter, next to the constant-product estimate (read-only, no swap).
async function liveQuote(t, v) {
  const box = document.getElementById('jup')
  if (!box || v <= 0) return
  box.innerHTML = `Asking Jupiter for a live sell quote of ${usd(v)}…`
  try {
    const q = await sellQuote(t.address, v, t.price_usd)
    if (!document.body.contains(box)) return
    const when = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    if (q.ok) box.innerHTML = `<b>Live quote from Jupiter, ${when}:</b> selling ${usd(v)} returns <b class="${q.loss > 0.1 ? 'bad' : q.loss > 0.02 ? 'amber' : 'ok'}">${usd(q.out)}</b> in SOL, ${(q.loss * 100).toFixed(q.loss < 0.1 ? 2 : 1)}% less${q.via.length ? ` (route: ${esc(q.via.join(', '))})` : ''}.${t.liq_usd != null ? " The estimate above uses CoinGecko's pool liquidity." : ''}`
    else if (q.reason === 'no route') box.innerHTML = `<b class="bad">Jupiter finds no route to sell this token right now (${when})</b>${q.liq != null ? `: it counts ${usd(q.liq)} of liquidity` : ''}${q.chg24 != null && q.chg24 <= -90 ? `, price ${Math.round(q.chg24)}% in 24h` : ''}${t.liq_usd != null ? `. CoinGecko's pool data from ${ago(state.radar.generated_at)} ago shows ${usd(t.liq_usd)}; when the two disagree, the sell route is what counts` : ''}.`
    else box.textContent = `No live quote from Jupiter: ${q.reason}.`
  } catch (e) { if (document.body.contains(box)) box.textContent = `No live quote from Jupiter: ${e.message}.` }
}
const verdict = (flags) => {
  const loud = flags.filter((f) => f.level !== 'info').length, notes = flags.length - loud
  return [loud ? plural(loud, 'flag') : 'clean', notes ? plural(notes, 'context note') : ''].filter(Boolean).join(' · ')
}
const BYDESIGN = '<span class="muted">issuer powers by design (tokenized stock)</span>'
const STOCK = ' <span class="badge stock" title="Regulated tokenized stock: issuer powers are by design">tokenized stock</span>'
const kpi = (label, val) => `<div class="kpi"><span>${label}</span><b>${val}</b></div>`
const lossCell = (v, liq) => { const l = exitLoss(v, liq); return `<span class="${l > 0.1 ? 'bad' : l > 0.02 ? 'amber' : 'ok'}">−${(l * 100).toFixed(l < 0.1 ? 2 : 1)}% (${usd(v * l)})</span>` }

function holdersBlock(i, t) {
  if (!i) return '<p class="muted">Holder data arrives with the next refresh.</p>'
  const d = i.dist
  const seg = d ? [['Top 10', d.top10, '#f87171'], ['11–20', d.t11_20, '#fbbf24'], ['21–40', d.t21_40, '#7dd3fc'], ['Everyone else', d.rest, '#2dd4bf']] : []
  const gt = i.gt_details ? Object.entries(i.gt_details) : []
  return `${d ? `<div class="bar" style="height:18px">${seg.map(([, v, c]) => `<span style="width:${v}%;background:${c}"></span>`).join('')}</div>
    <p class="small">${seg.map(([l, v, c]) => `<span class="dot" style="background:${c}"></span>${l}: ${v?.toFixed(1)}%`).join(' &nbsp; ')}<br><span class="muted">CoinGecko's holder distribution, pool vaults included.</span></p>` : '<p class="muted">No holder distribution from CoinGecko (n/a).</p>'}
    ${t.top_holders?.length ? `<p class="small">Top 10 holders, pools and program accounts removed: <b>${top10Of(t).toFixed(1)}%</b>${t.overlap?.wallets ? ` · <span class="amber">${t.overlap.wallets} of the top 20 also sit in ${t.overlap.linked.length} other radar tokens</span>` : ''}</p>` : ''}
    <p class="small muted">${i.holders?.toLocaleString('en-US') ?? 'Unknown number of'} holders · developer wallet holds ${i.dev_pct != null ? i.dev_pct.toFixed(2) + '%' : 'n/a'} · mint authority ${i.mint_authority ? '<b class="bad">live</b>' : i.mint_authority === false ? 'revoked' : 'unknown'} · freeze authority ${i.freeze_authority ? '<b class="bad">live</b>' : i.freeze_authority === false ? 'revoked' : 'unknown'}</p>
    ${gt.length ? `<h2 style="margin-top:14px">GeckoTerminal score parts</h2><div class="dexbars">${gt.map(([k, v]) => `<span>${esc(k)}</span><div class="bar"><span style="width:${v}%;background:var(--accent)"></span></div><span class="muted">${Math.round(v)}/100</span>`).join('')}</div>` : ''}`
}

async function drawChart(mint) {
  const box = document.getElementById('chart')
  const r = await fetch(`data/c/${mint}.json`, { cache: 'no-cache' }).catch(() => null)
  if (!r?.ok) { box.textContent = 'The chart for this token is fetched within the hour (the data job refreshes 30 charts per run).'; return }
  const c = (await r.json()).candles
  if (c.length < 2) { box.textContent = 'Not enough trading history yet.'; return }
  const W = 1100, H = 240, VH = 46, pad = 4
  // shortcut: the y-axis spans the 2nd-98th percentile of closes, so one bad print does not flatten the line;
  // points outside are clamped to the edge. Switch to a log scale if real 100x moves need to show.
  const closes = c.map((x) => x[4]), sorted = [...closes].sort((a, b) => a - b), vmax = Math.max(...c.map((x) => x[5])) || 1
  const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.ceil(sorted.length * 0.98) - 1]
  const X = (k) => pad + (k / (c.length - 1)) * (W - 2 * pad)
  const Y = (v) => pad + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * (H - VH - 2 * pad - 10)
  const line = closes.map((v, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)},${Y(v).toFixed(1)}`).join('')
  const up = closes.at(-1) >= closes[0]
  const col = up ? '#4ade80' : '#f87171'
  const bw = Math.max(1, (W - 2 * pad) / c.length - 1)
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hourly price chart">
    <path d="${line}L${X(c.length - 1)},${H - VH - 10}L${X(0)},${H - VH - 10}Z" fill="${col}" opacity=".08"/>
    <path d="${line}" fill="none" stroke="${col}" stroke-width="2"/>
    ${c.map((x, k) => `<rect x="${(X(k) - bw / 2).toFixed(1)}" y="${(H - (x[5] / vmax) * VH).toFixed(1)}" width="${bw.toFixed(1)}" height="${((x[5] / vmax) * VH).toFixed(1)}" fill="#7dd3fc" opacity=".35"/>`).join('')}
    <text x="${W - 6}" y="16" text-anchor="end" fill="#8ba6b0" font-size="12">${price(hi)}</text>
    <text x="${W - 6}" y="${H - VH - 14}" text-anchor="end" fill="#8ba6b0" font-size="12">${price(lo)}</text>
    <line id="cursor" x1="0" x2="0" y1="0" y2="${H}" stroke="#e3eef2" stroke-opacity=".3" visibility="hidden"/></svg>`
  const svg = box.querySelector('svg'), cur = svg.querySelector('#cursor'), out = document.getElementById('readout')
  const first = closes[0], last = closes.at(-1)
  out.innerHTML = `${c.length < 24 ? `Only ${c.length} hourly candles: the pool is young · ` : ''}${c.length < 24 ? 'change' : '7-day change'} ${pctTxt(((last - first) / first) * 100)} · range ${price(lo)} to ${price(hi)} · hover the chart for each hour`
  svg.onmousemove = (e) => {
    const b = svg.getBoundingClientRect()
    const k = Math.max(0, Math.min(c.length - 1, Math.round((((e.clientX - b.left) / b.width) * W - pad) / ((W - 2 * pad) / (c.length - 1)))))
    cur.setAttribute('x1', X(k)); cur.setAttribute('x2', X(k)); cur.setAttribute('visibility', 'visible')
    out.textContent = `${new Date(c[k][0] * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · close ${price(c[k][4])} · volume ${usd(c[k][5])}`
  }
}

async function runVerify(t) {
  const btn = document.getElementById('vbtn'), out = document.getElementById('vout')
  btn.disabled = true
  btn.textContent = 'Reading Solana mainnet…'
  try {
    const { mint, conc, concError, epoch, slot, hosts } = await verifyToken(t.address, t.pools)
    const i = t.info
    const flags = chainFlags(mint, conc, i, { epoch, tokenized: t.tokenized })
    const yes = (b) => (b ? '<b class="bad">live</b>' : '<span class="ok">revoked</span>')
    const cg = (v) => (v == null ? '<span class="muted">unknown</span>' : yes(v))
    const exts = mint.extensions.map((e) => e.name)
    out.innerHTML = `<table style="margin-top:12px"><thead><tr><th>Check</th><th>CoinGecko data</th><th>Chain, now</th></tr></thead><tbody>
      <tr><td>Mint authority</td><td>${cg(i?.mint_authority)}</td><td>${yes(mint.mintAuthority)}</td></tr>
      <tr><td>Freeze authority</td><td>${cg(i?.freeze_authority)}</td><td>${yes(mint.freezeAuthority)}</td></tr>
      <tr><td>Token program</td><td class="muted">n/a</td><td>${mint.program}${exts.length ? `<br><span class="small muted">extensions: ${esc(exts.join(', '))}</span>` : ''}</td></tr>
      <tr><td>Supply</td><td class="muted">n/a</td><td>${(Number(mint.supply) / 10 ** mint.decimals).toLocaleString('en-US', { maximumFractionDigits: 0 })}</td></tr>
      <tr><td>Top 10 holders<br><span class="small muted">pools and program accounts excluded</span></td><td>${top10Of(t) != null ? top10Of(t).toFixed(1) + '%' : '<span class="muted">n/a</span>'}</td><td>${conc ? `${conc.top10ExLp.toFixed(1)}%<br><span class="small muted">${conc.top10.toFixed(1)}% with them; pool vaults hold ${conc.poolPct.toFixed(1)}%, other program accounts ${conc.programPct.toFixed(1)}%</span>` : `<span class="amber">${esc(concError)}</span>`}</td></tr>
    </tbody></table>
    ${conc ? `<details style="margin-top:8px"><summary class="small">Largest owners on chain</summary><table class="small"><tbody>${conc.rows.slice(0, 10).map((r) => `<tr><td class="mono"><a href="https://solscan.io/account/${esc(r.owner)}" target="_blank" rel="noopener">${esc(short(r.owner))}</a>${r.isPool ? ' <span class="badge low">pool</span>' : r.isProgram ? ' <span class="badge low">program</span>' : ''}</td><td>${r.pct.toFixed(2)}%</td><td class="muted">${r.accounts} account${r.accounts > 1 ? 's' : ''}</td></tr>`).join('')}</tbody></table></details>` : ''}
    <h2 style="margin-top:14px">Chain verdict: <span class="badge ${riskScore(flags).level}">${verdict(flags)}</span></h2>
    ${flagList(flags)}
    <p class="small muted">Read at slot ${slot?.toLocaleString('en-US') ?? 'n/a'} through ${esc(hosts.join(' and '))} (public RPC nodes, tried in order when one refuses).</p>`
    btn.textContent = 'Verify again'
  } catch (e) {
    out.innerHTML = `<p class="error">${esc(e.message)}</p>`
    btn.textContent = 'Try again'
  }
  btn.disabled = false
}

// ---------- wallet ----------
function walletView(addr) {
  const provider = window.phantom?.solana ?? window.solflare ?? window.backpack ?? window.solana
  $view.innerHTML = `
    <h1>Check my wallet</h1>
    <p class="lead">Finds the radar tokens a Solana wallet holds, reading the wallet's token accounts live from mainnet, and puts each one next to its flags and its exit liquidity. Connecting only shares your public address: no signature, no transaction.</p>
    <div class="card"><div class="walletform">
      <input type="text" id="addr" placeholder="Paste a Solana wallet address" value="${esc(addr)}" spellcheck="false">
      <button class="primary" id="check">Check</button>
      ${provider ? '<button class="ghost" id="connect">Connect wallet</button>' : '<span class="muted small">No wallet extension found: paste an address.</span>'}
    </div></div>
    <div id="wout" style="margin-top:14px"></div>`
  const go = () => {
    const a = document.getElementById('addr').value.trim()
    if (!isAddress(a)) { document.getElementById('wout').innerHTML = '<p class="error">That is not a Solana address (base58, 32 bytes).</p>'; return }
    if (location.hash !== `#/wallet/${a}`) history.replaceState(null, '', `#/wallet/${a}`)
    runWallet(a)
  }
  document.getElementById('check').onclick = go
  document.getElementById('addr').onkeydown = (e) => { if (e.key === 'Enter') go() }
  const c = document.getElementById('connect')
  if (c) c.onclick = async () => {
    try {
      const res = await provider.connect()
      document.getElementById('addr').value = (res?.publicKey ?? provider.publicKey).toString()
      go()
    } catch (e) { document.getElementById('wout').innerHTML = `<p class="error">${esc(e.message ?? 'The wallet refused the connection')}</p>` }
  }
  if (addr) runWallet(addr)
}

async function runWallet(addr) {
  const out = document.getElementById('wout')
  const btn = document.getElementById('check')
  btn.disabled = true
  out.innerHTML = `<p class="muted">Reading ${state.radar.tokens.length * 2} possible token accounts of ${esc(short(addr))} on Solana mainnet…</p>`
  try {
    const { found, sol, checked, hosts } = await walletHoldings(addr, state.radar.tokens)
    const rows = found.map((h) => {
      const t = h.token, value = h.amount * (t.price_usd ?? 0)
      return { t, amount: h.amount, value, loss: exitLoss(value, t.liq_usd), poolShare: t.liq_usd ? value / t.liq_usd : null }
    }).sort((a, b) => b.value - a.value)
    const dust = rows.filter((r) => r.value < 1).length
    rows.splice(0, rows.length, ...rows.filter((r) => r.value >= 1))
    const total = rows.reduce((s, r) => s + r.value, 0)
    const risky = rows.filter((r) => r.t.risk.level === 'high')
    const stuck = rows.filter((r) => r.loss > 0.05)
    out.innerHTML = `<div class="grid cols4">
        <div class="card stat"><div class="big">${rows.length}</div><p>of the ${checked} radar tokens are in this wallet with $1 or more, worth ${usd(total)} at CoinGecko prices${dust ? ` (plus ${dust} dust balances under $1, hidden)` : ''}. SOL balance: ${sol.toLocaleString('en-US', { maximumFractionDigits: 3 })} SOL.</p></div>
        <div class="card stat"><div class="big danger">${risky.length}</div><p>holdings are rated high risk${risky.length ? `, worth ${usd(risky.reduce((s, r) => s + r.value, 0))}` : ''}.</p></div>
        <div class="card stat"><div class="big warn">${stuck.length}</div><p>positions would lose more than 5% to price impact if sold at once.</p></div>
      </div>
      ${rows.length ? `<div class="tablewrap holdings" style="margin-top:14px"><table><thead><tr><th>Token</th><th>Amount</th><th>Value</th><th>Risk</th><th>Selling it all costs</th><th>Share of pool</th><th>Main flags</th></tr></thead><tbody>
        ${rows.map((r) => `<tr data-mint="${esc(r.t.address)}"><td><div class="tok">${tokImg(r.t)}<div><b>${esc(r.t.symbol)}</b>${r.t.tokenized ? STOCK : ''}<small>${esc(r.t.name)}</small></div></div></td>
          <td>${r.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td><td>${usd(r.value)}</td>
          <td><span class="badge ${r.t.risk.level}">${r.t.risk.level} ${r.t.risk.score}</span></td>
          <td>${lossCell(r.value, r.t.liq_usd)}</td><td>${r.poolShare != null ? (r.poolShare * 100).toFixed(2) + '%' : 'n/a'}</td>
          <td class="flagcell">${r.t.flags.filter((f) => f.level !== 'info').slice(0, 2).map((f) => `<span class="dot ${f.level}"></span>${esc(f.text)}`).join('<br>') || (r.t.tokenized ? BYDESIGN : '<span class="ok">clean</span>')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted" style="margin-top:14px">None of the current radar tokens are in this wallet.</p>'}
      ${attribution()}
      <p class="small muted">Checked through the wallet's associated token accounts (classic SPL Token and Token-2022) on ${esc(hosts.join(' and '))}. Values use CoinGecko on-chain prices from the last data refresh.</p>`
    const tb = out.querySelector('tbody')
    if (tb) tb.onclick = (e) => { const tr = e.target.closest('tr[data-mint]'); if (tr) location.hash = `#/t/${tr.dataset.mint}` }
  } catch (e) {
    out.innerHTML = `<p class="error">${esc(e.message)}</p>`
  }
  btn.disabled = false
}

// ---------- about ----------
function aboutView() {
  const r = state.radar
  const dexMax = Math.max(...r.summary.by_dex.map((d) => d.n))
  $view.innerHTML = `<h1>How Lowtide works</h1>
  <div class="grid cols2 about">
    <div class="card"><h2>Data</h2><dl>
      <dt>CoinGecko API, about every 15 minutes</dt><dd>A GitHub Actions job calls the CoinGecko on-chain API with a secret key: the megafilter for long-tail pools ($5k–$3M liquidity, FDV under $50M) sorted by volume and by creation time, the trending pools, token info (GeckoTerminal trust score, holders, authorities, honeypot check), the top 40 holders of each token and hourly OHLCV. It writes static JSON that this page reads. The key never reaches the browser.</dd>
      <dt>Solana mainnet, live from your browser</dt><dd>"Verify on chain" reads the mint account and the largest token accounts through public RPC nodes. "Check my wallet" derives the wallet's associated token accounts for every radar token and reads them in batches.</dd>
      <dt>This refresh</dt><dd>${r.tokens.length} tokens, ${r.calls_this_run} API calls, generated ${esc(new Date(r.generated_at).toUTCString())}.${r.errors.length ? ` Errors: ${esc(r.errors.join('; '))}` : ''}</dd>
    </dl></div>
    <div class="card"><h2>Flags</h2><dl>
      <dt><span class="dot danger"></span>Red (30 points)</dt><dd>Live mint or freeze authority, honeypot, liquidity under $10k, 20+ buys with zero sells, top 10 holders over 50% (pools and program accounts excluded); on chain also a permanent delegate, frozen-by-default accounts or a pausable token.</dd>
      <dt><span class="dot warn"></span>Amber (10 points)</dt><dd>Liquidity under $50k, 24h volume over 20× liquidity, top 10 over 30%, 3+ top-20 holders (ordinary wallets with 0.1% or more) shared with other radar tokens, developer over 5%, under 100 holders, GeckoTerminal score under 30, sells 3× buys, a ±50% hour, a pool under 1 hour old, transfer fees or hooks.</dd>
      <dt>Risk score</dt><dd>The points add up to 100 at most: 60+ is high, 25–59 medium, below 25 low. Blue flags are context and add nothing.</dd>
      <dt>Tokenized stocks</dt><dd>Regulated tokenized stocks (CoinGecko category "Tokenized Stocks", or a "- Backpack Securities" name) keep mint, freeze, pause and permanent-delegate powers and issuer custody on purpose. Lowtide shows those facts as grey context and leaves these tokens out of the high-risk count; market flags such as thin liquidity still apply.</dd>
      <dt>Copycat tickers</dt><dd>Different mints on the radar that use the same ticker (case and a leading "$" ignored). Every copy after the oldest pool gets an amber flag; the oldest gets a grey note. Pool creation time stands in for launch time.</dd>
      <dt>Exit liquidity</dt><dd>The cost of selling into the pools, estimated as a constant-product pool with half of the liquidity on each side: loss = value / (liquidity / 2 + value). The token page also asks Jupiter for a real sell quote at that moment.</dd>
      <dt>The $1,000 sale</dt><dd>Every hour the data job sizes $1,000 of each token at CoinGecko's price, asks Jupiter for a quote into SOL and values the answer at CoinGecko's SOL price. No route is a red flag; a loss of 25% or more is red, 10–25% amber. Checks older than 6 hours are ignored.</dd>
      <dt>Launchpad survival</dt><dd>Every 3 hours: up to 100 of the newest launches on Pump.fun, Raydium LaunchLab, Meteora DBC and Bags while they are 1–2 hours old (megafilter by DEX and pool age), re-checked after 1, 3 and 7 days with tokens/multi. Real liquidity means $10k or more across the token's pools and $1k or more traded in 24 hours. The sample is fixed at launch because CoinGecko's index drops dead pools over time.</dd>
    </dl></div>
    <div class="card"><h2>Where the risk sits, by DEX</h2>
      <div class="dexbars">${r.summary.by_dex.slice(0, 8).map((d) => `<span>${esc(d.dex)}</span><div class="bar"><span style="width:${(d.high / dexMax) * 100}%;background:var(--danger)"></span><span style="width:${((d.n - d.high) / dexMax) * 100}%;background:var(--accent);opacity:.55"></span></div><span class="muted">${d.n} tokens · ${share(d.high / d.n)} high risk</span>`).join('')}</div>
      ${src('megafilter + trending_pools: the DEX of each token\'s deepest pool')}
    </div>
  </div>${attribution()}`
}
