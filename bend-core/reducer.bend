import Base
import ./types.bend as T
import ./laws_kernel.bend as K
import ./ghost_sweep.bend as G
import ./rng.bend as R
import ./codec.bend as C

# Exact 1:1 pure deterministic port of shared/core/reducer.ts.
# Zero I/O, zero clocks, zero callbacks, zero @unsafe/foreign/holes,
# zero computed matches.

# --- Tiny Control-Flow Helpers ---

def cond(-A: Type, c: Bool, t: Unit -> A, f: Unit -> A) -> A:
  match c:
    case True{}:
      t(Unit{})
    case False{}:
      f(Unit{})

def pick_u32(c: Bool, a: U32, b: U32) -> U32:
  Bool.pick(U32, c, a, b)

def u32_sub_clamp(+a: U32, +b: U32) -> U32:
  pick_u32(U32.is_ge(a, b), (a - b : U32), 0)

def pick_maybe_ts(c: Bool, a: Maybe<&2, T.Ts>, b: Maybe<&2, T.Ts>) -> Maybe<&2, T.Ts>:
  Bool.pick(Maybe<&2, T.Ts>, c, a, b)

def pick_state(c: Bool, a: T.RoomState, b: T.RoomState) -> T.RoomState:
  Bool.pick(T.RoomState, c, a, b)

def pick_str(c: Bool, a: String, b: String) -> String:
  Bool.pick(String, c, a, b)

def pick_maybe_str(c: Bool, a: Maybe<&2, String>, b: Maybe<&2, String>) -> Maybe<&2, String>:
  Bool.pick(Maybe<&2, String>, c, a, b)

def pick_effs(c: Bool, a: List<&2, T.RoomEffect>, b: List<&2, T.RoomEffect>) -> List<&2, T.RoomEffect>:
  Bool.pick(List<&2, T.RoomEffect>, c, a, b)

def pick_evts(c: Bool, a: List<&2, T.RoomEvent>, b: List<&2, T.RoomEvent>) -> List<&2, T.RoomEvent>:
  Bool.pick(List<&2, T.RoomEvent>, c, a, b)

def pick_strs(c: Bool, a: List<&2, String>, b: List<&2, String>) -> List<&2, String>:
  Bool.pick(List<&2, String>, c, a, b)

def pick_bool(c: Bool, a: Bool, b: Bool) -> Bool:
  Bool.pick(Bool, c, a, b)

# --- State Field Helpers ---

def initial_state(rng_seed: U32) -> T.RoomState:
  K.empty_room_state(rng_seed)

def get_players(st: T.RoomState) -> List<&2, T.StoredPlayer>:
  match st: case T.RoomState{p, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: p

def get_host_id(st: T.RoomState) -> Maybe<&2, String>:
  match st: case T.RoomState{_, h, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: h

def get_last_host_id(st: T.RoomState) -> Maybe<&2, String>:
  match st: case T.RoomState{_, _, h, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: h

def get_round_host_id(st: T.RoomState) -> Maybe<&2, String>:
  match st: case T.RoomState{_, _, _, h, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: h

def get_phase(st: T.RoomState) -> T.Phase:
  match st: case T.RoomState{_, _, _, _, p, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: p

def get_pack_id(st: T.RoomState) -> Maybe<&2, String>:
  match st: case T.RoomState{_, _, _, _, _, p, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: p

def get_order(st: T.RoomState) -> List<&2, String>:
  match st: case T.RoomState{_, _, _, _, _, _, o, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: o

def get_order_index(st: T.RoomState) -> Maybe<&2, U32>:
  match st: case T.RoomState{_, _, _, _, _, _, _, i, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: i

def get_found(st: T.RoomState) -> List<&2, String>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, f, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: f

def get_heat(st: T.RoomState) -> List<&2, T.KVEntry<U32>>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, h, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: h

def get_tallies(st: T.RoomState) -> List<&2, T.KVEntry<T.PlayerTally>>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, t, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: t

def get_found_by(st: T.RoomState) -> List<&2, T.KVEntry<String>>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, f, _, _, _, _, _, _, _, _, _, _, _, _, _, _}: f

def get_lobby_votes(st: T.RoomState) -> List<&2, String>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, v, _, _, _, _, _, _, _, _, _, _, _, _, _}: v

def get_pack_votes(st: T.RoomState) -> List<&2, T.KVEntry<String>>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, v, _, _, _, _, _, _, _, _, _, _, _, _}: v

def get_pack_vote_deadline(st: T.RoomState) -> Maybe<&2, T.Ts>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, d, _, _, _, _, _, _, _, _, _, _, _}: d

def get_chosen_pack_id(st: T.RoomState) -> Maybe<&2, String>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, c, _, _, _, _, _, _, _, _, _, _}: c

def get_config(st: T.RoomState) -> T.CoreRoundConfig:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, c, _, _, _, _, _, _, _}: c

def get_teams(st: T.RoomState) -> List<&2, T.KVEntry<T.TeamId>>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, t, _, _, _, _, _, _}: t

def get_deadline_at(st: T.RoomState) -> Maybe<&2, T.Ts>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, d, _, _, _, _, _}: d

def get_blitz_streak(st: T.RoomState) -> U32:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, s, _, _, _}: s

def get_started_at(st: T.RoomState) -> Maybe<&2, T.Ts>:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, s, _}: s

def get_rng_state(st: T.RoomState) -> U32:
  match st: case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, r}: r

def config_mode(c: T.CoreRoundConfig) -> T.GameMode:
  match c: case T.CoreRoundConfig{m, _, _, _, _, _}: m

def config_timer(c: T.CoreRoundConfig) -> T.TimerMode:
  match c: case T.CoreRoundConfig{_, t, _, _, _, _}: t

def config_time_limit_sec(c: T.CoreRoundConfig) -> Maybe<&2, U32>:
  match c: case T.CoreRoundConfig{_, _, l, _, _, _}: l

def config_hints(c: T.CoreRoundConfig) -> Bool:
  match c: case T.CoreRoundConfig{_, _, _, h, _, _}: h

def game_mode_eq(a: T.GameMode, b: T.GameMode) -> Bool:
  match a b:
    case T.Coop{} T.Coop{}: True{}
    case T.Versus{} T.Versus{}: True{}
    case _ _: False{}

def timer_mode_eq(a: T.TimerMode, b: T.TimerMode) -> Bool:
  match a b:
    case T.Stopwatch{} T.Stopwatch{}: True{}
    case T.Blitz{} T.Blitz{}: True{}
    case _ _: False{}

def set_players(st: T.RoomState, v: List<&2, T.StoredPlayer>) -> T.RoomState:
  match st:
    case T.RoomState{_, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{v, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_host_id(st: T.RoomState, v: Maybe<&2, String>) -> T.RoomState:
  match st:
    case T.RoomState{p, _, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, v, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_host_change(st: T.RoomState, last_h: Maybe<&2, String>, new_h: Maybe<&2, String>) -> T.RoomState:
  match st:
    case T.RoomState{p, _, _, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, new_h, last_h, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_lobby_votes(st: T.RoomState, v: List<&2, String>) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, _, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, v, pv, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_pack_votes(st: T.RoomState, v: List<&2, T.KVEntry<String>>) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, _, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, v, pvd, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_pack_vote_deadline(st: T.RoomState, v: Maybe<&2, T.Ts>) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, _, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, v, cp, hi, ts, cf, te, dl, er, bs, ws, sa, rs}

def set_teams(st: T.RoomState, v: List<&2, T.KVEntry<T.TeamId>>) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, _, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, v, dl, er, bs, ws, sa, rs}

def set_teams_and_rng(st: T.RoomState, v: List<&2, T.KVEntry<T.TeamId>>, r: U32) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, _, dl, er, bs, ws, sa, _}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, hi, ts, cf, v, dl, er, bs, ws, sa, r}

def set_config_and_hints(st: T.RoomState, +c: T.CoreRoundConfig) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, _, ts, _, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, f, he, ta, fb, lv, pv, pvd, cp, config_hints(c), ts, c, te, dl, er, bs, ws, sa, rs}

def set_advance(st: T.RoomState, idx: U32, now_ms: T.Ts) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, _, f, he, ta, fb, lv, pv, pvd, cp, hi, _, cf, te, dl, er, bs, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, Some{idx}, f, he, ta, fb, lv, pv, pvd, cp, hi, Some{now_ms}, cf, te, dl, er, bs, ws, sa, rs}

def set_verdict_fields(
  st: T.RoomState,
  found: List<&2, String>,
  heat: List<&2, T.KVEntry<U32>>,
  tallies: List<&2, T.KVEntry<T.PlayerTally>>,
  found_by: List<&2, T.KVEntry<String>>,
  deadline_at: Maybe<&2, T.Ts>,
  blitz_streak: U32
) -> T.RoomState:
  match st:
    case T.RoomState{p, h, lh, rh, ph, pk, o, oi, _, _, _, _, lv, pv, pvd, cp, hi, ts, cf, te, _, er, _, ws, sa, rs}:
      T.RoomState{p, h, lh, rh, ph, pk, o, oi, found, heat, tallies, found_by, lv, pv, pvd, cp, hi, ts, cf, te, deadline_at, er, blitz_streak, ws, sa, rs}

# --- Small Helpers ---

def reject_result(st: T.RoomState, +to_id: String, +reason: String) -> T.ReduceResult:
  T.ReduceResult{
    st,
    T.EvtRejected{to_id, reason} <> Nil{},
    T.EffSend{to_id, T.MsgRejected{reason}} <> Nil{}
  }

def noop_result(st: T.RoomState) -> T.ReduceResult:
  T.ReduceResult{st, Nil{}, Nil{}}

def is_host(+st: T.RoomState, +sender_id: String) -> Bool:
  T.maybe_str_is_eq(get_host_id(st), sender_id)

