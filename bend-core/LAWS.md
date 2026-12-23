# GeoRush Bend 2 Formal Laws (`bend-core/LAWS.md`)

> **Governance:** **Carbon / Neon** owns `bend-core/SPEC.bend`, `bend-core/LAWS.bend`, and `bend-core/lemmas.bend`.
> Implementers must **never** weaken, delete, or add `@unsafe`, `foreign`, `IO`, or `?TODO` holes to pass proofs.

## Proof Ledger

| Law (`LAWS.bend`) | `INVARIANTS.md` | Tier | Description |
| --- | --- | --- | --- |
| `unanimous_empty` | `INV-2` | A | `is_unanimous(vote_count, 0n) == False{}` |
| `unanimous_exact` | `INV-2` | A | `is_unanimous(1n+p, 1n+p) == True{}` |
| `valid_phase_lobby_victory_false` | `INV-6` | A | `Lobby -> Victory` transition is forbidden |
| `valid_phase_lobby_lobby_true` | `INV-6` | A | `Lobby -> Lobby` allowed |
| `valid_phase_lobby_playing_true` | `INV-6` | A | `Lobby -> Playing` allowed |
| `valid_phase_playing_all_true` | `INV-6` | A | `Playing -> {Lobby, Playing, Victory}` allowed |
| `valid_phase_victory_all_true` | `INV-6` | A | `Victory -> {Lobby, Playing, Victory}` allowed |
| `advance_rejects_found` | `INV-4` | A | `can_advance_to(idx, order_len, True{}) == False{}` |
| `advance_rejects_oob` | `INV-4` | A | `can_advance_to(order_len, order_len, _) == False{}` |
| `claim_rejects_not_in_order` | `INV-3`/`INV-4` | A | `can_claim_region(False{}, _) == False{}` |
| `claim_rejects_already_found` | `INV-3`/`INV-4` | A | `can_claim_region(_, True{}) == False{}` |
| `ts_cmp_refl` | `INV-6` | A | `ts_cmp(a, a) == EQ{}` for all 64-bit `Ts` |
| `ts_cmp_antisym` | `INV-6` | A | `cmp_flip(ts_cmp(a, b)) == ts_cmp(b, a)` |
| `accuracy_zero_zero` | `INV-6` | A | `compute_accuracy_bps(0n, 0n) == 10000n` |
| `accuracy_bounded` | `INV-6` | A | `compute_accuracy_bps(c, m) <= 10000n` |
| `victory_clears_round_fields` | `INV-6` | A | Clears `orderIndex`, `targetStartedAt`, `deadlineAt`; sets `endReason` + `wheelSeed` |
| `lobby_reset_clears_round_fields` | `INV-6` | A | Resets phase, round, ballot, and streak state for lobby |
| `pack_choice_clears_deadline` | `INV-1` | A | Clears `packVoteDeadline` and sets `chosenPackId` |
| `empty_room_clean` | `INV-6` | A | `empty_room_state(seed)` satisfies full empty-room hygiene |
| `phase_codec_roundtrip` | `INV-5` | A | `phase_from_code(phase_to_code(p)) == Some{p}` |
| `end_reason_codec_roundtrip` | `INV-5` | A | `end_reason_from_code(end_reason_to_code(r)) == Some{r}` |
| `remove_str_not_member` | `INV-2` | B | Removed seat ID never remains in list |
| `remove_str_len_le` | `INV-2` | B | `len(remove_str(target, xs)) <= len(xs)` |
| `remove_str_preserves_nodups` | `INV-2` | B | Removing a seat preserves duplicate-free lists |
| `claim_str_in_list` | `INV-3` | B | Claimed feature ID is present after `claim_str` |
| `claim_str_preserves_nodups` | `INV-3` | B | Claiming a feature preserves uniqueness (single-score) |
| `ghost_sweep_partition_count` | `INV-1` | B | `len(ghosts) + len(kept) == len(players)` |
| `ghost_sweep_never_evicts_live` | `INV-1` | B | Live seats are never marked for ghost eviction |

## Trusted Boundary

The following sit outside the Lean/BendTT kernel proof and are verified empirically instead:

1. **Bend 2 JS codegen (`bend bend-core/exports.bend -o bend-core/dist/core.mjs`):** Validated by step-by-step differential fuzzing against `tsGameCore` across 10,000 DST seeds (`npm run sim:diff -- --seeds 10000`).
2. **TypeScript boundary adapter (`shared/core/bend.ts`):** Converts between `contract.ts` tagged objects/records/numbers and Bend's ADT/List/Ts representation; validated by `sim:diff`, `deepFreeze`, and `assertPlainJsonBoundary`.
3. **Imperative shells (`worker/src/room.ts`, `client/`):** Validated by DTU (`npm run sim:twins`), holdout smoke fixtures (`npm run sim:holdouts:smoke`), and Playwright smoke (`npm run smoke:browser`).
4. **Numeric encodings:** `compute_accuracy_bps` uses `U32` arithmetic capped via `Nat.min(10000n, ...)`; `U32` division overflow beyond realistic round sizes (`correct > 429,496`) is bounded by `MAX_ORDER_LENGTH = 1000`. Epoch ms timestamps use `Ts{hi: U32, lo: U32}` matching JS safe integers identically.
