# Lowtide

**A radar for long-tail Solana tokens: CoinGecko on-chain data turned into plain risk flags, checked live against the chain.**

- Live app: https://vladimirradev.github.io/lowtide/
- Code: https://github.com/VladimirRadev/lowtide
- Demo video (under 3 minutes): linked in the hackathon submission
- Track: Long Tail hackathon (Superteam Earn × CoinGecko API), **Analytics, Data & Media**

Lowtide is for people who look at small Solana tokens before they buy, and for people who already hold some. Every 15 minutes it pulls the long tail of Solana from the CoinGecko API (pools with $5k to $3M of liquidity, new pools that already have real liquidity, and the trending pools), and answers three questions for each token in plain sentences:

1. **Can I get out?** Liquidity, and what selling $100, $1k, $10k or $50k would cost in price impact.
2. **Who holds it?** Top-10 concentration with pools and other program-owned accounts removed, the developer's share, the number of holders, and **shared whales**: ordinary wallets that hold 0.1% or more of three or more radar tokens at once.
3. **What can the issuer still do?** Mint and freeze authority, honeypot signals, and, read live from the chain, Token-2022 powers such as a permanent delegate or a pause switch.

It is read-only: no swaps, no transactions, no signatures, no LLM.

| Radar | Token flags |
|---|---|
| ![Radar](docs/screenshots/1-radar.png) | ![Token flags](docs/screenshots/2-token-flags.png) |
| **Verify on chain** | **Check my wallet** |
| ![Verify on chain](docs/screenshots/3-verify-on-chain.png) | ![Wallet check](docs/screenshots/4-wallet-check.png) |

## What you can do

- **Radar.** One table of about 90 long-tail tokens with a risk score, liquidity tier, 24h volume, 1h and 24h change, pool age, holders, top-10 share, GeckoTerminal trust score and the main flags. Filter by list (long tail, new with liquidity, trending), risk, liquidity and name; sort by any column. Above the table: headline shares (how many tokens carry flags, how many still have a live mint authority, how concentrated they are, how many are not listed on CoinGecko yet), the **shared whales** table, and the share of high-risk tokens per DEX.
- **Token page.** Price, liquidity, volume, FDV, buys and sells, holders and trust score; a 7-day hourly price chart of the deepest pool; every flag as a sentence with its number; an exit-liquidity calculator; the holder distribution and the GeckoTerminal score parts.
- **Verify on chain.** One click reads Solana mainnet from the browser and puts the chain's answer next to CoinGecko's: mint authority, freeze authority, token program and Token-2022 extensions, supply, and the top-10 owners with pool vaults removed. Disagreements become flags.
- **Check my wallet.** Paste an address or connect Phantom, Solflare or Backpack (only the public address is read). Lowtide finds which radar tokens the wallet holds, values them at CoinGecko prices, and shows each one's risk, its flags and what selling the whole position would cost.

## How Coingecko API is used

All market and token data comes from the CoinGecko API (Analyst plan, on-chain endpoints, network `solana`). A GitHub Actions job (`scripts/collect.mjs`) calls it every 15 minutes with the key stored as an Actions secret, computes the flags and publishes static JSON with the site. The key never reaches the browser.

| Endpoint | What Lowtide takes from it | How often |
|---|---|---|
| `GET /onchain/pools/megafilter` (sorted by 24h volume, 3 pages) | The long-tail universe: Solana pools with $5k–$3M reserve, FDV under $50M, 24h volume over $5k | every run |
| `GET /onchain/pools/megafilter` (sorted by creation time, 2 pages) | "New with liquidity": the newest pools that already hold $5k+ and trade | every run |
| `GET /onchain/networks/solana/trending_pools?duration=24h` | The trending list | every run |
| `GET /onchain/networks/solana/tokens/{address}/info` | GeckoTerminal trust score and its parts, holder count and distribution, mint and freeze authority, honeypot status, developer holding, CoinGecko listing | each token every 2 h |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=40` | The 20 largest holders that are ordinary wallets (pools, pool authorities and program-owned accounts removed): the top-10 share and the shared-whale analysis | each token every 3 h |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=168` | The 7-day hourly chart of the token's deepest pool | each token every 1 h |
| `GET /key` | API calls used this month, shown in the header | every run |