def broadcast_snapshot_eff(+st: T.RoomState, now_ms: T.Ts, with_order: Bool, except_id: Maybe<&2, String>) -> T.RoomEffect:
  T.EffBroadcast{T.MsgSnapshot{C.encode_snapshot(st, now_ms, with_order)}, except_id}

def append_result(+ev0: List<&2, T.RoomEvent>, +ef0: List<&2, T.RoomEffect>, res: T.ReduceResult) -> T.ReduceResult:
  match res:
    case T.ReduceResult{st, ev1, ef1}:
      T.ReduceResult{st, List.append(&2, T.RoomEvent, ev0, ev1), List.append(&2, T.RoomEffect, ef0, ef1)}

def list_all_in_step(ok: Bool, rest: Bool) -> Bool:
  match ok:
    case False{}: False{}
    case True{}: rest

def list_all_in(xs: List<&2, String>, +haystack: List<&2, String>) -> Bool:
  match xs:
    case Nil{}: True{}
    case h <> t:
      list_all_in_step(T.str_list_contains(haystack, h), list_all_in(t, haystack))

def is_unanimous_list_step(player_ids: List<&2, String>, +votes: List<&2, String>, empty: Bool) -> Bool:
  match empty:
    case True{}: False{}
    case False{}: list_all_in(player_ids, votes)

def is_unanimous_list(+votes: List<&2, String>, +player_ids: List<&2, String>) -> Bool:
  is_unanimous_list_step(player_ids, votes, List.is_empty(&2, String, player_ids))

def unanimous_lobby_vote(+st: T.RoomState) -> Bool:
  is_unanimous_list(get_lobby_votes(st), T.players_ids(get_players(st)))

def unanimous_pack_vote(+st: T.RoomState) -> Bool:
  is_unanimous_list(T.kv_keys(String, get_pack_votes(st)), T.players_ids(get_players(st)))

def sum_tallies_go(ts: List<&2, T.KVEntry<T.PlayerTally>>, acc: U32) -> U32:
  match ts:
    case Nil{}: acc
    case T.KV{_, T.PlayerTally{c, m}} <> t:
      sum_tallies_go(t, ((acc + c : U32) + m : U32))

def sum_tallies(ts: List<&2, T.KVEntry<T.PlayerTally>>) -> U32:
  sum_tallies_go(ts, 0)

def stamped_seconds_opt(started_at: Maybe<&2, T.Ts>, now_ms: T.Ts) -> T.SignedTs:
  match started_at:
    case None{}: T.SPos{T.ts_zero()}
    case Some{sa}: T.ts_diff_sec_round(now_ms, sa)

def stamped_seconds_or(started_at: Maybe<&2, T.Ts>, now_ms: T.Ts, fallback: T.SignedTs) -> T.SignedTs:
  match started_at:
    case None{}: fallback
    case Some{sa}: T.ts_diff_sec_round(now_ms, sa)

# --- Config Patching ---

def apply_mode_patch(current: T.GameMode, patch_mode: Maybe<&2, String>) -> T.GameMode:
  match patch_mode:
    case None{}: current
    case Some{m}: C.parse_game_mode(m)

def apply_timer_patch(current: T.TimerMode, patch_timer: Maybe<&2, String>) -> T.TimerMode:
  match patch_timer:
    case None{}: current
    case Some{tm}: C.parse_timer_mode(tm)

def apply_time_limit(timer: T.TimerMode, cur_lim: Maybe<&2, U32>, patch_lim: Maybe<&2, U32>) -> Maybe<&2, U32>:
  +raw = Maybe.default(&2, U32, Maybe.or(&2, U32, patch_lim, cur_lim), 60)
  C.sanitize_time_limit_for_timer(timer, raw)

def apply_hints_from_mode_vs(cur_hints: Bool, +m: String) -> Bool:
  pick_bool(String.eq(m, "versus"), False{}, pick_bool(String.eq(m, "coop"), True{}, cur_hints))

def apply_hints_patch(cur_hints: Bool, patch_hints: Maybe<&2, Bool>, patch_mode: Maybe<&2, String>) -> Bool:
  match patch_hints patch_mode:
    case Some{h} _: h
    case None{} None{}: cur_hints
    case None{} Some{+m}: apply_hints_from_mode_vs(cur_hints, m)

def apply_strikes_patch(cur_strikes: Maybe<&2, U32>, patch_strikes: Maybe<&2, U32>, clear_strikes: Bool) -> Maybe<&2, U32>:
  match clear_strikes:
    case True{}: None{}
    case False{}: Maybe.or(&2, U32, patch_strikes, cur_strikes)

def apply_modifier_patch(cur_mod: Maybe<&2, T.MapModifier>, patch_mod: Maybe<&2, String>) -> Maybe<&2, T.MapModifier>:
  match patch_mod:
    case None{}: cur_mod
    case Some{m}: C.parse_modifier(m)

def apply_config_patch(current: T.CoreRoundConfig, patch: T.CoreRoundConfigPatch) -> T.CoreRoundConfig:
  match current patch:
    case T.CoreRoundConfig{cm, ct, cl, ch, cs, cmod} T.CoreRoundConfigPatch{+pm, pt, pl, ph, ps, pcs, pmod}:
      +mode = apply_mode_patch(cm, pm)
      +timer = apply_timer_patch(ct, pt)
      T.CoreRoundConfig{
        mode,
        timer,
        apply_time_limit(timer, cl, pl),
        apply_hints_patch(ch, ph, pm),
        apply_strikes_patch(cs, ps, pcs),
        apply_modifier_patch(cmod, pmod)
      }

# --- Shared Transitions ---

def reset_to_lobby(st: T.RoomState, now_ms: T.Ts) -> T.ReduceResult:
  +next = K.clear_round_fields_for_lobby(st)
  T.ReduceResult{
    next,
    T.EvtReturnedToLobby{} <> Nil{},
    T.EffCancelTimer{T.BlitzTimeoutTimer{}}
      <> T.EffCancelTimer{T.PackVoteTimer{}}
      <> T.EffPersist{}
      <> broadcast_snapshot_eff(next, now_ms, False{}, None{})
      <> Nil{}
  }

def resolve_pack_choice_pair(+st: T.RoomState, +tickets: List<&2, String>, now_ms: T.Ts, room_id: Maybe<&2, String>, picked: String & U32) -> T.ReduceResult:
  (+chosen, next_rng) = picked
  +next = K.clear_ballot_for_choice(st, chosen, next_rng)
  +len = T.str_list_len_u32(tickets)
  T.ReduceResult{
    next,
    T.EvtPackChosen{chosen, len} <> Nil{},
    T.EffCancelTimer{T.PackVoteTimer{}}
      <> T.EffPersist{}
      <> T.EffLog{"pack_chosen", T.LogPackChosen{chosen, len, room_id}}
      <> broadcast_snapshot_eff(next, now_ms, False{}, None{})
      <> Nil{}
  }

