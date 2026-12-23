import Base
import ./lemmas.bend as L
import ./types.bend as T
import ./laws_kernel.bend as K
import ./ghost_sweep.bend as G
import ./SPEC.bend as S

# Formal laws corresponding to sim/INVARIANTS.md (INV-1 .. INV-6).
# Owned by Carbon/Neon — implementers must never weaken or delete laws here.

# === Tier A: Algebraic / Boundary Laws ===

# INV-2: Unanimous vote never triggers with 0 players.
law unanimous_empty:
  for vote_count: Nat
  {K.is_unanimous(vote_count, 0n) == False{} : Bool}

# INV-2: Unanimous vote holds iff player_count > 0 and vote_count == player_count.
law unanimous_exact:
  for p: Nat
  {K.is_unanimous(1n+p, 1n+p) == True{} : Bool}

# INV-6: Valid phase transition matrix (Lobby -> Victory is forbidden).
law valid_phase_lobby_victory_false:
  {K.is_valid_phase_transition(T.Lobby{}, T.Victory{}) == False{} : Bool}

law valid_phase_lobby_lobby_true:
  {K.is_valid_phase_transition(T.Lobby{}, T.Lobby{}) == True{} : Bool}

law valid_phase_lobby_playing_true:
  {K.is_valid_phase_transition(T.Lobby{}, T.Playing{}) == True{} : Bool}

law valid_phase_playing_all_true:
  for to: T.Phase
  {K.is_valid_phase_transition(T.Playing{}, to) == True{} : Bool}

law valid_phase_victory_all_true:
  for to: T.Phase
  {K.is_valid_phase_transition(T.Victory{}, to) == True{} : Bool}

# INV-4: Advance rejects out-of-bounds indices and already-found targets.
law advance_rejects_found:
  for idx: Nat
  for order_len: Nat
  {K.can_advance_to(idx, order_len, True{}) == False{} : Bool}

law advance_rejects_oob:
  for order_len: Nat
  for already_found: Bool
  {K.can_advance_to(order_len, order_len, already_found) == False{} : Bool}

# INV-3 / INV-4: Claim rejects features not in order or already found.
law claim_rejects_not_in_order:
  for already_found: Bool
  {K.can_claim_region(False{}, already_found) == False{} : Bool}

law claim_rejects_already_found:
  for in_order: Bool
  {K.can_claim_region(in_order, True{}) == False{} : Bool}

# INV-6 / Timestamp ordering laws.
law ts_cmp_refl:
  for +a: T.Ts
  {T.ts_cmp(a, a) == EQ{} : Cmp}

law ts_cmp_antisym:
  for +a: T.Ts
  for +b: T.Ts
  {L.cmp_flip(T.ts_cmp(a, b)) == T.ts_cmp(b, a) : Cmp}

# INV-6: Accuracy 0/0 edge case matches tsGameCore and result is bounded in [0, 10000].
law accuracy_zero_zero:
  {K.compute_accuracy_bps(0n, 0n) == 10000n : Nat}

law accuracy_bounded:
  for +correct: Nat
  for +misses: Nat
  {Nat.is_le(K.compute_accuracy_bps(correct, misses), 10000n) == True{} : Bool}

# INV-6: Victory transition clears orderIndex, targetStartedAt, deadlineAt and sets endReason + wheelSeed.
law victory_clears_round_fields:
  for st: T.RoomState
  for reason: T.EndReason
  for wheel_seed: U32
  for next_rng: U32
  {S.victory_fields_clean(K.clear_round_fields_for_victory(st, reason, wheel_seed, next_rng)) == True{} : Bool}

# INV-6: Return-to-lobby transition resets all round & ballot state.
law lobby_reset_clears_round_fields:
  for st: T.RoomState
  {S.lobby_reset_clean(K.clear_round_fields_for_lobby(st)) == True{} : Bool}

# INV-1: Resolving pack choice clears packVoteDeadline and records chosenPackId.
law pack_choice_clears_deadline:
  for st: T.RoomState
  for chosen: String
  for next_rng: U32
  {S.pack_choice_clean(K.clear_ballot_for_choice(st, chosen, next_rng)) == True{} : Bool}

# INV-6: Empty room state is cleanly reset.
law empty_room_clean:
  for rng_seed: U32
  {S.empty_room_clean(K.empty_room_state(rng_seed)) == True{} : Bool}

# INV-5: Phase & EndReason algebraic codec round-trips.
law phase_codec_roundtrip:
  for +p: T.Phase
  {K.phase_from_code(K.phase_to_code(p)) == Some{p} : Maybe<&2, T.Phase>}

law end_reason_codec_roundtrip:
  for +r: T.EndReason
  {K.end_reason_from_code(K.end_reason_to_code(r)) == Some{r} : Maybe<&2, T.EndReason>}

# === Tier B: Inductive List & Ghost-Sweep Laws ===

# INV-2: remove_str never leaves the removed player id in the list.
law remove_str_not_member:
  for +target: String
  for xs: List<&2, String>
  {S.str_in(target, K.remove_str(target, xs)) == False{} : Bool}

# INV-2: remove_str never increases list length.
law remove_str_len_le:
  for +target: String
  for +xs: List<&2, String>
  {Nat.is_le(S.str_list_len(K.remove_str(target, xs)), S.str_list_len(xs)) == True{} : Bool}

# INV-2: remove_str preserves uniqueness.
law remove_str_preserves_nodups:
  for +target: String
  for +xs: List<&2, String>
  for h: {S.no_dups(xs) == True{} : Bool}
  {S.no_dups(K.remove_str(target, xs)) == True{} : Bool}

# INV-3: claim_str always contains the claimed feature id.
law claim_str_in_list:
  for +feat: String
  for +found: List<&2, String>
  {S.str_in(feat, K.claim_str(feat, found)) == True{} : Bool}

# INV-3: claim_str preserves uniqueness (single-score guarantee).
law claim_str_preserves_nodups:
  for +feat: String
  for +found: List<&2, String>
  for h: {S.no_dups(found) == True{} : Bool}
  {S.no_dups(K.claim_str(feat, found)) == True{} : Bool}

# INV-1: Ghost sweep partitions every player into either ghosts or kept.
law ghost_sweep_partition_count:
  for +players: List<&2, T.StoredPlayer>
  for +live_ids: List<&2, String>
  for +now_ms: T.Ts
  for +grace_ms: U32
  for +stamp_interval_ms: U32
  {S.ghost_plan_total(G.plan_ghost_sweep_pure(players, live_ids, now_ms, grace_ms, stamp_interval_ms)) == S.players_len_nat(players) : Nat}

# INV-1: Ghost sweep never evicts a live player.
law ghost_sweep_never_evicts_live:
  for last_seen: T.Ts
  for now_ms: T.Ts
  for grace_ms: U32
  {G.ghost_is_evict(True{}, last_seen, now_ms, grace_ms) == False{} : Bool}