The pools come with `include=base_token,quote_token,dex`, so one call gives prices, reserves, volumes, price changes, buy and sell counts and token names. Pools are grouped per token; the deepest pool describes the token and the liquidity of all its listed pools is added up. Data is attributed under every dataset ("Data powered by Coingecko API", with the official logo linking to coingecko.com/en/api).

### Call budget

The Analyst key allows 500,000 calls per month and 500 per minute, until 31 Dec 2026. Each run caps the number of requests it starts:

| Per run | Calls |
|---|---|
| Lists (5 megafilter pages + trending) + `/key` | 7 |
| Token info, refreshed after 2 h, at most | 40 |
| Top holders, refreshed after 3 h, at most | 20 |
| Hourly OHLCV, refreshed after 1 h, at most | 30 |
| **Requests per run, first attempts** | **97** |

- Retries can add calls: a request answered with 429 or a 5xx error is tried up to two more times. The real worst case is therefore 97 × 3 = **291 calls a run**, 27,936 a day, which over 29 days (to the key's end on 31 Dec) would be 810,144 and exceed the 500,000. It needs every request to fail twice in every run; when the API is down the lists fail first and the run stops after at most 6 × 3 = 18 calls.
- Without retries: 97 × 96 runs a day = **9,312 calls a day**, at most **186,240** to 22 Dec (results day, 20 days from 3 Dec) and **270,048** to 31 Dec, which is 54% of the 500,000.
- Steady state, measured on 2 Dec with about 90 tokens: a run after a warm start used 7 to 61 calls. Expected use is about 28 list calls + 45 info + 30 holder + 90 OHLCV calls per hour = **about 190 calls an hour, 4,600 a day, 92,000 to 22 Dec**.
- GitHub often starts scheduled runs late or skips them under load, which only lowers these numbers. Each run reuses the token details and charts the previous run published (it reads them back from the live site), so nothing is fetched twice within its refresh time.

## How Solana is used

Lowtide reads Solana mainnet directly from the browser through public JSON-RPC nodes, with no key and no backend.

- **Verify on chain** sends `getAccountInfo` (jsonParsed) for the mint: mint authority, freeze authority, supply, decimals, token program (SPL Token or Token-2022) and every Token-2022 extension. Extensions that give someone power over holders' tokens are flagged: permanent delegate, pausable, default-frozen accounts, non-transferable, transfer fee, transfer hook, mint close authority. It then sends `getTokenLargestAccounts` and `getMultipleAccounts` to find the owner of each of the 20 largest token accounts, adds up accounts per owner, and leaves out pool vaults (owners equal to the token's pool addresses from CoinGecko, or to the Raydium and Meteora DAMM v2 pool authorities) and other program-owned accounts (owners off the ed25519 curve). The result is compared with CoinGecko's figures line by line, and `getEpochInfo` picks the transfer fee in force. For regulated tokenized stocks the issuer's powers (mint, freeze, pause, permanent delegate) are shown as context, not as risk.
- **Check my wallet** connects an injected Solana wallet (Phantom, Solflare, Backpack) only to read its public key, or takes a pasted address. Free public RPCs refuse `getTokenAccountsByOwner`, so Lowtide derives the wallet's associated token account for every radar token itself (program-derived address: SHA-256 plus the ed25519 off-curve check, for both token programs) and reads them with `getMultipleAccounts` in batches of 10, plus `getBalance` for SOL.
- RPC endpoints (tested from a browser page on 2 Dec 2026): `solana-rpc.publicnode.com` for account reads (CORS open, at most 10 accounts per `getMultipleAccounts`), `solana-mainnet.gateway.tatum.io` for `getTokenLargestAccounts` (keyless limit: 5 calls a minute). `api.mainnet-beta.solana.com` answers 403 to every request that carries a browser `Origin` header, so it cannot be used from a web page.