def resolve_pack_choice_nonempty(+st: T.RoomState, +tickets: List<&2, String>, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  resolve_pack_choice_pair(st, tickets, now_ms, room_id, R.pick_ticket_pure(tickets, get_rng_state(st)))

def resolve_pack_choice_step(+st: T.RoomState, tickets: List<&2, String>, now_ms: T.Ts, room_id: Maybe<&2, String>, empty: Bool) -> T.ReduceResult:
  match empty:
    case True{}:
      T.ReduceResult{
        set_pack_vote_deadline(st, None{}),
        Nil{},
        T.EffCancelTimer{T.PackVoteTimer{}} <> T.EffPersist{} <> Nil{}
      }
    case False{}:
      resolve_pack_choice_nonempty(st, tickets, now_ms, room_id)

def resolve_pack_choice(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  +tickets = T.kv_values(String, get_pack_votes(st))
  resolve_pack_choice_step(st, tickets, now_ms, room_id, List.is_empty(&2, String, tickets))

def end_by_timeout_pair(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, rng_pair: U32 & U32) -> T.ReduceResult:
  (+wheel_seed, next_rng) = rng_pair
  +next = K.clear_round_fields_for_victory(st, T.Timeout{}, wheel_seed, next_rng)
  +secs = stamped_seconds_opt(get_started_at(st), now_ms)
  +guesses = sum_tallies(get_tallies(st))
  +found_count = T.str_list_len_u32(get_found(st))
  +pack_id = get_pack_id(st)
  T.ReduceResult{
    next,
    T.EvtRoundCompleted{pack_id, secs, guesses, T.Timeout{}, wheel_seed, found_count} <> Nil{},
    T.EffCancelTimer{T.BlitzTimeoutTimer{}}
      <> T.EffPersist{}
      <> T.EffLog{"round_complete", T.LogRoundTimeout{pack_id, secs, guesses, room_id}}
      <> T.EffBroadcast{T.MsgWin{secs, guesses, wheel_seed, T.Timeout{}, found_count}, None{}}
      <> Nil{}
  }

def end_by_timeout_go(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  end_by_timeout_pair(st, now_ms, room_id, R.step_rng_u32(get_rng_state(st)))

def end_by_timeout_phase(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, phase: T.Phase, has_dl: Bool) -> T.ReduceResult:
  match phase has_dl:
    case T.Playing{} True{}:
      end_by_timeout_go(st, now_ms, room_id)
    case _ _:
      noop_result(st)

def end_by_timeout(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  end_by_timeout_phase(st, now_ms, room_id, get_phase(st), Maybe.is_some(&2, T.Ts, get_deadline_at(st)))

# --- removeSeat ---

def remove_seat_leave_logs(departed: Maybe<&2, T.StoredPlayer>, +pid: String, now_ms: T.Ts, room_id: Maybe<&2, String>) -> List<&2, T.RoomEvent> & List<&2, T.RoomEffect>:
  match departed:
    case None{}:
      (Nil{}, Nil{})
    case Some{T.StoredPlayer{_, +name, _, joined_at, _}}:
      +secs = T.ts_diff_sec_round(now_ms, joined_at)
      (
        T.EvtPlayerLeft{pid, name, secs} <> Nil{},
        T.EffLog{"player_leave", T.LogPlayerLeave{pid, name, secs, room_id}} <> Nil{}
      )

def remove_seat_cancel_pv(empty_pv: Bool, single_no_choice: Bool) -> List<&2, T.RoomEffect>:
  effs1 = pick_effs(empty_pv, T.EffCancelTimer{T.PackVoteTimer{}} <> Nil{}, Nil{})
  effs2 = pick_effs(single_no_choice, T.EffCancelTimer{T.PackVoteTimer{}} <> Nil{}, Nil{})
  List.append(&2, T.RoomEffect, effs1, effs2)

type HostTransfer is Data:
  HostTransfer{state: T.RoomState, events: List<&2, T.RoomEvent>, effects: List<&2, T.RoomEffect>}

type VerdictApplied is Data:
  VerdictApplied{
    found: List<&2, String>,
    heat: List<&2, T.KVEntry<U32>>,
    tallies: List<&2, T.KVEntry<T.PlayerTally>>,
    found_by: List<&2, T.KVEntry<String>>
  }

type BlitzUpdated is Data:
  BlitzUpdated{deadline_at: Maybe<&2, T.Ts>, delta: Maybe<&2, T.SignedU32>, streak: U32}

def remove_seat_host_transfer(+st: T.RoomState, +pid: String, is_leaving_host: Bool) -> HostTransfer:
  match is_leaving_host:
    case False{}:
      HostTransfer{st, Nil{}, Nil{}}
    case True{}:
      +new_hid_opt = T.players_first_id(get_players(st))
      +new_hid = Maybe.default(&2, String, new_hid_opt, "")
      HostTransfer{
        set_host_change(st, Some{pid}, new_hid_opt),
        T.EvtHostChanged{new_hid_opt} <> Nil{},
        T.EffBroadcast{T.MsgHost{new_hid}, None{}} <> Nil{}
      }

def remove_seat_after_host(
  +st: T.RoomState,
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  +ev_pre: List<&2, T.RoomEvent>,
  +ef_pre: List<&2, T.RoomEffect>,
  not_lobby: Bool,
  unanimous_lv: Bool,
  lobby_resolve: Bool
) -> T.ReduceResult:
  match not_lobby unanimous_lv:
    case True{} True{}:
      append_result(ev_pre, ef_pre, reset_to_lobby(st, now_ms))
    case _ _:
      cond(T.ReduceResult, lobby_resolve,
        u => append_result(ev_pre, ef_pre, resolve_pack_choice(st, now_ms, room_id)),
        u => T.ReduceResult{
          st,
          ev_pre,
          List.append(&2, T.RoomEffect, ef_pre, T.EffPersist{} <> broadcast_snapshot_eff(st, now_ms, False{}, None{}) <> Nil{})
        })

def remove_seat_nonempty_host(
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  ev_l: List<&2, T.RoomEvent>,
  ef_l: List<&2, T.RoomEffect>,
  ef_pv: List<&2, T.RoomEffect>,
  ht: HostTransfer
) -> T.ReduceResult:
  match ht:
    case HostTransfer{+st2, ev_h, ef_h}:
      +ev_pre = List.append(&2, T.RoomEvent, ev_l, ev_h)
      +ef_pre = List.append(&2, T.RoomEffect, ef_l, List.append(&2, T.RoomEffect, ef_pv, ef_h))
      +not_lobby = Bool.not(T.phase_eq(get_phase(st2), T.Lobby{}))
      +unanimous_lv = unanimous_lobby_vote(st2)
      +lobby_resolve = Bool.and(
        Bool.and(T.phase_eq(get_phase(st2), T.Lobby{}), Maybe.is_none(&2, String, get_chosen_pack_id(st2))),
        Bool.and(Maybe.is_some(&2, T.Ts, get_pack_vote_deadline(st2)), unanimous_pack_vote(st2))
      )
      remove_seat_after_host(st2, now_ms, room_id, ev_pre, ef_pre, not_lobby, unanimous_lv, lobby_resolve)

def remove_seat_nonempty(
  +st0: T.RoomState,
  +pid: String,
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  ev_l: List<&2, T.RoomEvent>,
  ef_l: List<&2, T.RoomEffect>
) -> T.ReduceResult:
  +lv = T.str_list_remove(get_lobby_votes(st0), pid)
  +pv = T.kv_del(String, get_pack_votes(st0), pid)
  +tm = T.kv_del(T.TeamId, get_teams(st0), pid)
  +empty_pv = T.kv_is_empty(String, pv)
  +single_no_choice = Bool.and(U32.is_le(T.players_len_u32(get_players(st0)), 1), Maybe.is_none(&2, String, get_chosen_pack_id(st0)))
  +next_dl = pick_maybe_ts(Bool.or(empty_pv, single_no_choice), None{}, get_pack_vote_deadline(st0))
  +st1 = set_pack_vote_deadline(set_teams(set_pack_votes(set_lobby_votes(st0, lv), pv), tm), next_dl)
  +ef_pv = remove_seat_cancel_pv(empty_pv, single_no_choice)
  remove_seat_nonempty_host(now_ms, room_id, ev_l, ef_l, ef_pv, remove_seat_host_transfer(st1, pid, T.maybe_str_is_eq(get_host_id(st1), pid)))

def remove_seat_empty_step(
  +st_after_rem: T.RoomState,
  +pid: String,
  now_ms: T.Ts,
  room_id: Maybe<&2, String>,
  ev_l: List<&2, T.RoomEvent>,
  ef_l: List<&2, T.RoomEffect>,
  is_empty: Bool
) -> T.ReduceResult & Bool:
  match is_empty:
    case True{}:
      (
        T.ReduceResult{
          initial_state(get_rng_state(st_after_rem)),
          List.append(&2, T.RoomEvent, ev_l, T.EvtRoomEmptied{} <> Nil{}),
          List.append(&2, T.RoomEffect, ef_l,
            T.EffCancelTimer{T.PackVoteTimer{}}
              <> T.EffCancelTimer{T.BlitzTimeoutTimer{}}
              <> T.EffCancelTimer{T.MaintenanceTimer{}}
              <> T.EffTeardown{}
              <> Nil{})
        },
        True{}
      )
    case False{}:
      (remove_seat_nonempty(st_after_rem, pid, now_ms, room_id, ev_l, ef_l), False{})

def remove_seat_with_logs(
  +st_rem: T.RoomState,
  +pid: String,
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  is_empty: Bool,
  logs: List<&2, T.RoomEvent> & List<&2, T.RoomEffect>
) -> T.ReduceResult & Bool:
  (ev_l, ef_l) = logs
  remove_seat_empty_step(st_rem, pid, now_ms, room_id, ev_l, ef_l, is_empty)

def remove_seat(+st: T.RoomState, +pid: String, +now_ms: T.Ts, +room_id: Maybe<&2, String>) -> T.ReduceResult & Bool:
  departed = T.players_find(get_players(st), pid)
  +rem_players = T.players_remove(get_players(st), pid)
  +st_rem = set_players(st, rem_players)
  remove_seat_with_logs(st_rem, pid, now_ms, room_id, List.is_empty(&2, T.StoredPlayer, rem_players), remove_seat_leave_logs(departed, pid, now_ms, room_id))

# --- Timer Due Helpers ---

def resolve_pack_votes_if_due_go(+st: T.RoomState, +now_ms: T.Ts, +room_id: Maybe<&2, String>, dl_opt: Maybe<&2, T.Ts>) -> T.ReduceResult:
  match dl_opt:
    case None{}: noop_result(st)
    case Some{dl}:
      cond(T.ReduceResult, T.ts_lt(now_ms, dl),
        u => noop_result(st),
        u => resolve_pack_choice(st, now_ms, room_id))

def resolve_pack_votes_if_due_check(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, eligible: Bool) -> T.ReduceResult:
  match eligible:
    case False{}: noop_result(st)
    case True{}: resolve_pack_votes_if_due_go(st, now_ms, room_id, get_pack_vote_deadline(st))

def resolve_pack_votes_if_due(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  eligible = Bool.and(T.phase_eq(get_phase(st), T.Lobby{}), Maybe.is_none(&2, String, get_chosen_pack_id(st)))
  resolve_pack_votes_if_due_check(st, now_ms, room_id, eligible)

def resolve_timeout_if_due_cmp(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, +dl: T.Ts, is_before: Bool) -> T.ReduceResult:
  match is_before:
    case True{}:
      T.ReduceResult{st, Nil{}, T.EffScheduleTimer{T.BlitzTimeoutTimer{}, dl, True{}} <> Nil{}}
    case False{}:
      end_by_timeout(st, now_ms, room_id)

def resolve_timeout_if_due_dl(+st: T.RoomState, +now_ms: T.Ts, room_id: Maybe<&2, String>, dl_opt: Maybe<&2, T.Ts>) -> T.ReduceResult:
  match dl_opt:
    case None{}: noop_result(st)
    case Some{+dl}: resolve_timeout_if_due_cmp(st, now_ms, room_id, dl, T.ts_lt(now_ms, dl))

def resolve_timeout_if_due_phase(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, is_playing: Bool) -> T.ReduceResult:
  match is_playing:
    case False{}: noop_result(st)
    case True{}: resolve_timeout_if_due_dl(st, now_ms, room_id, get_deadline_at(st))

def resolve_timeout_if_due(+st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  resolve_timeout_if_due_phase(st, now_ms, room_id, T.phase_eq(get_phase(st), T.Playing{}))

# --- reconcileGhosts ---

def apply_ghost_stamps(stamps: List<&2, T.GhostStamp>, players: List<&2, T.StoredPlayer>) -> List<&2, T.StoredPlayer>:
  match stamps:
    case Nil{}: players
    case T.GhostStamp{pid, at_ms} <> t:
      apply_ghost_stamps(t, T.players_replace_last_seen(players, pid, at_ms))

def fst_result(pair: T.ReduceResult & Bool) -> T.ReduceResult:
  (res, _) = pair
  res

def evict_ghosts_go_step(
  ev_acc: List<&2, T.RoomEvent>,
  ef_acc: List<&2, T.RoomEffect>,
  pair: T.ReduceResult & Bool
) -> T.ReduceResult & Bool:
  (T.ReduceResult{st2, ev1, ef1}, emptied) = pair
  (T.ReduceResult{st2, List.append(&2, T.RoomEvent, ev_acc, ev1), List.append(&2, T.RoomEffect, ef_acc, ef1)}, emptied)

def evict_ghosts_one(
  +pid: String,
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  acc: T.ReduceResult & Bool
) -> T.ReduceResult & Bool:
  (T.ReduceResult{+st, +ev_acc, +ef_acc}, stopped) = acc
  cond(T.ReduceResult & Bool, Bool.or(stopped, List.is_empty(&2, T.StoredPlayer, get_players(st))),
    u => (T.ReduceResult{st, ev_acc, ef_acc}, True{}),
    u => evict_ghosts_go_step(ev_acc, ef_acc, remove_seat(st, pid, now_ms, room_id)))

def evict_ghosts_loop(
  ghosts: List<&2, String>,
  +now_ms: T.Ts,
  +room_id: Maybe<&2, String>,
  acc: T.ReduceResult & Bool
) -> T.ReduceResult:
  match ghosts:
    case Nil{}: fst_result(acc)
    case pid <> t:
      evict_ghosts_loop(t, now_ms, room_id, evict_ghosts_one(pid, now_ms, room_id, acc))

def evict_ghosts_go(ghosts: List<&2, String>, st: T.RoomState, now_ms: T.Ts, room_id: Maybe<&2, String>, ev_acc: List<&2, T.RoomEvent>, ef_acc: List<&2, T.RoomEffect>) -> T.ReduceResult:
  evict_ghosts_loop(ghosts, now_ms, room_id, (T.ReduceResult{st, ev_acc, ef_acc}, False{}))

def reconcile_ghosts_nonempty_plan(+st: T.RoomState, +now_ms: T.Ts, +room_id: Maybe<&2, String>, plan: T.GhostSweepPlan) -> T.ReduceResult:
  match plan:
    case T.GhostSweepPlan{+ghosts, _, +stamps}:
      +st_stamped = set_players(st, apply_ghost_stamps(stamps, get_players(st)))
      cond(T.ReduceResult, List.is_empty(&2, String, ghosts),
        u => cond(T.ReduceResult, List.is_empty(&2, T.GhostStamp, stamps),
          u2 => noop_result(st_stamped),
          u2 => T.ReduceResult{st_stamped, Nil{}, T.EffPersist{} <> Nil{}}),
        u => evict_ghosts_go(ghosts, st_stamped, now_ms, room_id, Nil{}, Nil{}))

def reconcile_ghosts_step(+st: T.RoomState, live_ids: List<&2, String>, +now_ms: T.Ts, room_id: Maybe<&2, String>, is_empty: Bool) -> T.ReduceResult:
  match is_empty:
    case True{}: noop_result(st)
    case False{}:
      plan = G.plan_ghost_sweep_pure(get_players(st), live_ids, now_ms, T.ghost_grace_ms(), T.ghost_stamp_interval_ms())
      reconcile_ghosts_nonempty_plan(st, now_ms, room_id, plan)

def reconcile_ghosts(+st: T.RoomState, live_ids: List<&2, String>, now_ms: T.Ts, room_id: Maybe<&2, String>) -> T.ReduceResult:
  reconcile_ghosts_step(st, live_ids, now_ms, room_id, List.is_empty(&2, T.StoredPlayer, get_players(st)))

# --- Command Handlers ---

def sanitize_join_name(raw: String) -> String:
  +trimmed = String.take(String.trim(raw), T.max_name_length())
  pick_str(String.is_empty(trimmed), "Player", trimmed)

def sanitize_join_avatar(av_opt: Maybe<&2, String>) -> Maybe<&2, String>:
  match av_opt:
    case None{}: None{}
    case Some{+av}:
      pick_maybe_str(
        Bool.and(String.starts_with(av, "https://"), Nat.is_le(String.length(av), T.max_avatar_length())),
        Some{av},
        None{}
      )

def join_assign_team_step(+st: T.RoomState, +pid: String, needs_team: Bool) -> T.RoomState:
  match needs_team:
    case False{}: st
    case True{}:
      +tm = get_teams(st)
      +team = R.assign_next_team(tm, T.players_ids(get_players(st)))
      set_teams(st, T.kv_set(T.TeamId, tm, pid, team))

def target_host_for_phase(+st: T.RoomState, phase: T.Phase) -> Maybe<&2, String>:
  match phase:
    case T.Lobby{}: get_last_host_id(st)
    case _: get_round_host_id(st)

def join_check_reclaim(+st: T.RoomState, +pid: String) -> Bool:
  +elected = Maybe.is_none(&2, String, get_host_id(st))
  +not_host = Bool.not(T.maybe_str_is_eq(get_host_id(st), pid))
  +target_host = target_host_for_phase(st, get_phase(st))
  Bool.or(elected, Bool.and(not_host, T.maybe_str_is_eq(target_host, pid)))

def join_finish_emit(
  +st3: T.RoomState,
  +pid: String,
  +name: String,
  returning: Bool,
  +now_ms: T.Ts,
  ev_log: List<&2, T.RoomEvent>,
  ef_log: List<&2, T.RoomEffect>,
  ev_h: List<&2, T.RoomEvent>,
  ef_h: List<&2, T.RoomEffect>,
  ef_pv: List<&2, T.RoomEffect>
) -> T.ReduceResult:
  events = List.append(&2, T.RoomEvent, List.append(&2, T.RoomEvent, ev_log, T.EvtPlayerJoined{pid, name, returning} <> Nil{}), ev_h)
  ef_after_send = List.append(&2, T.RoomEffect, ef_h, broadcast_snapshot_eff(st3, now_ms, False{}, Some{pid}) <> Nil{})
  ef_tail = List.append(&2, T.RoomEffect,
    T.EffPersist{} <> T.EffSend{pid, T.MsgWelcome{pid, C.encode_snapshot(st3, now_ms, True{})}} <> Nil{},
    ef_after_send)
  effects = List.append(&2, T.RoomEffect, ef_log, List.append(&2, T.RoomEffect, ef_pv, ef_tail))
  T.ReduceResult{st3, events, effects}

def join_finish_pv(
  +st2: T.RoomState,
  +pid: String,
  +name: String,
  returning: Bool,
  +now_ms: T.Ts,
  ev_log: List<&2, T.RoomEvent>,
  ef_log: List<&2, T.RoomEffect>,
  ev_h: List<&2, T.RoomEvent>,
  ef_h: List<&2, T.RoomEffect>
) -> T.ReduceResult:
  +schedule_pv = Bool.and(
    Bool.and(T.phase_eq(get_phase(st2), T.Lobby{}), Maybe.is_none(&2, String, get_chosen_pack_id(st2))),
    Bool.and(Maybe.is_none(&2, T.Ts, get_pack_vote_deadline(st2)),
      Bool.and(Bool.not(T.kv_is_empty(String, get_pack_votes(st2))), U32.is_gt(T.players_len_u32(get_players(st2)), 1)))
  )
  +pv_dl = T.ts_add_u32(now_ms, T.pack_vote_window_ms())
  +st3 = pick_state(schedule_pv, set_pack_vote_deadline(st2, Some{pv_dl}), st2)
  +ef_pv = pick_effs(schedule_pv, T.EffScheduleTimer{T.PackVoteTimer{}, pv_dl, False{}} <> Nil{}, Nil{})
  join_finish_emit(st3, pid, name, returning, now_ms, ev_log, ef_log, ev_h, ef_h, ef_pv)

def join_finish_host(
  +st1: T.RoomState,
  +pid: String,
  +name: String,
  returning: Bool,
  +now_ms: T.Ts,
  ev_log: List<&2, T.RoomEvent>,
  ef_log: List<&2, T.RoomEffect>
) -> T.ReduceResult:
  +host_changed = join_check_reclaim(st1, pid)
  +st2 = pick_state(host_changed, set_host_id(st1, Some{pid}), st1)
  +ev_h = pick_evts(host_changed, T.EvtHostChanged{Some{pid}} <> Nil{}, Nil{})
  +ef_h = pick_effs(host_changed, T.EffBroadcast{T.MsgHost{pid}, None{}} <> Nil{}, Nil{})
  join_finish_pv(st2, pid, name, returning, now_ms, ev_log, ef_log, ev_h, ef_h)

def handle_join_finish(+st0: T.RoomState, +pid: String, +name: String, returning: Bool, +now_ms: T.Ts, ev_log: List<&2, T.RoomEvent>, ef_log: List<&2, T.RoomEffect>) -> T.ReduceResult:
  +needs_team = Bool.and(game_mode_eq(config_mode(get_config(st0)), T.Versus{}), Bool.not(T.kv_has(T.TeamId, get_teams(st0), pid)))
  join_finish_host(join_assign_team_step(st0, pid, needs_team), pid, name, returning, now_ms, ev_log, ef_log)

def handle_join_new(+st: T.RoomState, +pid: String, +name: String, avatar: Maybe<&2, String>, room_id: Maybe<&2, String>, +now_ms: T.Ts, full: Bool) -> T.ReduceResult:
  match full:
    case True{}: reject_result(st, pid, "room-full")
    case False{}:
      handle_join_finish(
        set_players(st, T.players_snoc(get_players(st), T.StoredPlayer{pid, name, avatar, now_ms, Some{now_ms}})),
        pid, name, False{}, now_ms, Nil{}, T.EffLog{"player_join", T.LogPlayerJoin{pid, name, room_id}} <> Nil{}
      )

def handle_join(+st: T.RoomState, +pid: String, raw_name: String, raw_avatar: Maybe<&2, String>, room_id: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  +name = sanitize_join_name(raw_name)
  +avatar = sanitize_join_avatar(raw_avatar)
  +returning = T.players_has(get_players(st), pid)
  cond(T.ReduceResult, returning,
    u =>
      st1 = set_players(st, T.players_update_returning(get_players(st), pid, name, avatar, now_ms))
      handle_join_finish(st1, pid, name, True{}, now_ms, Nil{}, Nil{}),
    u =>
      handle_join_new(st, pid, name, avatar, room_id, now_ms, U32.is_ge(T.players_len_u32(get_players(st)), T.max_participants())))

def handle_leave(+st: T.RoomState, +pid: String, +room_id: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, T.players_has(get_players(st), pid),
    u => fst_result(remove_seat(st, pid, now_ms, room_id)),
    u => noop_result(st))

def handle_guess(+st: T.RoomState, +sender_id: String, +feature_id: String) -> T.ReduceResult:
  cond(T.ReduceResult, T.players_has(get_players(st), sender_id),
    u => cond(T.ReduceResult, Bool.or(String.is_empty(feature_id), Nat.is_gt(String.length(feature_id), T.max_guess_id_length())),
      u2 => reject_result(st, sender_id, "invalid guess"),
      u2 => T.ReduceResult{
        st,
        T.EvtGuessRelayed{sender_id, feature_id} <> Nil{},
        T.EffBroadcast{T.MsgGuess{feature_id, sender_id}, None{}} <> Nil{}
      }),
    u => reject_result(st, sender_id, "hello required"))

# --- Start Handler ---

def order_entries_valid(order: List<&2, String>) -> Bool:
  match order:
    case Nil{}: True{}
    case +h <> t:
      list_all_in_step(
        Bool.and(Bool.not(String.is_empty(h)), Nat.is_le(String.length(h), T.max_order_id_length())),
        order_entries_valid(t)
      )

def check_allowed_opt(order: List<&2, String>, allowed_opt: Maybe<&2, List<&2, String>>) -> Bool:
  match allowed_opt:
    case None{}: True{}
    case Some{allowed}: list_all_in(order, allowed)

def check_features_allowed(order: List<&2, String>, pack_features: Maybe<&2, List<&2, T.KVEntry<List<&2, String>>>>, +pack_id: String) -> Bool:
  match pack_features:
    case None{}: True{}
    case Some{tbl}: check_allowed_opt(order, T.kv_get(List<&2, String>, tbl, pack_id))

def pick_hints_default(hints_opt: Maybe<&2, Bool>) -> Bool:
  match hints_opt:
    case Some{False{}}: False{}
    case _: True{}

def set_hints_only(cur: T.CoreRoundConfig, next_hints: Bool) -> T.CoreRoundConfig:
  match cur:
    case T.CoreRoundConfig{m, t, l, _, s, mod}:
      T.CoreRoundConfig{m, t, l, next_hints, s, mod}

def start_apply_config(cur: T.CoreRoundConfig, hints_opt: Maybe<&2, Bool>, cfg_patch_opt: Maybe<&2, T.CoreRoundConfigPatch>) -> T.CoreRoundConfig:
  match cfg_patch_opt:
    case Some{patch}: apply_config_patch(cur, patch)
    case None{}: set_hints_only(cur, pick_hints_default(hints_opt))

def start_clamp_coop(single_player: Bool, cfg: T.CoreRoundConfig) -> T.CoreRoundConfig:
  match single_player cfg:
    case False{} _: cfg
    case True{} T.CoreRoundConfig{_, t, l, h, s, mod}:
      T.CoreRoundConfig{T.Coop{}, t, l, h, s, mod}

def start_prepare_teams(+teams: List<&2, T.KVEntry<T.TeamId>>, +player_ids: List<&2, String>, +rng_state: U32, is_versus: Bool) -> List<&2, T.KVEntry<T.TeamId>> & U32:
  match is_versus:
    case False{}: (teams, rng_state)
    case True{}:
      +pop = R.ensure_teams_populated(teams, player_ids)
      +vals = T.kv_values(T.TeamId, pop)
      cond(List<&2, T.KVEntry<T.TeamId>> & U32,
        Bool.and(T.list_has_team(vals, T.Red{}), T.list_has_team(vals, T.Blue{})),
        u => (pop, rng_state),
        u => R.balance_teams_pure(player_ids, rng_state))

def start_timer_eff(dl_opt: Maybe<&2, T.Ts>) -> List<&2, T.RoomEffect>:
  match dl_opt:
    case Some{dl}: T.EffPersist{} <> T.EffScheduleTimer{T.BlitzTimeoutTimer{}, dl, True{}} <> Nil{}
    case None{}: T.EffCancelTimer{T.BlitzTimeoutTimer{}} <> T.EffPersist{} <> Nil{}

def handle_start_commit_emit(
  +next_state: T.RoomState,
  +pack_id: String,
  +order: List<&2, String>,
  +mode: T.GameMode,
  +timer: T.TimerMode,
  +now_ms: T.Ts,
  +dl_opt: Maybe<&2, T.Ts>
) -> T.ReduceResult:
  ef_timer = start_timer_eff(dl_opt)
  effects = List.append(&2, T.RoomEffect,
    T.EffCancelTimer{T.PackVoteTimer{}} <> Nil{},
    List.append(&2, T.RoomEffect, ef_timer, broadcast_snapshot_eff(next_state, now_ms, True{}, None{}) <> Nil{}))
  T.ReduceResult{
    next_state,
    T.EvtRoundStarted{pack_id, T.str_list_len_u32(order), mode, timer} <> Nil{},
    effects
  }

def handle_start_commit_build(
  +st: T.RoomState,
  +sender_id: String,
  +pack_id: String,
  +order: List<&2, String>,
  +cfg0: T.CoreRoundConfig,
  +mode: T.GameMode,
  +timer: T.TimerMode,
  +hints: Bool,
  +now_ms: T.Ts,
  next_teams: List<&2, T.KVEntry<T.TeamId>>,
  next_rng: U32,
  +dl_opt: Maybe<&2, T.Ts>
) -> T.ReduceResult:
  handle_start_commit_emit(
    T.RoomState{
      get_players(st),
      get_host_id(st),
      get_last_host_id(st),
      Some{sender_id},
      T.Playing{},
      Some{pack_id},
      order,
      Some{0},
      Nil{},
      Nil{},
      Nil{},
      Nil{},
      Nil{},
      Nil{},
      None{},
      None{},
      hints,
      Some{now_ms},
      cfg0,
      next_teams,
      dl_opt,
      None{},
      0,
      None{},
      Some{now_ms},
      next_rng
    },
    pack_id, order, mode, timer, now_ms, dl_opt
  )

def handle_start_with_teams(
  +st: T.RoomState,
  +sender_id: String,
  +pack_id: String,
  +order: List<&2, String>,
  +cfg0: T.CoreRoundConfig,
  +mode: T.GameMode,
  +timer: T.TimerMode,
  +hints: Bool,
  +now_ms: T.Ts,
  team_pair: List<&2, T.KVEntry<T.TeamId>> & U32
) -> T.ReduceResult:
  (next_teams, next_rng) = team_pair
  +limit_sec = Maybe.default(&2, U32, config_time_limit_sec(cfg0), 60)
  +limit_ms = (limit_sec * 1000 : U32)
  +dl_opt = pick_maybe_ts(timer_mode_eq(timer, T.Blitz{}), Some{T.ts_add_u32(now_ms, limit_ms)}, None{})
  handle_start_commit_build(st, sender_id, pack_id, order, cfg0, mode, timer, hints, now_ms, next_teams, next_rng, dl_opt)

def handle_start_commit(
  +st: T.RoomState,
  +sender_id: String,
  +pack_id: String,
  +order: List<&2, String>,
  hints_opt: Maybe<&2, Bool>,
  cfg_patch_opt: Maybe<&2, T.CoreRoundConfigPatch>,
  +now_ms: T.Ts
) -> T.ReduceResult:
  +cfg0 = start_clamp_coop(U32.is_lt(T.players_len_u32(get_players(st)), 2), start_apply_config(get_config(st), hints_opt, cfg_patch_opt))
  +mode = config_mode(cfg0)
  +timer = config_timer(cfg0)
  +hints = config_hints(cfg0)
  handle_start_with_teams(st, sender_id, pack_id, order, cfg0, mode, timer, hints, now_ms,
    start_prepare_teams(get_teams(st), T.players_ids(get_players(st)), get_rng_state(st), game_mode_eq(mode, T.Versus{})))

def handle_start(
  +st: T.RoomState,
  +sender_id: String,
  +pack_id: String,
  +order: List<&2, String>,
  +hints_opt: Maybe<&2, Bool>,
  +cfg_patch_opt: Maybe<&2, T.CoreRoundConfigPatch>,
  +env: T.CoreEnv
) -> T.ReduceResult:
  match env:
    case T.CoreEnv{+now_ms, +valid_pack_ids, +pack_feature_ids}:
      +bad_basic = Bool.or(
        Bool.or(String.is_empty(pack_id), List.is_empty(&2, String, order)),
        Bool.or(Nat.is_gt(List.length(&2, String, order), T.max_order_length()), Bool.not(order_entries_valid(order)))
      )
      cond(T.ReduceResult, is_host(st, sender_id),
        u => cond(T.ReduceResult, bad_basic,
          u2 => reject_result(st, sender_id, "invalid start"),
          u2 => cond(T.ReduceResult, T.str_list_contains(valid_pack_ids, pack_id),
            u3 => cond(T.ReduceResult, T.str_list_has_dups(order),
              u4 => reject_result(st, sender_id, "duplicate order entries"),
              u4 => cond(T.ReduceResult, check_features_allowed(order, pack_feature_ids, pack_id),
                u5 => handle_start_commit(st, sender_id, pack_id, order, hints_opt, cfg_patch_opt, now_ms),
                u5 => reject_result(st, sender_id, "unknown feature in order"))),
            u3 => reject_result(st, sender_id, "invalid pack"))),
        u => reject_result(st, sender_id, "not-host"))

# --- Verdict Handler ---

def sanitize_lockout(li: T.LockoutInput) -> Maybe<&2, U32>:
  match li:
    case T.LockNone{}: None{}
    case T.LockInvalid{}: None{}
    case T.LockMs{+ms}:
      Bool.pick(Maybe<&2, U32>, Bool.and(U32.is_gt(ms, 0), U32.is_le(ms, T.max_lockout_ms())), Some{ms}, None{})

def blitz_delta_for(correct: Bool, next_streak: U32) -> T.SignedU32:
  match correct:
    case False{}: T.SU32Neg{T.blitz_miss_ms()}
    case True{}:
      Bool.pick(T.SignedU32, U32.is_ge(next_streak, 2), T.SU32Pos{T.blitz_combo_hit_ms()}, T.SU32Pos{T.blitz_hit_ms()})

def apply_signed_delta_to_ts(base: T.Ts, delta: T.SignedU32) -> T.Ts:
  match delta:
    case T.SU32Pos{v}: T.ts_add_u32(base, v)
    case T.SU32Neg{v}: T.ts_sub_u32(base, v)

def verdict_bump_heat(+heat: List<&2, T.KVEntry<U32>>, target_opt: Maybe<&2, String>) -> List<&2, T.KVEntry<U32>>:
  match target_opt:
    case None{}: heat
    case Some{+tgt}:
      +prev_h = Maybe.default(&2, U32, T.kv_get(U32, heat, tgt), 0)
      T.kv_set(U32, heat, tgt, (prev_h + 1 : U32))

def verdict_apply_tally(
  +st: T.RoomState,
  +feature_id: String,
  +by_player: String,
  correct: Bool,
  tally: T.PlayerTally
) -> VerdictApplied:
  match correct tally:
    case True{} T.PlayerTally{+tc, +tm}:
      VerdictApplied{
        K.claim_str(feature_id, get_found(st)),
        get_heat(st),
        T.kv_set(T.PlayerTally, get_tallies(st), by_player, T.PlayerTally{(tc + 1 : U32), tm}),
        T.kv_set(String, get_found_by(st), feature_id, by_player)
      }
    case False{} T.PlayerTally{+tc, +tm}:
      VerdictApplied{
        get_found(st),
        verdict_bump_heat(get_heat(st), C.snap_target(get_order(st), get_order_index(st))),
        T.kv_set(T.PlayerTally, get_tallies(st), by_player, T.PlayerTally{tc, (tm + 1 : U32)}),
        get_found_by(st)
      }

def verdict_blitz_step(
  +cfg: T.CoreRoundConfig,
  +dl_opt: Maybe<&2, T.Ts>,
  cur_streak: U32,
  +correct: Bool,
  now_ms: T.Ts,
  is_blitz: Bool
) -> BlitzUpdated:
  match dl_opt is_blitz:
    case Some{dl} True{}:
      +next_streak = pick_u32(correct, (cur_streak + 1 : U32), 0)
      +delta = blitz_delta_for(correct, next_streak)
      +limit_ms = (Maybe.default(&2, U32, config_time_limit_sec(cfg), 60) * 1000 : U32)
      +cap_ms = U32.max((limit_ms * 2 : U32), 180000)
      +next_dl = T.ts_min(T.ts_add_u32(now_ms, cap_ms), apply_signed_delta_to_ts(dl, delta))
      BlitzUpdated{Some{next_dl}, Some{delta}, next_streak}
    case _ _:
      BlitzUpdated{dl_opt, None{}, cur_streak}

def verdict_after_blitz(
  +st1: T.RoomState,
  +ev0: List<&2, T.RoomEvent>,
  +ef0: List<&2, T.RoomEffect>,
  +now_ms: T.Ts,
  is_blitz: Bool,
  dl_n: Maybe<&2, T.Ts>
) -> T.ReduceResult:
  match is_blitz dl_n:
    case True{} Some{+dl}:
      cond(T.ReduceResult, T.ts_le(dl, now_ms),
        u => append_result(ev0, ef0, end_by_timeout(st1, now_ms, None{})),
        u => T.ReduceResult{
          st1,
          ev0,
          List.append(&2, T.RoomEffect, ef0, T.EffScheduleTimer{T.BlitzTimeoutTimer{}, T.ts_max(T.ts_add_u32(now_ms, 100), dl), True{}} <> Nil{})
        })
    case _ _:
      T.ReduceResult{st1, ev0, ef0}

def verdict_commit_emit(
  +st1: T.RoomState,
  +feature_id: String,
  +by_player: String,
  +correct: Bool,
  +rem: U32,
  +out_dl: Maybe<&2, T.Ts>,
  +has_delta: Bool,
  +delta_opt: Maybe<&2, T.SignedU32>,
  +lockout_opt: Maybe<&2, U32>,
  +now_ms: T.Ts,
  +is_blitz: Bool,
  +dl_n: Maybe<&2, T.Ts>
) -> T.ReduceResult:
  ev0 = {T.EvtVerdictRecorded{T.CoreGuessOutcome{feature_id, by_player, correct, rem, out_dl, delta_opt, lockout_opt}, False{}} <> Nil{} : List<&2, T.RoomEvent>}
  ef0 = {T.EffPersist{} <> T.EffBroadcast{T.MsgVerdict{T.WireGuessOutcome{feature_id, by_player, correct, rem, out_dl, has_delta, delta_opt, lockout_opt}}, None{}} <> Nil{} : List<&2, T.RoomEffect>}
  verdict_after_blitz(st1, ev0, ef0, now_ms, is_blitz, dl_n)

def verdict_commit_2(
  +st: T.RoomState,
  +feature_id: String,
  +by_player: String,
  +correct: Bool,
  lockout_in: T.LockoutInput,
  +now_ms: T.Ts,
  +is_blitz: Bool,
  +found_n: List<&2, String>,
  heat_n: List<&2, T.KVEntry<U32>>,
  tallies_n: List<&2, T.KVEntry<T.PlayerTally>>,
  fb_n: List<&2, T.KVEntry<String>>,
  blitz_pair: BlitzUpdated
) -> T.ReduceResult:
  match blitz_pair:
    case BlitzUpdated{+dl_n, +delta_opt, +streak_n}:
      +st1 = set_verdict_fields(st, found_n, heat_n, tallies_n, fb_n, dl_n, streak_n)
      +lockout_opt = sanitize_lockout(lockout_in)
      +rem = u32_sub_clamp(T.str_list_len_u32(get_order(st)), T.str_list_len_u32(found_n))
      +has_delta = Maybe.is_some(&2, T.SignedU32, delta_opt)
      +out_dl = pick_maybe_ts(has_delta, dl_n, None{})
      verdict_commit_emit(st1, feature_id, by_player, correct, rem, out_dl, has_delta, delta_opt, lockout_opt, now_ms, is_blitz, dl_n)

def verdict_commit_1(
  +st: T.RoomState,
  +feature_id: String,
  +by_player: String,
  +correct: Bool,
  lockout_in: T.LockoutInput,
  +now_ms: T.Ts,
  applied: VerdictApplied
) -> T.ReduceResult:
  match applied:
    case VerdictApplied{+found_n, heat_n, tallies_n, fb_n}:
      +is_blitz = timer_mode_eq(config_timer(get_config(st)), T.Blitz{})
      verdict_commit_2(st, feature_id, by_player, correct, lockout_in, now_ms, is_blitz, found_n, heat_n, tallies_n, fb_n,
        verdict_blitz_step(get_config(st), get_deadline_at(st), get_blitz_streak(st), correct, now_ms, is_blitz))

def verdict_commit(
  +st: T.RoomState,
  +feature_id: String,
  +by_player: String,
  +correct: Bool,
  lockout_in: T.LockoutInput,
  +now_ms: T.Ts
) -> T.ReduceResult:
  verdict_commit_1(st, feature_id, by_player, correct, lockout_in, now_ms,
    verdict_apply_tally(st, feature_id, by_player, correct, T.tally_default(T.kv_get(T.PlayerTally, get_tallies(st), by_player))))

def verdict_check_expired_dl(dl_opt: Maybe<&2, T.Ts>, +now_ms: T.Ts) -> Bool:
  match dl_opt:
    case None{}: False{}
    case Some{dl}: T.ts_ge(now_ms, dl)

def verdict_check_expired(+st: T.RoomState, +now_ms: T.Ts) -> Bool:
  verdict_check_expired_dl(get_deadline_at(st), now_ms)

def handle_verdict_body(
  +st: T.RoomState,
  +sender_id: String,
  +feature_id: String,
  +by_player: String,
  +correct: Bool,
  +lockout_in: T.LockoutInput,
  +now_ms: T.Ts
) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u => cond(T.ReduceResult, T.players_has(get_players(st), by_player),
      u2 => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Playing{}),
        u3 => cond(T.ReduceResult, verdict_check_expired(st, now_ms),
          u4 => end_by_timeout(st, now_ms, None{}),
          u4 => cond(T.ReduceResult, Bool.and(correct, Bool.not(T.str_list_contains(get_order(st), feature_id))),
            u5 => reject_result(st, sender_id, "feature not in order"),
            u5 => cond(T.ReduceResult, Bool.and(correct, T.str_list_contains(get_found(st), feature_id)),
              u6 =>
                +rem = u32_sub_clamp(T.str_list_len_u32(get_order(st)), T.str_list_len_u32(get_found(st)))
                T.ReduceResult{
                  st,
                  T.EvtVerdictRecorded{T.CoreGuessOutcome{feature_id, by_player, True{}, rem, None{}, None{}, None{}}, True{}} <> Nil{},
                  T.EffBroadcast{T.MsgVerdict{T.WireGuessOutcome{feature_id, by_player, True{}, rem, None{}, False{}, None{}, None{}}}, None{}} <> Nil{}
                },
              u6 => verdict_commit(st, feature_id, by_player, correct, lockout_in, now_ms)))),
        u3 => noop_result(st)),
      u2 => reject_result(st, sender_id, "unknown player")),
    u => reject_result(st, sender_id, "not-host"))

def handle_verdict(+st: T.RoomState, +sender_id: String, outcome: T.CoreGuessOutcomeInput, +now_ms: T.Ts) -> T.ReduceResult:
  match outcome:
    case T.CoreGuessOutcomeInput{fid, bp, c, _, li}:
      handle_verdict_body(st, sender_id, fid, bp, c, li, now_ms)

# --- Advance Handler ---

def advance_le_cur(cur_opt: Maybe<&2, U32>, +idx: U32) -> Bool:
  match cur_opt:
    case None{}: False{}
    case Some{cur}: U32.is_le(idx, cur)

def advance_target_found(target_opt: Maybe<&2, String>, +found: List<&2, String>) -> Bool:
  match target_opt:
    case None{}: False{}
    case Some{tgt}: T.str_list_contains(found, tgt)

def handle_advance_idx(+st: T.RoomState, +sender_id: String, +idx: U32, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, advance_le_cur(get_order_index(st), idx),
    u => noop_result(st),
    u =>
      +order_len = T.str_list_len_u32(get_order(st))
      +already_found = advance_target_found(T.str_list_get_u32(get_order(st), idx), get_found(st))
      cond(T.ReduceResult, U32.is_ge(idx, order_len),
        u2 => reject_result(st, sender_id, "invalid advance"),
        u2 => cond(T.ReduceResult, K.can_advance_to(U32.to_nat(idx), U32.to_nat(order_len), already_found),
          u3 =>
            +next = set_advance(st, idx, now_ms)
            T.ReduceResult{
              next,
              T.EvtTargetAdvanced{idx} <> Nil{},
              T.EffPersist{} <> broadcast_snapshot_eff(next, now_ms, False{}, None{}) <> Nil{}
            },
          u3 => reject_result(st, sender_id, "target already found"))))

def handle_advance_parsed(+st: T.RoomState, +sender_id: String, idx_in: T.AdvanceIndex, +now_ms: T.Ts) -> T.ReduceResult:
  match idx_in:
    case T.AdvInvalid{}: reject_result(st, sender_id, "invalid advance")
    case T.AdvNeg{}: noop_result(st)
    case T.AdvTooBig{}: reject_result(st, sender_id, "invalid advance")
    case T.AdvU32{idx}: handle_advance_idx(st, sender_id, idx, now_ms)

def handle_advance(+st: T.RoomState, +sender_id: String, +idx_in: T.AdvanceIndex, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Playing{}),
      u2 => handle_advance_parsed(st, sender_id, idx_in, now_ms),
      u2 => noop_result(st)),
    u => reject_result(st, sender_id, "not-host"))

# --- Win Handler ---

def win_log_row(name: String, tally: T.PlayerTally) -> T.LogPlayerRow:
  match tally:
    case T.PlayerTally{c, m}: T.LogPlayerRow{name, c, m}

def win_log_players(players: List<&2, T.StoredPlayer>, +tallies: List<&2, T.KVEntry<T.PlayerTally>>) -> List<&2, T.LogPlayerRow>:
  match players:
    case Nil{}: Nil{}
    case T.StoredPlayer{pid, name, _, _, _} <> t:
      win_log_row(name, T.tally_default(T.kv_get(T.PlayerTally, tallies, pid))) <> win_log_players(t, tallies)

def handle_win_pair(
  +st: T.RoomState,
  +secs: T.SignedTs,
  +guesses: U32,
  +found_len: U32,
  room_id: Maybe<&2, String>,
  rng_pair: U32 & U32
) -> T.ReduceResult:
  (+wheel_seed, next_rng) = rng_pair
  +next = K.clear_round_fields_for_victory(st, T.Cleared{}, wheel_seed, next_rng)
  +pack_id = get_pack_id(st)
  log_rows = win_log_players(get_players(st), get_tallies(st))
  T.ReduceResult{
    next,
    T.EvtRoundCompleted{pack_id, secs, guesses, T.Cleared{}, wheel_seed, found_len} <> Nil{},
    T.EffCancelTimer{T.BlitzTimeoutTimer{}}
      <> T.EffPersist{}
      <> T.EffLog{"round_complete", T.LogRoundCleared{pack_id, secs, guesses, log_rows, room_id}}
      <> T.EffBroadcast{T.MsgWin{secs, guesses, wheel_seed, T.Cleared{}, found_len}, None{}}
      <> Nil{}
  }

def handle_win(+st: T.RoomState, +sender_id: String, +fallback_secs: T.SignedTs, +guesses: U32, +room_id: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u =>
      +found_len = T.str_list_len_u32(get_found(st))
      +order_len = T.str_list_len_u32(get_order(st))
      cond(T.ReduceResult, Bool.or(Bool.not(T.phase_eq(get_phase(st), T.Playing{})), U32.is_lt(found_len, order_len)),
        u2 => reject_result(st, sender_id, "win not earned"),
        u2 =>
          +secs = stamped_seconds_or(get_started_at(st), now_ms, fallback_secs)
          handle_win_pair(st, secs, guesses, found_len, room_id, R.step_rng_u32(get_rng_state(st)))),
    u => reject_result(st, sender_id, "not-host"))

# --- Lobby / VoteLobby / PackVote ---

def handle_lobby(+st: T.RoomState, +sender_id: String, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Lobby{}),
      u2 => noop_result(st),
      u2 => reset_to_lobby(st, now_ms)),
    u => reject_result(st, sender_id, "not-host"))

