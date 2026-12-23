import Base
import ./types.bend as T
import ./ghost_sweep.bend as G

# Pure specification predicates used by LAWS.bend and PROOF.bend.
# Not imported by exports.bend (zero runtime cost).

def str_in_step(eq: Bool, rest: Bool) -> Bool:
  match eq:
    case True{}:
      True{}
    case False{}:
      rest

def str_in(+x: String, xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case h <> t:
      str_in_step(String.eq(x, h), str_in(x, t))

def no_dups_step(rest_ok: Bool, not_in: Bool) -> Bool:
  match not_in:
    case False{}:
      False{}
    case True{}:
      rest_ok

def no_dups(xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case +h <> +t:
      no_dups_step(no_dups(t), Bool.not(str_in(h, t)))

def str_list_len(xs: List<&2, String>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case _ <> t:
      1n+str_list_len(t)

def players_len_nat(ps: List<&2, T.StoredPlayer>) -> Nat:
  match ps:
    case Nil{}:
      0n
    case _ <> t:
      1n+players_len_nat(t)

def is_victory_phase(p: T.Phase) -> Bool:
  match p:
    case T.Victory{}:
      True{}
    case _ :
      False{}

def is_lobby_phase(p: T.Phase) -> Bool:
  match p:
    case T.Lobby{}:
      True{}
    case _ :
      False{}

def victory_fields_clean(st: T.RoomState) -> Bool:
  match st:
    case T.RoomState{_, _, _, _, phase, _, _, order_index, _, _, _, _, _, _, _, _, _, target_started_at, _, _, deadline_at, end_reason, _, wheel_seed, _, _}:
      is_victory_phase(phase)
        && Maybe.is_none(&2, U32, order_index)
        && Maybe.is_none(&2, T.Ts, target_started_at)
        && Maybe.is_none(&2, T.Ts, deadline_at)
        && Maybe.is_some(&2, T.EndReason, end_reason)
        && Maybe.is_some(&2, U32, wheel_seed)

def lobby_reset_clean(st: T.RoomState) -> Bool:
  match st:
    case T.RoomState{_, _, _, round_host_id, phase, _, _, order_index, found, heat, tallies, found_by, lobby_votes, pack_votes, pack_vote_deadline, chosen_pack_id, _, target_started_at, _, _, deadline_at, end_reason, blitz_streak, wheel_seed, started_at, _}:
      is_lobby_phase(phase)
        && Maybe.is_none(&2, String, round_host_id)
        && Maybe.is_none(&2, U32, order_index)
        && List.is_empty(&2, String, found)
        && T.kv_is_empty(U32, heat)
        && T.kv_is_empty(T.PlayerTally, tallies)
        && T.kv_is_empty(String, found_by)
        && List.is_empty(&2, String, lobby_votes)
        && T.kv_is_empty(String, pack_votes)
        && Maybe.is_none(&2, T.Ts, pack_vote_deadline)
        && Maybe.is_none(&2, String, chosen_pack_id)
        && Maybe.is_none(&2, T.Ts, target_started_at)
        && Maybe.is_none(&2, T.Ts, deadline_at)
        && Maybe.is_none(&2, T.EndReason, end_reason)
        && U32.is_zero(blitz_streak)
        && Maybe.is_none(&2, U32, wheel_seed)
        && Maybe.is_none(&2, T.Ts, started_at)

def pack_choice_clean(st: T.RoomState) -> Bool:
  match st:
    case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, pack_vote_deadline, chosen_pack_id, _, _, _, _, _, _, _, _, _, _}:
      Maybe.is_none(&2, T.Ts, pack_vote_deadline)
        && Maybe.is_some(&2, String, chosen_pack_id)

def empty_room_clean(+st: T.RoomState) -> Bool:
  match st:
    case T.RoomState{players, host_id, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, +teams, _, _, _, _, _, _}:
      List.is_empty(&2, T.StoredPlayer, players)
        && Maybe.is_none(&2, String, host_id)
        && T.kv_is_empty(T.TeamId, teams)
        && lobby_reset_clean(st)

def ghost_plan_total(plan: T.GhostSweepPlan) -> Nat:
  match plan:
    case T.GhostSweepPlan{ghosts, kept, _}:
      Nat.add(str_list_len(ghosts), str_list_len(kept))
