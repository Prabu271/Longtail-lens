# LongTail Lens 🔭

**See beyond the top 50.** A long-tail crypto analytics dashboard powered by the
[CoinGecko API](https://www.coingecko.com/en/api), with a dedicated Solana-ecosystem view —
built for the **Long Tail × CoinGecko** hackathon on Superteam Earn
(Analytics, Data & Media track).

Most market dashboards stare at Bitcoin and the mega-caps. The interesting — and dangerous —
action is in ranks **#51–#250**: thin liquidity, violent momentum, category rotations and
Solana-ecosystem breakouts. LongTail Lens turns raw CoinGecko data into signals a human can
actually act on, and it never renders a blank page.

## What it does

| Section | Signal |
|---|---|
| **KPI strip** | Long-tail breadth (% green), median 24h move, combined volume vs. market cap, Solana ecosystem size |
| **Trending now** | CoinGecko search interest (`/search/trending`) with live price + 24h change |
| **Top gainers / losers** | Biggest 24h movers among ranks 51–250, filtered to >$100K volume so dust doesn't dominate |
| **◎ Solana ecosystem** | CoinGecko `solana-ecosystem` category (stablecoins excluded): ecosystem market cap, volume, breadth, gainers, largest tokens with 7-day sparklines |
| **Attention vs. liquidity** | Canvas scatter plot: 24h move vs. log trading volume. Top-right = real momentum, top-left = illiquid trap. Solana tokens highlighted in purple |
| **Auto insights** | Plain-English takeaways generated from the data (illiquid spikes, volume-backed momentum, Solana breadth, strongest category rotation) |
| **Category rotation** | Top CoinGecko categories by market cap with 24h change bars |
| **Long-tail explorer** | Searchable/sortable table of ranks 51–250: price, 24h/7d, market cap, volume, **volume/market-cap ratio** (the long-tail health metric), 7-day sparkline |
| **Token detail** | Click any row: 7-day chart, ATH distance, supply, 24h range — plus a deep link into the Risk Agent |

### Companion: LongTail Risk Agent (AI Agents track)

[`agent.html`](agent.html) — paste a token name, symbol or CoinGecko ID and the
agent pulls market, community and developer data from CoinGecko, scores **eight risk factors**
(market-cap size, liquidity, ATH drawdown, age, volatility, FDV dilution, community,
developer activity), and writes a due-diligence report with red flags, strengths and a
copy-paste summary..

## How CoinGecko + Solana are used

CoinGecko is the sole data source — four endpoints, no scraping:

- `GET /coins/markets?per_page=250&sparkline=true&price_change_percentage=24h,7d` — the
  long-tail universe (ranks 51–250 are sliced client-side), sparklines included.
- `GET /coins/markets?category=solana-ecosystem&per_page=100&sparkline=true` — the Solana
  section. Stablecoins that CoinGecko tags into the category (USDT/USDC/…) are filtered out
  so ecosystem stats reflect actual Solana-ecosystem risk assets.
- `GET /search/trending` — attention signal.
- `GET /coins/categories` — category rotation.
- The Risk Agent adds `GET /search` (name resolution) and `GET /coins/{id}` (market +
  community + developer data).

**Solana is a first-class citizen**, not a filter afterthought: its own section, its own
breadth/volume/market-cap stats, purple highlighting in the scatter plot, a Solana insight
line, and Solana deep-links into the Risk Agent (which also detects Solana-platform tokens
from CoinGecko's `platforms`/`categories` fields).

**Plus real Solana on-chain data:** the Solana section opens with a live mainnet strip —
current slot, epoch + progress, recent TPS and block height — read directly from the
Solana public RPC (`https://api.mainnet-beta.solana.com`, JSON-RPC `getEpochInfo` +
`getRecentPerformanceSamples`). Read-only: no wallet connection, no signing, no funds.
If the RPC is unreachable the strip says so and the CoinGecko data below is unaffected.

Market data is attributed to CoinGecko in the header, section labels and footer,
wherever it is shown.

## Run it

No build step, no dependencies, no API key required:

```bash
cd build
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` directly from disk also works in most browsers.

### Configuration (`.env.example`)

Copy `.env.example` (also provided as `env.example`) to see the only knobs that exist:
`COINGECKO_DEMO_API_KEY`, `COINGECKO_PRO_API_KEY` (both optional) and `SOLANA_RPC_URL`
(defaults to the public mainnet RPC). No real keys are ever committed.

### Optional API key

The dashboard runs **keyless** on CoinGecko's public API. For higher rate limits, click
**API key** in the header and paste a CoinGecko **Demo** or **Pro** key — it is stored only
in your browser's `localStorage` and sent only to CoinGecko's API hosts
(`x-cg-demo-api-key` / `x-cg-pro-api-key` header; Pro keys switch to
`pro-api.coingecko.com`). The Risk Agent reuses the same saved key.

## Architecture

```
index.html      markup + section shells
styles.css      dark theme, responsive grid, Solana purple/green accents
app.js          CoinGecko client, cache, rendering, canvas charts, insights
agent.html       self-contained Risk Agent (inline CSS/JS)
```

- **Zero external libraries.** Sparklines, the detail chart and the scatter plot are hand-drawn
  on `<canvas>` — the page works fully offline once data is cached, and there is no CDN to fail
  during a live demo.
- **Rate-limit friendly.** Requests are sequential with a small gap; every response is cached
  in `localStorage` with a TTL (5 min markets/trending/Solana, 15 min categories). The status
  pill always tells you whether you're looking at **Live**, **Cached** or **Sample** data.
- **Never blank.** If CoinGecko is unreachable (offline, rate-limited, blocked), the UI falls
  back to clearly labelled sample data behind a red banner —
  *"SAMPLE DATA — API unreachable"* — so a demo degrades gracefully instead of dying.
- **Safe rendering.** All API strings are HTML-escaped before insertion; the API key never
  leaves the browser except to CoinGecko.

## Roadmap

1. **Watchlists & alerts** — pin long-tail tokens, alert on volume/market-cap spikes and
   breadth regime flips (Telegram/web push).
2. **Solana on-chain enrichment** — pair CoinGecko market data with Solana RPC/DexScreener
   liquidity depth, holder concentration and unlock schedules for true exit-liquidity scoring.
3. **Historical breadth** — persist daily snapshots to chart long-tail breadth and category
   rotation over time (the "risk-on/risk-off" thermometer).
4. **Risk Agent v2** — contract verification, mint/freeze authority checks on Solana,
   top-holder analysis, and a shareable report link per token.
5. **Media mode** — one-click exportable cards (PNG) of the day's gainers/breadth for
   X/Telegram publishing — the Data & Media angle.

## Disclaimer

Analytics tooling, not financial advice. Long-tail tokens are volatile and often illiquid —
that is exactly why they need a lens.