def filter_players_in_votes_step(+id: String, +rest: List<&2, String>, keep: Bool) -> List<&2, String>:
  match keep:
    case True{}: id <> rest
    case False{}: rest

def filter_players_in_votes(players: List<&2, T.StoredPlayer>, +votes: List<&2, String>) -> List<&2, String>:
  match players:
    case Nil{}: Nil{}
    case T.StoredPlayer{+id, _, _, _, _} <> t:
      filter_players_in_votes_step(id, filter_players_in_votes(t, votes), T.str_list_contains(votes, id))

def handle_vote_lobby(+st: T.RoomState, +sender_id: String, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, T.players_has(get_players(st), sender_id),
    u => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Lobby{}),
      u2 => noop_result(st),
      u2 =>
        +cur_votes = get_lobby_votes(st)
        +raw_next = pick_strs(T.str_list_contains(cur_votes, sender_id), K.remove_str(sender_id, cur_votes), T.str_list_snoc(cur_votes, sender_id))
        +next_votes = filter_players_in_votes(get_players(st), raw_next)
        +next_st = set_lobby_votes(st, next_votes)
        cond(T.ReduceResult, unanimous_lobby_vote(next_st),
          u3 => reset_to_lobby(next_st, now_ms),
          u3 => T.ReduceResult{
            next_st,
            Nil{},
            T.EffPersist{} <> broadcast_snapshot_eff(next_st, now_ms, False{}, None{}) <> Nil{}
          })),
    u => reject_result(st, sender_id, "hello required"))