## Run it locally

Requires Node 22.9 or newer (for `--env-file-if-exists`). There are no npm dependencies.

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
4. Actions → `radar` → Run workflow. It then runs every 15 minutes: tests, collects data, publishes `site/` to `https://<user>.github.io/<repo>/`.

## The flags

| Level | Points | Rules |
|---|---|---|
| Red | 30 | Live mint or freeze authority; honeypot; liquidity under $10k; 20+ buys and no sell in 24h; top-10 holders over 50% (pools and program accounts removed). On chain also: permanent delegate, pausable, frozen by default, non-transferable. |
| Amber | 10 | Liquidity under $50k; 24h volume over 20× liquidity; top-10 over 30%; developer wallet over 5%; under 100 holders; trust score under 30; 3 or more top-20 holders (ordinary wallets with 0.1% or more) shared with other radar tokens; sells 3× buys; ±50% in an hour; pool under 1 hour old; transfer fee or hook. |
| Blue | 0 | Context: pool under 24 hours old, not listed on CoinGecko, no trust score yet, details pending; CoinGecko's top-10 share with pools included (shown only until the pools-excluded figure arrives); for tokenized stocks, the issuer's powers and custody concentration. |

**Tokenized stocks** (CoinGecko category "Tokenized Stocks", or a name ending in "- Backpack Securities") keep mint, freeze, pause and permanent-delegate powers and issuer custody by design. Lowtide shows these facts in grey and leaves these tokens out of the high-risk count; market flags such as thin liquidity still apply.

The risk score is the sum, capped at 100: 60 or more is high, 25 to 59 medium, below 25 low. Exit cost uses a constant-product estimate with half of the liquidity on each side: loss = value / (liquidity / 2 + value).

## Project layout

```
scripts/collect.mjs     data job: CoinGecko API -> site/data/radar.json and site/data/c/<mint>.json
scripts/serve.mjs       local static server under /lowtide/
site/index.html, app.js, style.css   the web app (no framework, no build step)
site/lib/parse.mjs      parsers for the CoinGecko responses (shared by the job and the tests)
site/lib/flags.mjs      risk flags, scores, exit cost, shared whales, headline numbers
site/lib/solana.mjs     base58, ATA derivation, RPC calls, mint and holder parsing
test/                   node:test suites and saved API / RPC fixtures
.github/workflows/radar.yml   cron + GitHub Pages deploy
```

## Built during the hackathon

Everything in this repository was written from 2 Dec 2026, inside the hackathon window (1–15 Dec 2026). It is not an extension of an earlier project.

## Known limits

- Exit cost is an estimate for constant-product pools; concentrated-liquidity pools and bonding curves behave differently.
- The wallet check covers tokens held in associated token accounts and only the tokens on the current radar.
- Pool vaults are recognised by the pool addresses CoinGecko lists for the token, by the Raydium and Meteora DAMM v2 pool authorities, and by the rule that program-owned (off-curve) addresses are not ordinary wallets. That rule also removes multisig vaults and lock contracts, so a team holding supply in a multisig makes the top-10 share look lower than it is.
- When CoinGecko returns 0% for every holder (seen for some tokenized stocks), the share shows as n/a.
- The keyless Tatum gateway allows 5 `getTokenLargestAccounts` calls a minute; when it is busy, Verify still shows the mint checks and says so.
- Flags describe data. They are not financial advice.

## Licence and attribution

MIT. Market and on-chain token data: [Coingecko API](https://www.coingecko.com/en/api) (on-chain data from GeckoTerminal). The CoinGecko API logo in `site/assets/` is the official file from the CoinGecko brand kit, unmodified.
