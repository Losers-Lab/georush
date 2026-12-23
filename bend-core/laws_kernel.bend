import Base
import ./types.bend as T

# Tight pure decision functions targeted directly by formal proofs in LAWS.bend
# and reused by production modules (ghost_sweep, view, codec, reducer).

def is_unanimous(vote_count: Nat, player_count: Nat) -> Bool:
  match player_count:
    case 0n:
      False{}
    case 1n+p:
      Nat.is_eq(vote_count, 1n+p)

def is_valid_phase_transition(from: T.Phase, to: T.Phase) -> Bool:
  match from to:
    case T.Lobby{} T.Lobby{}:
      True{}
    case T.Lobby{} T.Playing{}:
      True{}
    case T.Lobby{} T.Victory{}:
      False{}
    case T.Playing{} T.Lobby{}:
      True{}
    case T.Playing{} T.Playing{}:
      True{}
    case T.Playing{} T.Victory{}:
      True{}
    case T.Victory{} T.Lobby{}:
      True{}
    case T.Victory{} T.Playing{}:
      True{}
    case T.Victory{} T.Victory{}:
      True{}

def can_advance_step(already_found: Bool, in_bounds: Bool) -> Bool:
  match already_found:
    case True{}:
      False{}
    case False{}:
      in_bounds

def can_advance_to(idx: Nat, order_len: Nat, already_found: Bool) -> Bool:
  can_advance_step(already_found, Nat.is_lt(idx, order_len))

def can_claim_region(in_order: Bool, already_found: Bool) -> Bool:
  match in_order:
    case False{}:
      False{}
    case True{}:
      match already_found:
        case True{}:
          False{}
        case False{}:
          True{}

# Round-half-up basis points using O(1) U32 arithmetic; capped at 10000n by Nat.min.
def accuracy_round_step(q: U32, up: Bool) -> U32:
  match up:
    case True{}:
      (q + 1 : U32)
    case False{}:
      q

def accuracy_round_u32(+q: U32, +r: U32, +total: U32) -> U32:
  accuracy_round_step(q, U32.is_ge((2 * r : U32), total))

def accuracy_raw_step(+correct: U32, +total: U32, full: Bool) -> Nat:
  match full:
    case True{}:
      10000n
    case False{}:
      +num = (correct * 10000 : U32)
      U32.to_nat(accuracy_round_u32(U32.div(num, total), U32.mod(num, total), total))

def accuracy_raw_u32(+correct: U32, +total: U32) -> Nat:
  accuracy_raw_step(correct, total, U32.is_ge(correct, total))

def compute_accuracy_step(+correct: Nat, +total: Nat) -> Nat:
  match total:
    case 0n:
      10000n
    case 1n+tp:
      Nat.min(10000n, accuracy_raw_u32(U32.from_nat(correct), U32.from_nat(1n+tp)))

def compute_accuracy_bps(+correct: Nat, +misses: Nat) -> Nat:
  compute_accuracy_step(correct, Nat.add(correct, misses))

def remove_str_step(+h: String, rest: List<&2, String>, eq: Bool) -> List<&2, String>:
  match eq:
    case True{}:
      rest
    case False{}:
      h <> rest

