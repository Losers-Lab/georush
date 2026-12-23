import Base
import ./types.bend as T
import ./laws_kernel.bend as K
import ./codec.bend as C

# Pure logical UI projection mirroring shared/core/view.ts 1:1.

def add_team_score(tm: Maybe<&2, T.TeamId>, red: U32, blue: U32) -> U32 & U32:
  match tm:
    case Some{T.Red{}}:
      ((red + 1 : U32), blue)
    case Some{T.Blue{}}:
      (red, (blue + 1 : U32))
    case None{}:
      (red, blue)

def team_score_for_feat(found_by_opt: Maybe<&2, String>, +teams: List<&2, T.KVEntry<T.TeamId>>, red: U32, blue: U32) -> U32 & U32:
  match found_by_opt:
    case None{}:
      (red, blue)
    case Some{pid}:
      add_team_score(T.kv_get(T.TeamId, teams, pid), red, blue)

def compute_team_scores_step(feat: String, +found_by: List<&2, T.KVEntry<String>>, +teams: List<&2, T.KVEntry<T.TeamId>>, rb: U32 & U32) -> U32 & U32:
  (red, blue) = rb
  team_score_for_feat(T.kv_get(String, found_by, feat), teams, red, blue)

def compute_team_scores_go(found: List<&2, String>, +found_by: List<&2, T.KVEntry<String>>, +teams: List<&2, T.KVEntry<T.TeamId>>, rb: U32 & U32) -> U32 & U32:
  match found:
    case Nil{}:
      rb
    case feat <> t:
      compute_team_scores_go(t, found_by, teams, compute_team_scores_step(feat, found_by, teams, rb))

def pair_to_team_scores(rb: U32 & U32) -> T.TeamScores:
  (r, b) = rb
  T.TeamScores{r, b}

type BuiltRow is Data:
  BuiltRow{row: T.UIPlayerRow, correct: U32, misses: U32}

type BuiltPlayers is Data:
  BuiltPlayers{rows: List<&2, T.UIPlayerRow>, total_correct: U32, total_misses: U32}

def build_ui_player_row(
  +pid: String,
  name: String,
  avatar: Maybe<&2, String>,
  host_id: Maybe<&2, String>,
  viewer_id: Maybe<&2, String>,
  teams: List<&2, T.KVEntry<T.TeamId>>,
  tally: T.PlayerTally
) -> BuiltRow:
  match tally:
    case T.PlayerTally{+c, +m}:
      BuiltRow{
        T.UIPlayerRow{
          pid,
          name,
          avatar,
          T.maybe_str_is_eq(host_id, pid),
          T.maybe_str_is_eq(viewer_id, pid),
          T.kv_get(T.TeamId, teams, pid),
          c,
          m,
          K.compute_accuracy_bps(U32.to_nat(c), U32.to_nat(m))
        },
        c,
        m
      }

def build_ui_players_acc(built_row: BuiltRow, acc: BuiltPlayers) -> BuiltPlayers:
  match built_row acc:
    case BuiltRow{row, c, m} BuiltPlayers{rows, tc, tm}:
      BuiltPlayers{row <> rows, (tc + c : U32), (tm + m : U32)}

def build_ui_players_go(
  players: List<&2, T.StoredPlayer>,
  +host_id: Maybe<&2, String>,
  +viewer_id: Maybe<&2, String>,
  +tallies: List<&2, T.KVEntry<T.PlayerTally>>,
  +teams: List<&2, T.KVEntry<T.TeamId>>
) -> BuiltPlayers:
  match players:
    case Nil{}:
      BuiltPlayers{Nil{}, 0, 0}
    case T.StoredPlayer{+pid, name, avatar, _, _} <> t:
      build_ui_players_acc(
        build_ui_player_row(pid, name, avatar, host_id, viewer_id, teams, T.tally_default(T.kv_get(T.PlayerTally, tallies, pid))),
        build_ui_players_go(t, host_id, viewer_id, tallies, teams)
      )

def elapsed_from_signed(s: T.SignedTs) -> T.Ts:
  match s:
    case T.SPos{v}:
      v
    case T.SNeg{_}:
      T.ts_zero()

def compute_elapsed_seconds(started_at: Maybe<&2, T.Ts>, now_ms: T.Ts) -> T.Ts:
  match started_at:
    case None{}:
      T.ts_zero()
    case Some{start}:
      elapsed_from_signed(T.ts_diff_sec_round(now_ms, start))

def compute_remaining_seconds(timer: T.TimerMode, deadline_at: Maybe<&2, T.Ts>, now_ms: T.Ts) -> Maybe<&2, T.Ts>:
  match timer:
    case T.Blitz{}:
      match deadline_at:
        case None{}:
          None{}
        case Some{dl}:
          Some{T.ts_diff_sec_ceil_nonneg(dl, now_ms)}
    case T.Stopwatch{}:
      None{}

def compute_victory_banner(end_reason: Maybe<&2, T.EndReason>) -> Maybe<&2, String>:
  match end_reason:
    case Some{T.Timeout{}}:
      Some{"timeout"}
    case _:
      Some{"cleared"}

