# The Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/asdjiaju/token-radar-01-v3/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/asdjiaju/token-radar-01-v3/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for the next token launches in DeFi, built for the
[make.fun token-radar-01 bounty](https://make.fun/bounty/token-radar-01).

## What it is

A ranked board of the strongest pre-token launches, priced from the snapshot's
own listed protocols, with a farm plan for every row and a dashboard that
re-prices the whole board live.

- **The board**: all 40 watchlist protocols, ranked, plus the early radar's
  finds — pre-token protocols the watchlist leaves out that could plausibly
  launch a token of their own. Wrapped, staked and bridged products of tokens
  that already trade are left out of the early set. Live-token protocols are
  kept apart and shown with the market's own values.
- **The value model (radar-3)**: each row's implied value is its TVL times a
  multiple taken from the median market-cap-per-dollar-of-TVL of its
  category's listed peers (the whole market's median when the category has too
  few listed peers), discounted 30% because the token does not exist yet, then
  moved by the week's growth, the protocol's age, and how many chains it runs
  on. No protocol name is ever special-cased; the multiples are computed from
  the snapshot at run time. The dashboard shows the full peer table and lets
  you move the discount, growth and breadth sliders to re-price the board.
- **Farm plans**: every row carries a seven-step plan — a fresh wallet, the
  main action for its category, a weekly action, the risk the category itself
  carries, a hold, a claim step and a log. Each step states its cost and its
  time, and the gas is priced off the chain the position actually runs on.
- **The dashboard**: sortable and filterable board, a detail view per protocol
  with the value derivation and the farm plan, a live-token view, and the model
  with its comparable-multiples table. It renders offline with zero network
  requests.

## Run it

```sh
node --experimental-strip-types main.ts <snapshot.json> [outDir]
```

Node 22, standard library only, no network. `main.ts` reads the sealed
snapshot, builds the board, writes `board.json`, `board.md`, `data.js` and
`dossier.json` into the output directory, and copies `dashboard/` beside
`data.js`. Run it twice into two directories and the files are byte-identical.

## Files

- `main.ts` — the build: snapshot in, board and dossier out.
- `lib/model.ts` — the value model: peer multiples, the scoring function.
- `lib/farm.ts` — the farm plans: seven steps per protocol, from its own record.
- `lib/board.ts` — the board assembly, the live set, and the gate's own checks.
- `dashboard/` — `index.html`, `app.css`, `app.js`: the offline dashboard.
- `vendor/makefun-board.ts` — the kit's dossier builder, verbatim.
- `screenshots/` — the three dashboard screenshots the dossier carries.