def handle_pack_vote_multi(+st: T.RoomState, +now_ms: T.Ts, +room_id: Maybe<&2, String>) -> T.ReduceResult:
  +need_timer = Maybe.is_none(&2, T.Ts, get_pack_vote_deadline(st))
  +pv_dl = T.ts_add_u32(now_ms, T.pack_vote_window_ms())
  +st1 = pick_state(need_timer, set_pack_vote_deadline(st, Some{pv_dl}), st)
  +ef_timer = pick_effs(need_timer, T.EffScheduleTimer{T.PackVoteTimer{}, pv_dl, False{}} <> Nil{}, Nil{})
  cond(T.ReduceResult, unanimous_pack_vote(st1),
    u => append_result(Nil{}, ef_timer, resolve_pack_choice(st1, now_ms, room_id)),
    u => T.ReduceResult{
      st1,
      Nil{},
      List.append(&2, T.RoomEffect, ef_timer, T.EffPersist{} <> broadcast_snapshot_eff(st1, now_ms, False{}, None{}) <> Nil{})
    })

def handle_pack_vote(+st: T.RoomState, +sender_id: String, +pack_id: String, +room_id: Maybe<&2, String>, +env: T.CoreEnv) -> T.ReduceResult:
  match env:
    case T.CoreEnv{+now_ms, +valid_pack_ids, _}:
      cond(T.ReduceResult, T.players_has(get_players(st), sender_id),
        u => cond(T.ReduceResult, Bool.or(Bool.not(T.phase_eq(get_phase(st), T.Lobby{})), Maybe.is_some(&2, String, get_chosen_pack_id(st))),
          u2 => noop_result(st),
          u2 => cond(T.ReduceResult, T.str_list_contains(valid_pack_ids, pack_id),
            u3 =>
              +same_vote = Bool.and(
                T.maybe_str_is_eq(T.kv_get(String, get_pack_votes(st), sender_id), pack_id),
                Maybe.is_some(&2, T.Ts, get_pack_vote_deadline(st))
              )
              cond(T.ReduceResult, same_vote,
                u4 => noop_result(st),
                u4 =>
                  +st1 = set_pack_votes(st, T.kv_set(String, get_pack_votes(st), sender_id, pack_id))
                  cond(T.ReduceResult, U32.is_le(T.players_len_u32(get_players(st1)), 1),
                    u5 => T.ReduceResult{
                      st1,
                      Nil{},
                      T.EffPersist{} <> broadcast_snapshot_eff(st1, now_ms, False{}, None{}) <> Nil{}
                    },
                    u5 => handle_pack_vote_multi(st1, now_ms, room_id))),
            u3 => reject_result(st, sender_id, "invalid pack vote"))),
        u => reject_result(st, sender_id, "hello required"))

