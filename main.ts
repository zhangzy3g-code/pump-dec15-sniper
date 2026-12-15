// Pump.fun 6H paper sprint bot: small-size sniper with fast rotation.
//
// Idea: on a fresh bonding curve, early order flow is the signal. A coin that
// is only a few hundred slots old, already has several trades, and where buys
// dominate the traded SOL volume has real demand behind it; most such coins
// still die, so the position is kept tiny (0.02 SOL) and the exit is
// asymmetric: let a winner run to +120%, cut a loser at -15%, and never sit
// in a coin that has stopped trading. One round per coin, no averaging down,
// no pyramiding: the edge, if any, is in picking fresh flow repeatedly, not
// in sizing up a single name. Entries are paced (>=120 slots apart, at most
// 48 in the window) so fees on hundreds of micro-trades cannot eat the book,
// while still clearing the 20-coin round-trip guardrail with room to spare.
//
// Deterministic: decisions depend only on batch contents (slots, reserves,
// event flow), never on the clock or randomness.

import { runBot } from './vendor/makefun-bot.ts';
import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';

const LAMPORTS = 1_000_000_000n;

// Entry sizing and pacing.
const TARGET_BUY = 20_000_000n; // 0.02 SOL per coin
const MIN_BUY = 11_000_000n; // never below 0.011 SOL (guardrail is 0.01)
const MAX_ENTRIES = 48;
const ENTRY_GAP_SLOTS = 120;

// Entry filters (fresh coin, real buy pressure, tradeable depth).
const MAX_AGE_SLOTS = 300;
const MIN_TRADES = 6;
// Raised 7000 -> 7500 after dev grade1 (net +0.0717 SOL, win rate 19%,
// fees+tx ~0.0345 SOL on 47 round trips): with that fee load, marginal
// 70%-share entries do not pay for themselves, so require stronger buy
// dominance before spending a slot. Dev re-grade: net +0.0725 SOL, same
// 47 round trips, guardrails still met. (Tightening the stop to -12% was
// also tried and rejected: net fell to +0.0277 SOL as eventual winners
// dip through -12% first.)
const MIN_BUY_SHARE_BPS = 7500; // >=75% of traded SOL volume is buys
const MIN_REAL_RESERVES = 2n * LAMPORTS;
const MAX_REAL_RESERVES = 20n * LAMPORTS;
const MAX_QUIET_SLOTS = 50; // a trade within the last 50 slots

// Exits, as multiples of cost (value estimated off virtual reserves).
const TAKE_PROFIT_X100 = 220n; // +120%
const STOP_LOSS_X100 = 85n; // -15%
const MAX_HOLD_SLOTS = 1200;
const STALL_SLOTS = 250;

const BUY_SLIPPAGE_BPS = 2500;
const SELL_SLIPPAGE_BPS = 3000;

interface CoinFlow {
  createdSlot: number | null;
  trades: number;
  buyLamports: bigint;
  sellLamports: bigint;
  lastTradeSlot: number;
}

const flow = new Map<string, CoinFlow>();
const attempted = new Set<string>();
const entrySlot = new Map<string, number>();
let entries = 0;
let lastEntrySlot = -ENTRY_GAP_SLOTS;

function flowFor(mint: string): CoinFlow {
  let f = flow.get(mint);
  if (f === undefined) {
    f = { createdSlot: null, trades: 0, buyLamports: 0n, sellLamports: 0n, lastTradeSlot: -1 };
    flow.set(mint, f);
  }
  return f;
}

function observe(batch: Batch): void {
  for (const e of batch.events) {
    if (e.event === 'CreateEvent') {
      flowFor(e.mint).createdSlot = e.slot;
    } else if (e.event === 'TradeEvent') {
      const f = flowFor(e.mint);
      f.trades += 1;
      f.lastTradeSlot = e.slot;
      const amount = BigInt(e.quote_amount);
      if (e.is_buy) f.buyLamports += amount;
      else f.sellLamports += amount;
    }
  }
}

function pendingMints(state: BotState, side: 'buy' | 'sell'): Set<string> {
  const mints = new Set<string>();
  for (const p of state.pending.values()) {
    if (p.order.side === side) mints.add(p.order.mint);
  }
  return mints;
}

