# Lowtide

**The long tail of Solana, with the risks spelled out: CoinGecko on-chain data turned into plain flags, checked live against the chain.**

*The refresh stopped on 31 December 2026, when the CoinGecko plan of the hackathon ended. The live app shows the last data.*

**[Live app](https://vladimirradev.github.io/lowtide/)** · **[Demo video (2:53, 14 Dec data)](https://youtu.be/VMVlJvIHOOU)** · [X post](https://x.com/VladimirRadev07/status/2128576866587922752) · Long Tail hackathon (Superteam Earn × CoinGecko API), track **Analytics, Data & Media**

> **What the radar measured on 14 Dec 2026 (data of 06:25 UTC).** Jupiter was asked what selling $1,000 of each radar token returns: 41 of 95 tokens lose more than 10%, and for 21 nothing comes back at all (no route, or under $1), although CoinGecko's pool lists still show $1.16M of liquidity and $48.1M of 24-hour volume for those 21. Launchpad survival, followed since 12 Dec 2026 21:52 UTC: of the launches sampled at 1–2 hours old, the share with at least $10k of liquidity and $1k traded a day later was 2 of 399 on Pump.fun, 1 of 136 on Raydium LaunchLab, 1 of 281 on Meteora DBC and 0 of 34 on Bags; on Meteora DBC 542 of 717 launches (76%) had already graduated from the bonding curve at 1–2 hours old, yet only 22 of the 717 had real liquidity at that age. The live page rebuilds these numbers from every data refresh.
>
> **What the radar showed on 9 Dec 2026.** In the data of 19:51 UTC, 40 of 101 long-tail Solana tokens (40%) shared their ticker with another token on the radar, and the ticker "McAfee" existed 9 times, all launched within 11 minutes; 86% of the tokens carried at least one red or amber flag. In the data of 19:35 UTC, a "bonkcoin" with the ticker "bonk", whose pool was 2.5 hours old, sat next to the real BONK mint (DezX…B263). Two of the six most traded radar tokens that evening (GTA 7 VII and Clownflare) had no sell route on Jupiter at all, while the radar's CoinGecko snapshot listed $147k to $193k of pool liquidity for them. The live page rebuilds these sentences from every data refresh.

Lowtide is for people who look at small Solana tokens before they buy, and for people who already hold some. About every 15 minutes it pulls the long tail of Solana from the CoinGecko API (pools with $5k to $3M of liquidity, new pools that already have real liquidity, and the trending pools), and answers four questions for each token in plain sentences:

1. **Is this the token I think it is?** Copycat tickers: how many other radar tokens use the same ticker, and which pool came first.
2. **Can I get out?** Liquidity, what selling $100, $1k, $10k or $50k would cost in price impact, and a **measured $1,000 sale**: every hour the data job asks Jupiter what selling $1,000 of each token returns, so pools that were emptied while the lists still show liquidity stand out.
3. **Who holds it?** Top-10 concentration with pools and other program-owned accounts removed, the developer's share, the number of holders, and **shared whales**: ordinary wallets that hold 0.1% or more of three or more radar tokens at once.
4. **What can the issuer still do?** Mint and freeze authority, honeypot signals, and, read live from the chain, Token-2022 powers such as a permanent delegate or a pause switch.

A fifth view follows tokens over time: **launchpad survival**. Every 3 hours Lowtide stores a sample of the newest launches on Pump.fun, Raydium LaunchLab, Meteora DBC and Bags while they are 1 to 2 hours old, and checks the same mints again after 1, 3 and 7 days: how many still have real liquidity, and how many "graduated" from the bonding curve.

It is read-only: no swaps, no transactions, no signatures, no LLM. Every panel names the CoinGecko endpoint behind it, and every finding can be shared on X with one click.

| Radar | Token flags |
|---|---|
| ![Radar](docs/screenshots/1-radar.png) | ![Token flags](docs/screenshots/2-token-flags.png) |
| **Verify on chain** | **Check my wallet** |
| ![Verify on chain](docs/screenshots/3-verify-on-chain.png) | ![Wallet check](docs/screenshots/4-wallet-check.png) |

## What you can do

- **The headline.** Two sentences at the top, rebuilt from each refresh: how many tokens share a ticker with another, the biggest copycat group and how fast it appeared, the share of flagged tokens and of live mint authorities. "Share this on X" posts them with the link.
- **Liquidity on paper: a $1,000 sale, measured.** Every hour the data job sizes $1,000 of each radar token at CoinGecko's price and asks Jupiter for a quote that sells it into SOL (a quote, never a swap). The radar shows how many tokens lose more than 10%, how many return nothing at all (no route, or under $1 back), and how much liquidity CoinGecko's pool lists still show for those. Each token gets a red or amber flag with the time of the check.
- **Launchpad survival.** A table per launchpad: the share of sampled launches with real liquidity ($10k or more across their pools and $1k or more traded in 24 hours) at 1 to 2 hours, 1 day, 3 days and 7 days, and the share that graduated from the bonding curve. Each cell shows the counts; an age the first sample has not reached yet shows the date it will.
- **Copycat tickers.** The tickers used by more than one radar token, with the number of copies, how close together their pools opened and their combined liquidity. One click lists them all. Every copy after the oldest pool gets an amber flag that names the oldest mint.
- **Radar.** One table of about 100 long-tail tokens with a risk score, liquidity tier, 24h volume, 1h and 24h change, pool age, holders, top-10 share, GeckoTerminal trust score and the main flags. Filter by list (long tail, new with liquidity, trending), risk, liquidity and name; sort by any column. Above the table: headline shares (how many tokens carry flags, share a ticker, are concentrated, are not listed on CoinGecko yet), the copycat tickers and the **shared whales** table.
- **Token page.** Price, liquidity, volume, FDV, buys and sells, holders and trust score; a 7-day hourly price chart of the deepest pool; every flag as a sentence with its number; an exit-liquidity calculator next to a **live Jupiter sell quote** (what selling the position returns right now, or "no route" when the liquidity is gone); the holder distribution and the GeckoTerminal score parts; a "Share on X" link with the token's verdict.
- **Verify on chain.** One click reads Solana mainnet from the browser and puts the chain's answer next to CoinGecko's: mint authority, freeze authority, token program and Token-2022 extensions, supply, and the top-10 owners with pool vaults removed. Disagreements become flags.
- **Check my wallet.** Paste an address or connect Phantom, Solflare or Backpack (only the public address is read). Lowtide finds which radar tokens the wallet holds, values them at CoinGecko prices, and shows each one's risk, its flags and what selling the whole position would cost.

## How Coingecko API is used

All market and token data comes from the CoinGecko API (Analyst plan, on-chain endpoints, network `solana`). A GitHub Actions job (`scripts/collect.mjs`) calls it about every 15 minutes with the key stored as an Actions secret, computes the flags and publishes static JSON with the site. The key never reaches the browser.

| Endpoint | What Lowtide takes from it | How often |
|---|---|---|
| `GET /onchain/pools/megafilter` (sorted by 24h volume, 3 pages) | The long-tail universe: Solana pools with $5k–$3M reserve, FDV under $50M, 24h volume over $5k | every run |
| `GET /onchain/pools/megafilter` (sorted by creation time, 2 pages) | "New with liquidity": the newest pools that already hold $5k+ and trade | every run |
| `GET /onchain/networks/solana/trending_pools?duration=24h` | The trending list | every run |
| `GET /onchain/networks/solana/tokens/{address}/info` | GeckoTerminal trust score and its parts, holder count and distribution, mint and freeze authority, honeypot status, developer holding, CoinGecko listing | each token every 2 h |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=40` | The 20 largest holders that are ordinary wallets (pools, pool authorities and program-owned accounts removed): the top-10 share and the shared-whale analysis | each token every 3 h |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=168` | The 7-day hourly chart of the token's deepest pool | each token every 1 h |
| `GET /simple/price?ids=solana&vs_currencies=usd` | SOL in USD, to value the Jupiter sale quote | every run |
| `GET /onchain/pools/megafilter?dexes={launchpad}&pool_created_hour_min=1&pool_created_hour_max=2&sort=pool_created_at_desc` (up to 5 pages) | Launchpad survival: the newest launches of Pump.fun (`pump-fun`), Raydium LaunchLab, Meteora DBC and Bags while they are 1 to 2 hours old | each launchpad every 3 h |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` (30 mints a call) | Launchpad survival checks: `total_reserve_in_usd`, 24h volume and `launchpad_details` (graduated or not) of the same mints at 1-2 hours, 1 day, 3 days and 7 days | when a checkpoint falls due |
| `GET /key` | API calls used this month, shown in the header | every run |

The pools come with `include=base_token,quote_token,dex`, so one call gives prices, reserves, volumes, price changes, buy and sell counts and token names. Pools are grouped per token; the deepest pool describes the token and the liquidity of all its listed pools is added up. Data is attributed under every dataset ("Data powered by Coingecko API", with the official logo linking to coingecko.com/en/api).

### Call budget

The Analyst key allows 500,000 calls per month and 500 per minute, until 31 Dec 2026. Each run caps the number of requests it starts:

| Per run | Calls |
|---|---|
| Lists (5 megafilter pages + trending) + `/key` | 7 |
| SOL price (`simple/price`) for the $1,000 sale check | 1 |
| Token info, refreshed after 2 h, at most | 40 |
| Top holders, refreshed after 3 h, at most | 20 |
| Hourly OHLCV, refreshed after 1 h, at most | 30 |
| Launchpad survival (samples every 3 h, checkpoint re-checks), at most | 60 |
| **Requests per run, first attempts** | **158** |

- Retries can add calls: a request answered with 429, a 5xx error or an empty or broken body is tried up to two more times. It needs every request to fail twice in every run to triple the use; when the API is down the lists fail first and the run stops after at most 6 × 3 = 18 calls.
- Without retries: 158 × 96 runs a day = **15,168 calls a day** at most. The Jupiter quotes are not CoinGecko calls.
- Measured with the survival cohort and the sale check running: 28,886 calls used at 12 Dec 21:46 UTC and 40,070 at 14 Dec 06:25 UTC, so 8,220 a day. At the cap in every run, use by 31 Dec stays under **309,000 (62% of the 500,000)**: 40,070 plus 17.7 days × 15,168.
- GitHub started the 15-minute cron only 2 to 3 times a day on this repository (4 to 9 Dec), so since 9 Dec each run starts the next one itself: the workflow's last job waits 14 minutes and dispatches the workflow again (one run active, at most one pending). The cron only restarts that chain if it ever stops, and the chain stops by itself after 31 Dec, when the hackathon key ends. Each run reuses the token details and charts the previous run published (it reads them back from the live site), so nothing is fetched twice within its refresh time.

## How Solana is used

Lowtide reads Solana mainnet directly from the browser through public JSON-RPC nodes, with no key and no backend.

- **Verify on chain** sends `getAccountInfo` (jsonParsed) for the mint: mint authority, freeze authority, supply, decimals, token program (SPL Token or Token-2022) and every Token-2022 extension. Extensions that give someone power over holders' tokens are flagged: permanent delegate, pausable, default-frozen accounts, non-transferable, transfer fee, transfer hook, mint close authority. It then sends `getTokenLargestAccounts` and `getMultipleAccounts` to find the owner of each of the 20 largest token accounts, adds up accounts per owner, and leaves out pool vaults (owners equal to the token's pool addresses from CoinGecko, or to the Raydium and Meteora DAMM v2 pool authorities) and other program-owned accounts (owners off the ed25519 curve). The result is compared with CoinGecko's figures line by line, and `getEpochInfo` picks the transfer fee in force. For regulated tokenized stocks the issuer's powers (mint, freeze, pause, permanent delegate) are shown as context, not as risk.
- **Live sell quote** (token page): the browser asks Jupiter's keyless API for the token's price and decimals, then for a quote that sells the position into SOL (`/swap/v1/quote`, read-only, nothing is signed). It shows what the sale returns now through real Solana pools and routes, next to the constant-product estimate from CoinGecko's liquidity, which concentrated-liquidity pools and bonding curves do not follow. "No route" means Jupiter finds no pool or route that buys the token at that moment.
- **The $1,000 sale check** (data job, every hour per token): the same Jupiter quote, sized at $1,000 with CoinGecko's price and decimals and valued at CoinGecko's SOL price. It runs on GitHub Actions one quote about every 1.1 seconds (the keyless API answered HTTP 429 to 10 quotes sent back to back, and all 60 at that pace on 12 Dec 2026). The result goes into each token's flags and the radar's "Liquidity on paper" panel.
- **Check my wallet** connects an injected Solana wallet (Phantom, Solflare, Backpack) only to read its public key, or takes a pasted address. Free public RPCs refuse `getTokenAccountsByOwner`, so Lowtide derives the wallet's associated token account for every radar token itself (program-derived address: SHA-256 plus the ed25519 off-curve check, for both token programs) and reads them with `getMultipleAccounts` in batches of 10, plus `getBalance` for SOL.
- RPC endpoints (measured with a browser `Origin` header on 9 Dec 2026), each call tried on the next node when one refuses, rate-limits or stays silent for 8 seconds: account reads go to `solana-rpc.publicnode.com`, then `solana-rpc.web.helium.io`, then `solana-mainnet.gateway.tatum.io`; `getTokenLargestAccounts` goes to Helium's node, then Tatum's (publicnode refuses it, Tatum allows 5 keyless calls a minute). The page names the nodes that answered. `api.mainnet-beta.solana.com` answers 403 to every request that carries a browser `Origin` header, so it cannot be used from a web page.

## Run it locally

Requires Node 22.9 or newer (for `--env-file-if-exists`). There are no npm dependencies.

No key? `git clone https://github.com/VladimirRadev/lowtide.git && cd lowtide && npm run serve` opens the app at http://localhost:8080/lowtide/ with the data the live site published last (the local server fetches `data/` from GitHub Pages while `site/data/` is empty). With a key:

```bash
git clone https://github.com/VladimirRadev/lowtide.git && cd lowtide
cp .env.example .env            # put your CoinGecko API key in .env
npm test                        # unit tests on saved API and RPC responses (no network)
npm run collect                 # calls the CoinGecko API, writes site/data/ (about 80-100 calls)
npm run serve                   # http://localhost:8080/lowtide/ (same sub-path as GitHub Pages)
```

`npm run collect` a few times fills the holder data faster (20 tokens per run). The browser features (verify, wallet check) need internet access to the public RPC nodes.

## Deploy your own (GitHub Pages)

1. Push the repository to GitHub (public repositories get free Actions minutes).
2. Settings → Secrets and variables → Actions → New repository secret: `COINGECKO_API_KEY`.
3. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
4. Actions → `radar` → Run workflow. It then refreshes about every 15 minutes (each run dispatches the next one): tests, collects data, publishes `site/` to `https://<user>.github.io/<repo>/`.

## The flags

| Level | Points | Rules |
|---|---|---|
| Red | 30 | Jupiter has no route for a $1,000 sale, or it returns under $1 or loses 25% or more (checked in the last 6 hours); live mint or freeze authority; honeypot; liquidity under $10k; 20+ buys and no sell in 24h; top-10 holders over 50% (pools and program accounts removed). On chain also: permanent delegate, pausable, frozen by default, non-transferable. |
| Amber | 10 | A $1,000 sale through Jupiter loses 10% to 25%; another radar token with an older pool uses the same ticker (copycat); liquidity under $50k; 24h volume over 20× liquidity; top-10 over 30%; developer wallet over 5%; under 100 holders; trust score under 30; 3 or more top-20 holders (ordinary wallets with 0.1% or more) shared with other radar tokens; sells 3× buys; ±50% in an hour; pool under 1 hour old; transfer fee or hook. |
| Blue | 0 | Context: the oldest of several tokens with one ticker, pool under 24 hours old, not listed on CoinGecko, no trust score yet, details pending; CoinGecko's top-10 share with pools included (shown only until the pools-excluded figure arrives); for tokenized stocks, the issuer's powers and custody concentration. |

**Tokenized stocks** (CoinGecko category "Tokenized Stocks", or a name ending in "- Backpack Securities") keep mint, freeze, pause and permanent-delegate powers and issuer custody by design. Lowtide shows these facts in grey and leaves these tokens out of the high-risk count; market flags such as thin liquidity still apply.

The risk score is the sum, capped at 100: 60 or more is high, 25 to 59 medium, below 25 low. Exit cost uses a constant-product estimate with half of the liquidity on each side: loss = value / (liquidity / 2 + value).

## How Lowtide differs from the Builder Kit's Trading recipe

The Long Tail Builder Kit's Trading recipe ("Screener with a decision log") also starts from the megafilter, reads token info and top holders, computes a top-10 share without LP holders and treats mint and freeze authority as hard stops. Those classic checks are in Lowtide too. What Lowtide adds:

| Lowtide | Builder Kit Trading recipe |
|---|---|
| Copycat tickers across the radar: copies, the oldest mint, how fast the copies appeared | not covered |
| Shared whales: ordinary wallets in the top 20 of three or more radar tokens | not covered |
| Exit cost for any position size, plus a live Jupiter sell quote that exposes pulled liquidity | not covered |
| A $1,000 sale measured for every token every hour, against the liquidity CoinGecko's pool lists show | not covered |
| Launchpad survival: launches sampled at 1–2 hours old on four launchpads and re-checked after 1, 3 and 7 days | not covered |
| Verify on chain from the browser: mint account, every Token-2022 extension (permanent delegate, pause, transfer hook, fee), largest owners, and a line-by-line comparison with CoinGecko | not covered |
| Wallet check: which radar tokens a wallet holds, their risk and their exit cost, from derived token accounts | not covered |
| Pools removed by CoinGecko's pool addresses, the Raydium and Meteora pool authorities and the off-curve rule (program-owned accounts) | drops holders labelled "LP" and the candidate's pool address |
| An analytics page: headline sentences rebuilt every refresh, endpoint named under every panel, share links | a Buy/Watch/Avoid decision log for one trader |

The Kit's Consumer recipe ("Wallet interface") also prices a wallet's holdings, with a safety badge, through CoinGecko's wallet endpoints. Lowtide's wallet check works the other way round: it derives the wallet's token accounts for every radar token and reads them from Solana mainnet in the browser, then shows each holding's flags and what selling it would cost. Lowtide contains no code from the Builder Kit.

## Project layout

```
scripts/collect.mjs     data job: CoinGecko API -> site/data/radar.json, site/data/survival.json and site/data/c/<mint>.json
scripts/serve.mjs       local static server under /lowtide/
site/index.html, app.js, style.css   the web app (no framework, no build step)
site/lib/parse.mjs      parsers for the CoinGecko responses (shared by the job and the tests)
site/lib/flags.mjs      risk flags, scores, exit cost, the $1,000 sale check, shared whales, headline numbers
site/lib/survival.mjs   launchpad survival: cohorts, checkpoints, summary
site/lib/solana.mjs     base58, ATA derivation, RPC calls, mint and holder parsing
test/                   node:test suites and saved API / RPC fixtures
.github/workflows/radar.yml   cron + GitHub Pages deploy
```

## Built during the hackathon

Everything in this repository was written from 2 Dec 2026, inside the hackathon window (1–15 Dec 2026). It is not an extension of an earlier project.

## Known limits

- Exit cost is an estimate for constant-product pools; concentrated-liquidity pools and bonding curves behave differently. The live Jupiter quote on the token page is the real figure at that moment.
- Copycat groups compare tickers on the current radar only (about 100 tokens), and use the deepest pool's creation time as the launch time. The oldest pool is not proof of the original project: it is only the first one on the radar.
- The wallet check covers tokens held in associated token accounts and only the tokens on the current radar.
- Pool vaults are recognised by the pool addresses CoinGecko lists for the token, by the Raydium and Meteora DAMM v2 pool authorities, and by the rule that program-owned (off-curve) addresses are not ordinary wallets. That rule also removes multisig vaults and lock contracts, so a team holding supply in a multisig makes the top-10 share look lower than it is.
- When CoinGecko returns 0% for every holder (seen for some tokenized stocks), the share shows as n/a.
- The keyless Tatum gateway allows 5 `getTokenLargestAccounts` calls a minute; when it is busy, Verify still shows the mint checks and says so.
- **Launchpad survival is only as old as its measurement window: it started on 12 Dec 2026 at 21:52 UTC.** The 1-day column filled from 13 Dec, 3 days from 15 Dec and 7 days from 19 Dec 2026; there is no 30-day figure, because the hackathon key ends on 31 Dec. Each sample is the 100 newest launches of the hour per launchpad, which for Pump.fun is about 5 minutes of launches. Samples that fall in a gap of the refresh chain (13 Dec 19:17 to 22:39 UTC, see below) are missing.
- Back-filling survival from older pools would overstate it: CoinGecko's index drops dead pools (on 12 Dec 2026 a one-hour window of Pump.fun launches held more than 1,200 pools when the launches were 1 day old, 592 when they were 7 days old and 15 when they were 30 days old), so the cohort is fixed at launch and a mint CoinGecko no longer returns counts as dead.
- "No route" in the $1,000 sale check means Jupiter's router, not every venue on Solana. The sale is sized at CoinGecko's price, so a stale price also shows up as a loss.
- From 13 Dec 19:17 to 22:39 UTC, 14 refreshes in a row failed on an empty answer from an API with status 200 (`Unexpected end of JSON input`); the site kept the last good data. Since 14 Dec an empty or broken answer is retried like a server error, and a 5xx from the previously published site gets one retry.
- Flags describe data. They are not financial advice.

## Licence and attribution

MIT. Market and on-chain token data: [Coingecko API](https://www.coingecko.com/en/api) (on-chain data from GeckoTerminal). The CoinGecko API logo in `site/assets/` is the official file from the CoinGecko brand kit, unmodified.
