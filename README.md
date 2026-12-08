# Token Radar v2

[![make.fun - token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Rizkijack/token-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/Rizkijack/token-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01)

Token Radar v2 ranks the snapshot's pre-token protocols by an implied token value, covers every
watchlist slug, and adds an early radar of pre-token protocols below the watchlist floor. Protocols
that already trade are set aside in a Live token view and used as peers, never ranked as pre-token.

## The model

One scoring function for every protocol, calibrated by the protocols that already trade:

- A log-log regression of market cap on TVL over traded protocols (median ± 3·1.4826·MAD outlier
  drop, then ordinary least squares) gives a fitted value line per protocol.
- A peer multiple — the category's median market-cap/TVL when the category has at least five
  traded protocols, else the global median — times TVL gives a second value.
- The base value is the geometric mean of the two, adjusted by seven-day TVL growth (clamped,
  half weight) and maturity (age since first listing), with an 80% band from the regression's
  residual spread. Verdicts compare that band with TVL: worth, marginal, or skip.

## The dashboard

`dashboard/` is a static page (no framework, no network) reading the `data.js` that `main.ts`
writes beside it: summary cards (watchlist coverage, rows scored, total implied value, verdict
counts, median multiple, peer fit), search plus category, chain and verdict filters, token-status
tabs, a sortable board, and a detail dialog per protocol showing the model inputs, the band, a
page-side recompute checked against `board.json`, and a six-step farm plan with costs and times.

## Run

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit-fresh/token-radar-01-kit/input/snapshot.json
```

The snapshot path is relative to this repository's parent folder; point `--input` at any copy of
the sealed `snapshot.json` instead. The run writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and finally `dossier.json` into the output directory.