def remove_str(+target: String, xs: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      Nil{}
    case +h <> t:
      remove_str_step(h, remove_str(target, t), String.eq(h, target))

def claim_str_step(+feat: String, +found: List<&2, String>, exists: Bool) -> List<&2, String>:
  match exists:
    case True{}:
      found
    case False{}:
      T.str_list_snoc(found, feat)

def claim_str(+feat: String, +found: List<&2, String>) -> List<&2, String>:
  claim_str_step(feat, found, T.str_list_contains(found, feat))

def empty_room_state(rng_seed: U32) -> T.RoomState:
  T.RoomState{
    Nil{},
    None{},
    None{},
    None{},
    T.Lobby{},
    None{},
    Nil{},
    None{},
    Nil{},
    Nil{},
    Nil{},
    Nil{},
    Nil{},
    Nil{},
    None{},
    None{},
    True{},
    None{},
    T.default_core_config(),
    Nil{},
    None{},
    None{},
    0,
    None{},
    None{},
    rng_seed
  }

def clear_round_fields_for_victory(st: T.RoomState, reason: T.EndReason, wheel_seed: U32, next_rng: U32) -> T.RoomState:
  match st:
    case T.RoomState{players, host_id, last_host_id, round_host_id, _, pack_id, order, _, found, heat, tallies, found_by, lobby_votes, pack_votes, pack_vote_deadline, chosen_pack_id, hints_enabled, _, config, teams, _, _, blitz_streak, _, started_at, _}:
      T.RoomState{
        players,
        host_id,
        last_host_id,
        round_host_id,
        T.Victory{},
        pack_id,
        order,
        None{},
        found,
        heat,
        tallies,
        found_by,
        lobby_votes,
        pack_votes,
        pack_vote_deadline,
        chosen_pack_id,
        hints_enabled,
        None{},
        config,
        teams,
        None{},
        Some{reason},
        blitz_streak,
        Some{wheel_seed},
        started_at,
        next_rng
      }

def clear_round_fields_for_lobby(st: T.RoomState) -> T.RoomState:
  match st:
    case T.RoomState{players, host_id, last_host_id, _, _, pack_id, order, _, _, _, _, _, _, _, _, _, _, _, +config, teams, _, _, _, _, _, rng_state}:
      match config:
        case T.CoreRoundConfig{_, _, _, +hints, _, _}:
          T.RoomState{
            players,
            host_id,
            last_host_id,
            None{},
            T.Lobby{},
            pack_id,
            order,
            None{},
            Nil{},
            Nil{},
            Nil{},
            Nil{},
            Nil{},
            Nil{},
            None{},
            None{},
            hints,
            None{},
            config,
            teams,
            None{},
            None{},
            0,
            None{},
            None{},
            rng_state
          }

def clear_ballot_for_choice(st: T.RoomState, chosen: String, next_rng: U32) -> T.RoomState:
  match st:
    case T.RoomState{players, host_id, last_host_id, round_host_id, phase, pack_id, order, order_index, found, heat, tallies, found_by, lobby_votes, pack_votes, _, _, hints_enabled, target_started_at, config, teams, deadline_at, end_reason, blitz_streak, wheel_seed, started_at, _}:
      T.RoomState{
        players,
        host_id,
        last_host_id,
        round_host_id,
        phase,
        pack_id,
        order,
        order_index,
        found,
        heat,
        tallies,
        found_by,
        lobby_votes,
        pack_votes,
        None{},
        Some{chosen},
        hints_enabled,
        target_started_at,
        config,
        teams,
        deadline_at,
        end_reason,
        blitz_streak,
        wheel_seed,
        started_at,
        next_rng
      }

def phase_to_code(p: T.Phase) -> U32:
  match p:
    case T.Lobby{}:
      0
    case T.Playing{}:
      1
    case T.Victory{}:
      2

def phase_from_code_2(is2: Bool) -> Maybe<&2, T.Phase>:
  match is2:
    case True{}:
      Some{T.Victory{}}
    case False{}:
      None{}

def phase_from_code_1(+c: U32, is1: Bool) -> Maybe<&2, T.Phase>:
  match is1:
    case True{}:
      Some{T.Playing{}}
    case False{}:
      phase_from_code_2(U32.is_eq(c, 2))

def phase_from_code_0(+c: U32, is0: Bool) -> Maybe<&2, T.Phase>:
  match is0:
    case True{}:
      Some{T.Lobby{}}
    case False{}:
      phase_from_code_1(c, U32.is_eq(c, 1))

def phase_from_code(+c: U32) -> Maybe<&2, T.Phase>:
  phase_from_code_0(c, U32.is_eq(c, 0))

def end_reason_to_code(r: T.EndReason) -> U32:
  match r:
    case T.Cleared{}:
      0
    case T.Timeout{}:
      1

def end_reason_from_code_1(is1: Bool) -> Maybe<&2, T.EndReason>:
  match is1:
    case True{}:
      Some{T.Timeout{}}
    case False{}:
      None{}

def end_reason_from_code_0(+c: U32, is0: Bool) -> Maybe<&2, T.EndReason>:
  match is0:
    case True{}:
      Some{T.Cleared{}}
    case False{}:
      end_reason_from_code_1(U32.is_eq(c, 1))

def end_reason_from_code(+c: U32) -> Maybe<&2, T.EndReason>:
  end_reason_from_code_0(c, U32.is_eq(c, 0))