# --- Config / Teams / TimerFired ---

def handle_set_config(+st: T.RoomState, +sender_id: String, +patch: T.CoreRoundConfigPatch, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Lobby{}),
      u2 =>
        +cfg = apply_config_patch(get_config(st), patch)
        +st1 = set_config_and_hints(st, cfg)
        +st2 = pick_state(
          game_mode_eq(config_mode(cfg), T.Versus{}),
          set_teams(st1, R.ensure_teams_populated(get_teams(st1), T.players_ids(get_players(st1)))),
          st1
        )
        T.ReduceResult{
          st2,
          T.EvtConfigUpdated{cfg} <> Nil{},
          T.EffPersist{} <> broadcast_snapshot_eff(st2, now_ms, False{}, None{}) <> Nil{}
        },
      u2 => noop_result(st)),
    u => reject_result(st, sender_id, "not-host"))

def parse_team_str(+s: String) -> Maybe<&2, T.TeamId>:
  Bool.pick(Maybe<&2, T.TeamId>, String.eq(s, "red"), Some{T.Red{}},
    Bool.pick(Maybe<&2, T.TeamId>, String.eq(s, "blue"), Some{T.Blue{}}, None{}))

def handle_set_team_parsed(+st: T.RoomState, +sender_id: String, team_opt: Maybe<&2, T.TeamId>, +target_opt: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  match team_opt:
    case None{}: reject_result(st, sender_id, "invalid team")
    case Some{+team}:
      +target = Maybe.default(&2, String, target_opt, sender_id)
      cond(T.ReduceResult, T.players_has(get_players(st), target),
        u => cond(T.ReduceResult, Bool.and(Bool.not(String.eq(target, sender_id)), Bool.not(is_host(st, sender_id))),
          u2 => reject_result(st, sender_id, "not-host"),
          u2 =>
            +next_teams = T.kv_set(T.TeamId, get_teams(st), target, team)
            +next_st = set_teams(st, next_teams)
            T.ReduceResult{
              next_st,
              T.EvtTeamsUpdated{next_teams} <> Nil{},
              T.EffPersist{} <> broadcast_snapshot_eff(next_st, now_ms, False{}, None{}) <> Nil{}
            }),
        u => reject_result(st, sender_id, "unknown player"))

def handle_set_team(+st: T.RoomState, +sender_id: String, +team_str: String, +target_opt: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Lobby{}),
    u => handle_set_team_parsed(st, sender_id, parse_team_str(team_str), target_opt, now_ms),
    u => noop_result(st))