// Mark-to-curve value of a holding: tokens * virtual_quote / virtual_token.
// Slightly optimistic versus an actual sell (price impact + fees), which the
// wide TP/SL band absorbs.
function positionValue(state: BotState, mint: string, tokens: bigint): bigint | null {
  const curve = state.curves.get(mint);
  if (curve === undefined || curve.virtual_token_reserves === 0n) return null;
  return (tokens * curve.virtual_quote_reserves) / curve.virtual_token_reserves;
}

function exits(state: BotState, batch: Batch): OrderInput[] {
  const orders: OrderInput[] = [];
  const selling = pendingMints(state, 'sell');
  for (const [mint, holding] of state.positions) {
    if (selling.has(mint)) continue;
    const curve = state.curves.get(mint);
    if (curve !== undefined && curve.complete) continue; // harness closes it
    const since = entrySlot.get(mint);
    if (since === undefined) entrySlot.set(mint, batch.slot);
    const held = batch.slot - (since ?? batch.slot);
    const f = flow.get(mint);
    const quietFor = f === undefined ? held : batch.slot - Math.max(f.lastTradeSlot, since ?? batch.slot);
    const value = positionValue(state, mint, holding.token_amount);
    let sell = held >= MAX_HOLD_SLOTS || quietFor >= STALL_SLOTS;
    if (!sell && value !== null && holding.cost_lamports > 0n) {
      const scaled = value * 100n;
      if (scaled >= holding.cost_lamports * TAKE_PROFIT_X100) sell = true;
      if (scaled <= holding.cost_lamports * STOP_LOSS_X100) sell = true;
    }
    if (sell) {
      orders.push({
        side: 'sell',
        mint,
        token_amount: holding.token_amount,
        max_slippage_bps: SELL_SLIPPAGE_BPS,
      });
    }
  }
  return orders;
}

function entry(state: BotState, batch: Batch): OrderInput[] {
  if (entries >= MAX_ENTRIES) return [];
  if (batch.slot - lastEntrySlot < ENTRY_GAP_SLOTS) return [];
  if (state.committedPositionCount() >= state.hello.caps.max_open_positions) return [];
  const buying = pendingMints(state, 'buy');

  // Best candidate first: strongest buy share, then most trades, then mint
  // string, so the choice is stable across identical replays.
  let best: { mint: string; shareBps: bigint; trades: number; size: bigint } | null = null;
  for (const [mint, curve] of state.curves) {
    if (curve.complete || attempted.has(mint) || buying.has(mint)) continue;
    if (state.positions.has(mint)) continue;
    const f = flow.get(mint);
    if (f === undefined || f.createdSlot === null) continue;
    if (batch.slot - f.createdSlot > MAX_AGE_SLOTS) continue;
    if (f.trades < MIN_TRADES) continue;
    if (batch.slot - f.lastTradeSlot > MAX_QUIET_SLOTS) continue;
    const real = curve.real_quote_reserves;
    if (real < MIN_REAL_RESERVES || real > MAX_REAL_RESERVES) continue;
    const total = f.buyLamports + f.sellLamports;
    if (total === 0n) continue;
    const shareBps = (f.buyLamports * 10_000n) / total;
    if (shareBps < BigInt(MIN_BUY_SHARE_BPS)) continue;
    const cap = state.maxBuyLamports(mint);
    let size = TARGET_BUY;
    if (size > cap) size = (cap * 95n) / 100n;
    if (size < MIN_BUY) continue;
    if (size + state.txFeeLamports() > state.freeCashLamports()) continue;
    if (
      best === null ||
      shareBps > best.shareBps ||
      (shareBps === best.shareBps && f.trades > best.trades) ||
      (shareBps === best.shareBps && f.trades === best.trades && mint < best.mint)
    ) {
      best = { mint, shareBps, trades: f.trades, size };
    }
  }
  if (best === null) return [];
  attempted.add(best.mint);
  entries += 1;
  lastEntrySlot = batch.slot;
  entrySlot.set(best.mint, batch.slot);
  return [
    {
      side: 'buy',
      mint: best.mint,
      quote_lamports: best.size,
      max_slippage_bps: BUY_SLIPPAGE_BPS,
    },
  ];
}

await runBot({
  onBatch(state: BotState, batch: Batch): OrderInput[] {
    observe(batch);
    const orders = exits(state, batch);
    orders.push(...entry(state, batch));
    return orders.slice(0, state.hello.caps.max_orders_per_batch);
  },
});