def compute_lobby_banner(chosen_pack_id: Maybe<&2, String>) -> Maybe<&2, String>:
  match chosen_pack_id:
    case None{}:
      None{}
    case Some{pack}:
      Some{"pack-chosen:" ++ pack}

def compute_playing_banner(votes_len: U32, players_len: U32, has_votes: Bool) -> Maybe<&2, String>:
  match has_votes:
    case True{}:
      Some{"lobby-vote:" ++ U32.show(votes_len) ++ "/" ++ U32.show(players_len)}
    case False{}:
      None{}

def compute_banner(phase: T.Phase, chosen_pack_id: Maybe<&2, String>, end_reason: Maybe<&2, T.EndReason>, +votes_len: U32, players_len: U32) -> Maybe<&2, String>:
  match phase:
    case T.Lobby{}:
      compute_lobby_banner(chosen_pack_id)
    case T.Victory{}:
      compute_victory_banner(end_reason)
    case T.Playing{}:
      compute_playing_banner(votes_len, players_len, U32.is_gt(votes_len, 0))

def cfg_mode(c: T.CoreRoundConfig) -> T.GameMode:
  match c:
    case T.CoreRoundConfig{m, _, _, _, _, _}:
      m

def cfg_timer(c: T.CoreRoundConfig) -> T.TimerMode:
  match c:
    case T.CoreRoundConfig{_, tm, _, _, _, _}:
      tm

def is_viewer_host(player_id: Maybe<&2, String>, host_id: Maybe<&2, String>) -> Bool:
  match player_id:
    case None{}:
      False{}
    case Some{pid}:
      T.maybe_str_is_eq(host_id, pid)

def view_finish(
  +phase: T.Phase,
  +player_id: Maybe<&2, String>,
  +host_id: Maybe<&2, String>,
  +pack_id: Maybe<&2, String>,
  +target: Maybe<&2, String>,
  +found: List<&2, String>,
  +order_len: U32,
  +players_len: U32,
  +heat: List<&2, T.KVEntry<U32>>,
  +found_by: List<&2, T.KVEntry<String>>,
  +lobby_votes: List<&2, String>,
  +pack_votes: List<&2, T.KVEntry<String>>,
  +pack_vote_deadline: Maybe<&2, T.Ts>,
  +chosen_pack_id: Maybe<&2, String>,
  hints_enabled: Bool,
  target_started_at: Maybe<&2, T.Ts>,
  +config: T.CoreRoundConfig,
  +teams: List<&2, T.KVEntry<T.TeamId>>,
  +deadline_at: Maybe<&2, T.Ts>,
  +end_reason: Maybe<&2, T.EndReason>,
  wheel_seed: Maybe<&2, U32>,
  started_at: Maybe<&2, T.Ts>,
  +now_ms: T.Ts,
  built: BuiltPlayers
) -> T.UIState:
  BuiltPlayers{+ui_players, +total_correct, +total_misses} = built
  +mode = cfg_mode(config)
  +timer = cfg_timer(config)
  +found_count = T.str_list_len_u32(found)
  +votes_len = T.str_list_len_u32(lobby_votes)
  T.UIState{
    phase,
    player_id,
    is_viewer_host(player_id, host_id),
    host_id,
    ui_players,
    T.UILobby{pack_votes, pack_vote_deadline, chosen_pack_id, config, teams},
    T.UIHud{
      pack_id,
      target,
      found_count,
      order_len,
      compute_elapsed_seconds(started_at, now_ms),
      compute_remaining_seconds(timer, deadline_at, now_ms),
      hints_enabled,
      lobby_votes,
      deadline_at,
      end_reason,
      wheel_seed
    },
    ui_players,
    pair_to_team_scores(compute_team_scores_go(found, found_by, teams, (0, 0))),
    compute_banner(phase, chosen_pack_id, end_reason, votes_len, players_len),
    T.UIMapPatch{found, heat, found_by, target, mode, teams},
    T.UIStats{total_correct, total_misses, K.compute_accuracy_bps(U32.to_nat(total_correct), U32.to_nat(total_misses))}
  }

def view(state: T.RoomState, +player_id: Maybe<&2, String>, +now_ms: T.Ts) -> T.UIState:
  match state:
    case T.RoomState{+players, +host_id, _, _, phase, pack_id, +order, order_index, found, heat, tallies, found_by, lobby_votes, pack_votes, pack_vote_deadline, chosen_pack_id, hints_enabled, target_started_at, config, +teams, deadline_at, end_reason, _, wheel_seed, started_at, _}:
      target = C.snap_target(order, order_index)
      order_len = T.str_list_len_u32(order)
      players_len = T.players_len_u32(players)
      view_finish(
        phase, player_id, host_id, pack_id, target, found, order_len, players_len,
        heat, found_by, lobby_votes, pack_votes, pack_vote_deadline, chosen_pack_id,
        hints_enabled, target_started_at, config, teams, deadline_at, end_reason,
        wheel_seed, started_at, now_ms,
        build_ui_players_go(players, host_id, player_id, tallies, teams)
      )