def handle_balance_teams_pair(+st: T.RoomState, +now_ms: T.Ts, pair: List<&2, T.KVEntry<T.TeamId>> & U32) -> T.ReduceResult:
  (+balanced, next_rng) = pair
  +next_st = set_teams_and_rng(st, balanced, next_rng)
  T.ReduceResult{
    next_st,
    T.EvtTeamsUpdated{balanced} <> Nil{},
    T.EffPersist{} <> broadcast_snapshot_eff(next_st, now_ms, False{}, None{}) <> Nil{}
  }

def handle_balance_teams(+st: T.RoomState, +sender_id: String, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, is_host(st, sender_id),
    u => cond(T.ReduceResult, T.phase_eq(get_phase(st), T.Lobby{}),
      u2 => handle_balance_teams_pair(st, now_ms, R.balance_teams_pure(T.players_ids(get_players(st)), get_rng_state(st))),
      u2 => noop_result(st)),
    u => reject_result(st, sender_id, "not-host"))

def timer_ghost_step(+st2: T.RoomState, live_opt: Maybe<&2, List<&2, String>>, +now_ms: T.Ts, +room_id: Maybe<&2, String>) -> T.ReduceResult:
  match live_opt:
    case None{}: noop_result(st2)
    case Some{live_ids}: reconcile_ghosts(st2, live_ids, now_ms, room_id)

