import Base
import ./types.bend as T

# Snapshot and persistence codecs mirroring shared/core/codec.ts 1:1.

def parse_game_mode_step(is_vs: Bool) -> T.GameMode:
  match is_vs:
    case True{}:
      T.Versus{}
    case False{}:
      T.Coop{}

def parse_game_mode(s: String) -> T.GameMode:
  parse_game_mode_step(String.eq(s, "versus"))

def parse_timer_mode_step(is_blitz: Bool) -> T.TimerMode:
  match is_blitz:
    case True{}:
      T.Blitz{}
    case False{}:
      T.Stopwatch{}

def parse_timer_mode(s: String) -> T.TimerMode:
  parse_timer_mode_step(String.eq(s, "blitz"))

def parse_modifier_normal(is_normal: Bool) -> Maybe<&2, T.MapModifier>:
  match is_normal:
    case True{}:
      Some{T.ModNormal{}}
    case False{}:
      None{}

def parse_modifier_fog_c(+s: String, is_fog: Bool) -> Maybe<&2, T.MapModifier>:
  match is_fog:
    case True{}:
      Some{T.ModFog{}}
    case False{}:
      parse_modifier_normal(String.eq(s, "normal"))

def parse_modifier_borderless(+s: String, is_b: Bool) -> Maybe<&2, T.MapModifier>:
  match is_b:
    case True{}:
      Some{T.ModBorderless{}}
    case False{}:
      parse_modifier_fog_c(s, String.eq(s, "fog"))

def parse_modifier(+s: String) -> Maybe<&2, T.MapModifier>:
  parse_modifier_borderless(s, String.eq(s, "borderless"))

def sanitize_blitz_limit_90(is90: Bool) -> U32:
  match is90:
    case True{}:
      90
    case False{}:
      60

def sanitize_blitz_limit_60(+v: U32, is60: Bool) -> U32:
  match is60:
    case True{}:
      60
    case False{}:
      sanitize_blitz_limit_90(U32.is_eq(v, 90))

def sanitize_blitz_limit(+v: U32) -> U32:
  sanitize_blitz_limit_60(v, U32.is_eq(v, 60))

def sanitize_time_limit_for_timer(timer: T.TimerMode, raw: U32) -> Maybe<&2, U32>:
  match timer:
    case T.Blitz{}:
      Some{sanitize_blitz_limit(raw)}
    case T.Stopwatch{}:
      None{}

def wire_players_from_stored(ps: List<&2, T.StoredPlayer>) -> List<&2, T.WireSnapshotPlayer>:
  match ps:
    case Nil{}:
      Nil{}
    case T.StoredPlayer{id, name, avatar, _, _} <> t:
      T.WireSnapshotPlayer{id, name, avatar} <> wire_players_from_stored(t)

def stored_players_from_wire(ps: List<&2, T.WireSnapshotPlayer>) -> List<&2, T.StoredPlayer>:
  match ps:
    case Nil{}:
      Nil{}
    case T.WireSnapshotPlayer{id, name, avatar} <> t:
      T.StoredPlayer{id, name, avatar, T.ts_zero(), None{}} <> stored_players_from_wire(t)

def snap_target(order: List<&2, String>, order_index: Maybe<&2, U32>) -> Maybe<&2, String>:
  match order_index:
    case None{}:
      None{}
    case Some{idx}:
      T.str_list_get_u32(order, idx)

def snap_order_opt(order: List<&2, String>, with_order: Bool) -> Maybe<&2, List<&2, String>>:
  match with_order:
    case True{}:
      Some{order}
    case False{}:
      None{}

def snap_pack_vote_deadline(deadline: Maybe<&2, T.Ts>, chosen: Maybe<&2, String>) -> Maybe<&2, T.Ts>:
  match chosen:
    case None{}:
      deadline
    case Some{_}:
      None{}

def snap_wheel_seed(phase: T.Phase, wheel_seed: Maybe<&2, U32>) -> Maybe<&2, U32>:
  match phase:
    case T.Victory{}:
      wheel_seed
    case _:
      None{}

def encode_snapshot(state: T.RoomState, now_ms: T.Ts, with_order: Bool) -> T.RoomSnapshotData:
  match state:
    case T.RoomState{players, host_id, _, _, +phase, pack_id, +order, +order_index, found, heat, tallies, found_by, lobby_votes, pack_votes, pack_vote_deadline, +chosen_pack_id, hints_enabled, target_started_at, config, teams, deadline_at, end_reason, _, wheel_seed, started_at, _}:
      T.RoomSnapshotData{
        host_id,
        wire_players_from_stored(players),
        phase,
        pack_id,
        snap_order_opt(order, with_order),
        order_index,
        found,
        heat,
        tallies,
        found_by,
        lobby_votes,
        pack_votes,
        snap_pack_vote_deadline(pack_vote_deadline, chosen_pack_id),
        chosen_pack_id,
        hints_enabled,
        snap_wheel_seed(phase, wheel_seed),
        snap_target(order, order_index),
        started_at,
        target_started_at,
        now_ms,
        config,
        teams,
        deadline_at,
        end_reason
      }

def decode_snapshot(snap: T.RoomSnapshotData, prior_order: List<&2, String>, rng_seed: U32) -> T.RoomState:
  match snap:
    case T.RoomSnapshotData{host_id, players, phase, pack_id, order_opt, order_index, found, heat, tallies, found_by, lobby_votes, pack_votes, pack_vote_deadline, chosen_pack_id, hints_enabled, wheel_seed, _, started_at, target_started_at, _, config, teams, deadline_at, end_reason}:
      T.RoomState{
        stored_players_from_wire(players),
        host_id,
        None{},
        None{},
        phase,
        pack_id,
        Maybe.default(&2, List<&2, String>, order_opt, prior_order),
        order_index,
        found,
        heat,
        tallies,
        found_by,
        lobby_votes,
        pack_votes,
        pack_vote_deadline,
        chosen_pack_id,
        hints_enabled,
        target_started_at,
        config,
        teams,
        deadline_at,
        end_reason,
        0,
        wheel_seed,
        started_at,
        rng_seed
      }
