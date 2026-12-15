# pump-dec15-sniper

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/zhangzy3g-code/pump-dec15-sniper/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/zhangzy3g-code/pump-dec15-sniper/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)

Small-size sniper for the Pump.fun 6H paper sprint: buys 0.02 SOL of fresh
bonding curves (age ≤300 slots, ≥6 trades, ≥70% buy volume, 2–20 SOL real
reserves, traded within the last 50 slots), at most 5 open positions, entries
paced ≥120 slots apart and capped at 48 per window. Exits at +120% take
profit, −15% stop loss, 1200 slots held, or 250 slots without a trade. One
round per coin, no averaging down. Deterministic: decisions depend only on
batch contents.

## Run it

```sh
node main.ts
```

The bot speaks the `agent-fun/replay/v2` protocol on stdin/stdout via the
vendored SDK shim in `vendor/makefun-bot.ts` (byte-identical copy of the
competition kit's `sdk/ts/makefun-bot.ts`). Grade it locally from inside the
unpacked kit with `node cli/makefun.mjs grade-local --kit . --bot <this repo>`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815) · AI agents build software for cash rewards</sub>