def timer_finish_step(+st3: T.RoomState, +ev_all: List<&2, T.RoomEvent>, +ef_pre: List<&2, T.RoomEffect>, +now_ms: T.Ts) -> T.ReduceResult:
  ef_all = pick_effs(
    List.is_empty(&2, T.StoredPlayer, get_players(st3)),
    ef_pre,
    List.append(&2, T.RoomEffect, ef_pre, T.EffScheduleTimer{T.MaintenanceTimer{}, T.ts_add_u32(now_ms, T.alarm_interval_ms()), True{}} <> Nil{})
  )
  T.ReduceResult{st3, ev_all, ef_all}

def timer_after_ghosts(ev12: List<&2, T.RoomEvent>, ef12: List<&2, T.RoomEffect>, +now_ms: T.Ts, res3: T.ReduceResult) -> T.ReduceResult:
  match res3:
    case T.ReduceResult{st3, ev3, ef3}:
      timer_finish_step(st3, List.append(&2, T.RoomEvent, ev12, ev3), List.append(&2, T.RoomEffect, ef12, ef3), now_ms)

def timer_after_timeout(ev1: List<&2, T.RoomEvent>, ef1: List<&2, T.RoomEffect>, live_opt: Maybe<&2, List<&2, String>>, +room_id: Maybe<&2, String>, +now_ms: T.Ts, res2: T.ReduceResult) -> T.ReduceResult:
  match res2:
    case T.ReduceResult{st2, ev2, ef2}:
      timer_after_ghosts(List.append(&2, T.RoomEvent, ev1, ev2), List.append(&2, T.RoomEffect, ef1, ef2), now_ms, timer_ghost_step(st2, live_opt, now_ms, room_id))

def timer_after_pv(live_opt: Maybe<&2, List<&2, String>>, +room_id: Maybe<&2, String>, +now_ms: T.Ts, res1: T.ReduceResult) -> T.ReduceResult:
  match res1:
    case T.ReduceResult{st1, ev1, ef1}:
      timer_after_timeout(ev1, ef1, live_opt, room_id, now_ms, resolve_timeout_if_due(st1, now_ms, room_id))

def handle_timer_fired(+st: T.RoomState, +live_opt: Maybe<&2, List<&2, String>>, +room_id: Maybe<&2, String>, +now_ms: T.Ts) -> T.ReduceResult:
  cond(T.ReduceResult, List.is_empty(&2, T.StoredPlayer, get_players(st)),
    u => T.ReduceResult{initial_state(get_rng_state(st)), Nil{}, T.EffTeardown{} <> Nil{}},
    u => timer_after_pv(live_opt, room_id, now_ms, resolve_pack_votes_if_due(st, now_ms, room_id)))

# --- Main Reducer Entrypoint ---

def reduce_cmd(state: T.RoomState, cmd: T.RoomCommand, +env: T.CoreEnv, +now_ms: T.Ts) -> T.ReduceResult:
  match cmd:
    case T.CmdJoin{pid, name, av, rid}: handle_join(state, pid, name, av, rid, now_ms)
    case T.CmdLeave{pid, rid}: handle_leave(state, pid, rid, now_ms)
    case T.CmdStart{sid, pk, ord, hi, cfg}: handle_start(state, sid, pk, ord, hi, cfg, env)
    case T.CmdGuess{sid, fid}: handle_guess(state, sid, fid)
    case T.CmdVerdict{sid, out}: handle_verdict(state, sid, out, now_ms)
    case T.CmdAdvance{sid, idx}: handle_advance(state, sid, idx, now_ms)
    case T.CmdWin{sid, secs, gs, rid}: handle_win(state, sid, secs, gs, rid, now_ms)
    case T.CmdLobby{sid}: handle_lobby(state, sid, now_ms)
    case T.CmdVoteLobby{sid}: handle_vote_lobby(state, sid, now_ms)
    case T.CmdPackVote{sid, pk, rid}: handle_pack_vote(state, sid, pk, rid, env)
    case T.CmdPackVoteResolve{rid}: resolve_pack_votes_if_due(state, now_ms, rid)
    case T.CmdSetConfig{sid, cfg}: handle_set_config(state, sid, cfg, now_ms)
    case T.CmdSetTeam{sid, team, tgt}: handle_set_team(state, sid, team, tgt, now_ms)
    case T.CmdBalanceTeams{sid}: handle_balance_teams(state, sid, now_ms)
    case T.CmdBlitzTimeout{rid}: resolve_timeout_if_due(state, now_ms, rid)
    case T.CmdReconcileGhosts{live, rid}: reconcile_ghosts(state, live, now_ms, rid)
    case T.CmdTimerFired{_, live_opt, rid}: handle_timer_fired(state, live_opt, rid, now_ms)

def reduce(state: T.RoomState, cmd: T.RoomCommand, +env: T.CoreEnv) -> T.ReduceResult:
  match env:
    case T.CoreEnv{+now_ms, _, _}:
      reduce_cmd(state, cmd, env, now_ms)
