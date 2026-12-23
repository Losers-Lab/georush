import Base

# Domain types, 64-bit millisecond timestamps, and sorted KV helpers
# mirroring shared/core/contract.ts 1:1.
# Bend 2 has no U64/F64, so JS epoch ms timestamps use Ts{hi: U32, lo: U32}:
#   hi = Math.floor(ms / 4294967296) >>> 0
#   lo = ms >>> 0

# --- Core Constants ---

def max_participants() -> U32: 30
def max_name_length() -> Nat: 32n
def max_avatar_length() -> Nat: 512n
def max_order_length() -> Nat: 1000n
def max_order_id_length() -> Nat: 64n
def pack_vote_window_ms() -> U32: 15000
def ghost_grace_ms() -> U32: 1200000
def ghost_stamp_interval_ms() -> U32: 600000
def alarm_interval_ms() -> U32: 600000
def max_lockout_ms() -> U32: 5000
def max_guess_id_length() -> Nat: 64n
def blitz_hit_ms() -> U32: 3000
def blitz_combo_hit_ms() -> U32: 5000
def blitz_miss_ms() -> U32: 2000

# --- 64-bit Timestamps ---

type Ts is Data:
  Ts{hi: U32, lo: U32}

type SignedTs is Data:
  SPos{v: Ts}
  SNeg{v: Ts}

def cmp_eq(c: Cmp) -> Bool:
  match c:
    case EQ{}:
      True{}
    case LT{}:
      False{}
    case GT{}:
      False{}

def cmp_lt(c: Cmp) -> Bool:
  match c:
    case LT{}:
      True{}
    case EQ{}:
      False{}
    case GT{}:
      False{}

def cmp_le(c: Cmp) -> Bool:
  match c:
    case LT{}:
      True{}
    case EQ{}:
      True{}
    case GT{}:
      False{}

def cmp_gt(c: Cmp) -> Bool:
  match c:
    case GT{}:
      True{}
    case LT{}:
      False{}
    case EQ{}:
      False{}

def cmp_ge(c: Cmp) -> Bool:
  match c:
    case GT{}:
      True{}
    case EQ{}:
      True{}
    case LT{}:
      False{}

def ts_zero() -> Ts:
  Ts{0, 0}

def ts_cmp_step(c: Cmp, alo: U32, blo: U32) -> Cmp:
  match c:
    case EQ{}:
      U32.cmp(alo, blo)
    case LT{}:
      LT{}
    case GT{}:
      GT{}

def ts_cmp(a: Ts, b: Ts) -> Cmp:
  match a b:
    case Ts{ahi, alo} Ts{bhi, blo}:
      ts_cmp_step(U32.cmp(ahi, bhi), alo, blo)

def ts_eq(a: Ts, b: Ts) -> Bool:
  cmp_eq(ts_cmp(a, b))

def ts_lt(a: Ts, b: Ts) -> Bool:
  cmp_lt(ts_cmp(a, b))

def ts_le(a: Ts, b: Ts) -> Bool:
  cmp_le(ts_cmp(a, b))

def ts_gt(a: Ts, b: Ts) -> Bool:
  cmp_gt(ts_cmp(a, b))

def ts_ge(a: Ts, b: Ts) -> Bool:
  cmp_ge(ts_cmp(a, b))

def ts_min_step(+a: Ts, +b: Ts, le: Bool) -> Ts:
  match le:
    case True{}:
      a
    case False{}:
      b

def ts_min(+a: Ts, +b: Ts) -> Ts:
  ts_min_step(a, b, ts_le(a, b))

def ts_max_step(+a: Ts, +b: Ts, ge: Bool) -> Ts:
  match ge:
    case True{}:
      a
    case False{}:
      b

def ts_max(+a: Ts, +b: Ts) -> Ts:
  ts_max_step(a, b, ts_ge(a, b))

def ts_add_carry_step(ahi: U32, sum_lo: U32, overflow: Bool) -> Ts:
  match overflow:
    case True{}:
      Ts{(ahi + 1 : U32), sum_lo}
    case False{}:
      Ts{ahi, sum_lo}

def ts_add_u32(a: Ts, delta: U32) -> Ts:
  match a:
    case Ts{ahi, +alo}:
      +sum_lo = (alo + delta : U32)
      ts_add_carry_step(ahi, sum_lo, U32.is_lt(sum_lo, alo))

def ts_sub_borrow_zero(ahi: U32, diff_lo: U32, is_zero: Bool) -> Ts:
  match is_zero:
    case True{}:
      Ts{0, 0}
    case False{}:
      Ts{(ahi - 1 : U32), diff_lo}

def ts_sub_borrow_step(+ahi: U32, diff_lo: U32, borrow: Bool) -> Ts:
  match borrow:
    case True{}:
      ts_sub_borrow_zero(ahi, diff_lo, U32.is_zero(ahi))
    case False{}:
      Ts{ahi, diff_lo}

def ts_sub_u32_go(+ahi: U32, +alo: U32, +delta: U32) -> Ts:
  +diff_lo = (alo - delta : U32)
  ts_sub_borrow_step(ahi, diff_lo, U32.is_lt(alo, delta))

def ts_sub_u32(a: Ts, delta: U32) -> Ts:
  match a:
    case Ts{+ahi, +alo}:
      ts_sub_u32_go(ahi, alo, delta)

def ts_sub_hi_step(ahi: U32, bhi: U32, diff_lo: U32, borrow: Bool) -> Ts:
  match borrow:
    case True{}:
      Ts{((ahi - bhi : U32) - 1 : U32), diff_lo}
    case False{}:
      Ts{(ahi - bhi : U32), diff_lo}

# Precondition: a >= b.
def ts_sub(a: Ts, b: Ts) -> Ts:
  match a b:
    case Ts{ahi, +alo} Ts{bhi, +blo}:
      diff_lo = (alo - blo : U32)
      ts_sub_hi_step(ahi, bhi, diff_lo, U32.is_lt(alo, blo))

def ts_diff_gt_u32(a: Ts, b: Ts, limit: U32) -> Bool:
  ts_gt(a, ts_add_u32(b, limit))

# Exact 64-bit / 1000 division without overflow for all 0 <= hi, lo < 2^32.
# Uses 2^32 = 4294967 * 1000 + 296.
def ts_div_1000(t: Ts) -> Ts & U32:
  match t:
    case Ts{+hi, +lo}:
      q_hi = U32.div(hi, 1000)
      +r_hi = U32.mod(hi, 1000)
      lo_q = U32.div(lo, 1000)
      lo_r = U32.mod(lo, 1000)
      +rem_sum = ((r_hi * 296 : U32) + lo_r : U32)
      q_lo = (((r_hi * 4294967 : U32) + lo_q : U32) + U32.div(rem_sum, 1000) : U32)
      rem = U32.mod(rem_sum, 1000)
      (Ts{q_hi, q_lo}, rem)

def round_up_pos(q: Ts, up: Bool) -> Ts:
  match up:
    case True{}:
      ts_add_u32(q, 1)
    case False{}:
      q

def round_neg_norm_step(q2: Ts, is_zero: Bool) -> SignedTs:
  match is_zero:
    case True{}:
      SPos{ts_zero()}
    case False{}:
      SNeg{q2}

def round_neg_norm(q: Ts, up: Bool) -> SignedTs:
  +q2 = round_up_pos(q, up)
  round_neg_norm_step(q2, ts_eq(q2, ts_zero()))

def ts_diff_sec_round_pos(qr: Ts & U32) -> SignedTs:
  (q, rem) = qr
  SPos{round_up_pos(q, U32.is_ge(rem, 500))}

def ts_diff_sec_round_neg(qr: Ts & U32) -> SignedTs:
  (q, rem) = qr
  round_neg_norm(q, U32.is_gt(rem, 500))

def ts_diff_sec_round_cmp(+now: Ts, +start: Ts, c: Cmp) -> SignedTs:
  match c:
    case LT{}:
      ts_diff_sec_round_neg(ts_div_1000(ts_sub(start, now)))
    case EQ{}:
      SPos{ts_zero()}
    case GT{}:
      ts_diff_sec_round_pos(ts_div_1000(ts_sub(now, start)))

# Matches JS: Math.round((nowMs - startMs) / 1000).
def ts_diff_sec_round(+now: Ts, +start: Ts) -> SignedTs:
  ts_diff_sec_round_cmp(now, start, ts_cmp(now, start))

def ts_diff_sec_ceil_qr(qr: Ts & U32) -> Ts:
  (q, rem) = qr
  round_up_pos(q, U32.is_gt(rem, 0))

def ts_diff_sec_ceil_cmp(+deadline: Ts, +now: Ts, c: Cmp) -> Ts:
  match c:
    case GT{}:
      ts_diff_sec_ceil_qr(ts_div_1000(ts_sub(deadline, now)))
    case EQ{}:
      ts_zero()
    case LT{}:
      ts_zero()

# Matches JS: Math.max(0, Math.ceil((deadlineAt - nowMs) / 1000)).
def ts_diff_sec_ceil_nonneg(+deadline: Ts, +now: Ts) -> Ts:
  ts_diff_sec_ceil_cmp(deadline, now, ts_cmp(deadline, now))

# --- Domain Enums ---

type Phase is Data:
  Lobby{}
  Playing{}
  Victory{}

type GameMode is Data:
  Coop{}
  Versus{}

type TimerMode is Data:
  Stopwatch{}
  Blitz{}

type TeamId is Data:
  Red{}
  Blue{}

type MapModifier is Data:
  ModNormal{}
  ModBorderless{}
  ModFog{}

type EndReason is Data:
  Cleared{}
  Timeout{}

type TimerId is Data:
  PackVoteTimer{}
  BlitzTimeoutTimer{}
  MaintenanceTimer{}

type SignedU32 is Data:
  SU32Pos{val: U32}
  SU32Neg{val: U32}

type LockoutInput is Data:
  LockNone{}
  LockInvalid{}
  LockMs{ms: U32}

type AdvanceIndex is Data:
  AdvU32{val: U32}
  AdvNeg{}
  AdvTooBig{}
  AdvInvalid{}

# --- Core Records ---

type StoredPlayer is Data:
  StoredPlayer{
    id: String,
    name: String,
    avatar: Maybe<&2, String>,
    joined_at: Ts,
    last_seen_at: Maybe<&2, Ts>
  }

type PlayerTally is Data:
  PlayerTally{correct: U32, misses: U32}

type CoreRoundConfig is Data:
  CoreRoundConfig{
    mode: GameMode,
    timer: TimerMode,
    time_limit_sec: Maybe<&2, U32>,
    hints: Bool,
    strikes: Maybe<&2, U32>,
    modifier: Maybe<&2, MapModifier>
  }

type CoreRoundConfigPatch is Data:
  CoreRoundConfigPatch{
    mode: Maybe<&2, String>,
    timer: Maybe<&2, String>,
    time_limit_sec: Maybe<&2, U32>,
    hints: Maybe<&2, Bool>,
    strikes: Maybe<&2, U32>,
    clear_strikes: Bool,
    modifier: Maybe<&2, String>
  }

type CoreGuessOutcomeInput is Data:
  CoreGuessOutcomeInput{
    feature_id: String,
    by_player: String,
    correct: Bool,
    remaining: U32,
    lockout_ms: LockoutInput
  }

type CoreGuessOutcome is Data:
  CoreGuessOutcome{
    feature_id: String,
    by_player: String,
    correct: Bool,
    remaining: U32,
    deadline_at: Maybe<&2, Ts>,
    time_delta_ms: Maybe<&2, SignedU32>,
    lockout_ms: Maybe<&2, U32>
  }

type KVEntry<-V: Data> is Data:
  KV{k: String, v: V}

type RoomState is Data:
  RoomState{
    players: List<&2, StoredPlayer>,
    host_id: Maybe<&2, String>,
    last_host_id: Maybe<&2, String>,
    round_host_id: Maybe<&2, String>,
    phase: Phase,
    pack_id: Maybe<&2, String>,
    order: List<&2, String>,
    order_index: Maybe<&2, U32>,
    found: List<&2, String>,
    heat: List<&2, KVEntry<U32>>,
    tallies: List<&2, KVEntry<PlayerTally>>,
    found_by: List<&2, KVEntry<String>>,
    lobby_votes: List<&2, String>,
    pack_votes: List<&2, KVEntry<String>>,
    pack_vote_deadline: Maybe<&2, Ts>,
    chosen_pack_id: Maybe<&2, String>,
    hints_enabled: Bool,
    target_started_at: Maybe<&2, Ts>,
    config: CoreRoundConfig,
    teams: List<&2, KVEntry<TeamId>>,
    deadline_at: Maybe<&2, Ts>,
    end_reason: Maybe<&2, EndReason>,
    blitz_streak: U32,
    wheel_seed: Maybe<&2, U32>,
    started_at: Maybe<&2, Ts>,
    rng_state: U32
  }

type CoreEnv is Data:
  CoreEnv{
    now_ms: Ts,
    valid_pack_ids: List<&2, String>,
    pack_feature_ids: Maybe<&2, List<&2, KVEntry<List<&2, String>>>>
  }

type RoomCommand is Data:
  CmdJoin{player_id: String, name: String, avatar: Maybe<&2, String>, room_id: Maybe<&2, String>}
  CmdLeave{player_id: String, room_id: Maybe<&2, String>}
  CmdStart{
    sender_id: String,
    pack_id: String,
    order: List<&2, String>,
    hints: Maybe<&2, Bool>,
    config: Maybe<&2, CoreRoundConfigPatch>
  }
  CmdGuess{sender_id: String, feature_id: String}
  CmdVerdict{sender_id: String, outcome: CoreGuessOutcomeInput}
  CmdAdvance{sender_id: String, index: AdvanceIndex}
  CmdWin{sender_id: String, seconds: SignedTs, guesses: U32, room_id: Maybe<&2, String>}
  CmdLobby{sender_id: String}
  CmdVoteLobby{sender_id: String}
  CmdPackVote{sender_id: String, pack_id: String, room_id: Maybe<&2, String>}
  CmdPackVoteResolve{room_id: Maybe<&2, String>}
  CmdSetConfig{sender_id: String, config: CoreRoundConfigPatch}
  CmdSetTeam{sender_id: String, team: String, target_player_id: Maybe<&2, String>}
  CmdBalanceTeams{sender_id: String}
  CmdBlitzTimeout{room_id: Maybe<&2, String>}
  CmdReconcileGhosts{live_player_ids: List<&2, String>, room_id: Maybe<&2, String>}
  CmdTimerFired{
    timer_id: Maybe<&2, TimerId>,
    live_player_ids: Maybe<&2, List<&2, String>>,
    room_id: Maybe<&2, String>
  }

type RoomEvent is Data:
  EvtPlayerJoined{player_id: String, name: String, returning: Bool}
  EvtPlayerLeft{player_id: String, name: String, seconds_played: SignedTs}
  EvtHostChanged{host_id: Maybe<&2, String>}
  EvtPackChosen{pack_id: String, tickets: U32}
  EvtRoundStarted{pack_id: String, order_length: U32, mode: GameMode, timer: TimerMode}
  EvtGuessRelayed{by_player: String, feature_id: String}
  EvtVerdictRecorded{outcome: CoreGuessOutcome, duplicate: Bool}
  EvtTargetAdvanced{index: U32}
  EvtRoundCompleted{
    pack_id: Maybe<&2, String>,
    seconds: SignedTs,
    guesses: U32,
    reason: EndReason,
    wheel_seed: U32,
    found_count: U32
  }
  EvtReturnedToLobby{}
  EvtConfigUpdated{config: CoreRoundConfig}
  EvtTeamsUpdated{teams: List<&2, KVEntry<TeamId>>}
  EvtRoomEmptied{}
  EvtRejected{to_player_id: String, reason: String}

type LogPlayerRow is Data:
  LogPlayerRow{name: String, correct: U32, misses: U32}

type LogData is Data:
  LogPlayerJoin{player_id: String, name: String, room_id: Maybe<&2, String>}
  LogPlayerLeave{player_id: String, name: String, seconds_played: SignedTs, room_id: Maybe<&2, String>}
  LogPackChosen{pack_id: String, tickets: U32, room_id: Maybe<&2, String>}
  LogRoundTimeout{pack_id: Maybe<&2, String>, seconds: SignedTs, guesses: U32, room_id: Maybe<&2, String>}
  LogRoundCleared{
    pack_id: Maybe<&2, String>,
    seconds: SignedTs,
    guesses: U32,
    players: List<&2, LogPlayerRow>,
    room_id: Maybe<&2, String>
  }

type WireSnapshotPlayer is Data:
  WireSnapshotPlayer{id: String, name: String, avatar: Maybe<&2, String>}

type RoomSnapshotData is Data:
  RoomSnapshotData{
    host_id: Maybe<&2, String>,
    players: List<&2, WireSnapshotPlayer>,
    phase: Phase,
    pack_id: Maybe<&2, String>,
    order: Maybe<&2, List<&2, String>>,
    order_index: Maybe<&2, U32>,
    found: List<&2, String>,
    heat: List<&2, KVEntry<U32>>,
    tallies: List<&2, KVEntry<PlayerTally>>,
    found_by: List<&2, KVEntry<String>>,
    lobby_votes: List<&2, String>,
    pack_votes: List<&2, KVEntry<String>>,
    pack_vote_deadline: Maybe<&2, Ts>,
    chosen_pack_id: Maybe<&2, String>,
    hints_enabled: Bool,
    wheel_seed: Maybe<&2, U32>,
    target: Maybe<&2, String>,
    started_at: Maybe<&2, Ts>,
    target_started_at: Maybe<&2, Ts>,
    server_now: Ts,
    config: CoreRoundConfig,
    teams: List<&2, KVEntry<TeamId>>,
    deadline_at: Maybe<&2, Ts>,
    end_reason: Maybe<&2, EndReason>
  }

type WireGuessOutcome is Data:
  WireGuessOutcome{
    feature_id: String,
    by_player: String,
    correct: Bool,
    remaining: U32,
    deadline_at: Maybe<&2, Ts>,
    has_time_delta: Bool,
    time_delta_ms: Maybe<&2, SignedU32>,
    lockout_ms: Maybe<&2, U32>
  }

type ServerMsg is Data:
  MsgWelcome{you: String, snapshot: RoomSnapshotData}
  MsgSnapshot{snapshot: RoomSnapshotData}
  MsgHost{host_id: String}
  MsgGuess{feature_id: String, by_player: String}
  MsgVerdict{outcome: WireGuessOutcome}
  MsgWin{seconds: SignedTs, guesses: U32, wheel_seed: U32, reason: EndReason, found_count: U32}
  MsgRejected{reason: String}

type RoomEffect is Data:
  EffSend{to_player_id: String, message: ServerMsg}
  EffBroadcast{message: ServerMsg, except_player_id: Maybe<&2, String>}
  EffPersist{}
  EffTeardown{}
  EffScheduleTimer{id: TimerId, at_ms: Ts, soonest_only: Bool}
  EffCancelTimer{id: TimerId}
  EffLog{event: String, data: LogData}

type ReduceResult is Data:
  ReduceResult{
    state: RoomState,
    events: List<&2, RoomEvent>,
    effects: List<&2, RoomEffect>
  }

type UIPlayerRow is Data:
  UIPlayerRow{
    id: String,
    name: String,
    avatar: Maybe<&2, String>,
    is_host: Bool,
    is_you: Bool,
    team: Maybe<&2, TeamId>,
    correct: U32,
    misses: U32,
    accuracy_bps: Nat
  }

type UILobby is Data:
  UILobby{
    pack_votes: List<&2, KVEntry<String>>,
    pack_vote_deadline: Maybe<&2, Ts>,
    chosen_pack_id: Maybe<&2, String>,
    config: CoreRoundConfig,
    teams: List<&2, KVEntry<TeamId>>
  }

type UIHud is Data:
  UIHud{
    pack_id: Maybe<&2, String>,
    target: Maybe<&2, String>,
    found_count: U32,
    order_length: U32,
    elapsed_seconds: Ts,
    remaining_seconds: Maybe<&2, Ts>,
    hints_enabled: Bool,
    lobby_votes: List<&2, String>,
    deadline_at: Maybe<&2, Ts>,
    end_reason: Maybe<&2, EndReason>,
    wheel_seed: Maybe<&2, U32>
  }

type TeamScores is Data:
  TeamScores{red: U32, blue: U32}

type UIMapPatch is Data:
  UIMapPatch{
    found: List<&2, String>,
    heat: List<&2, KVEntry<U32>>,
    found_by: List<&2, KVEntry<String>>,
    target: Maybe<&2, String>,
    mode: GameMode,
    teams: List<&2, KVEntry<TeamId>>
  }

type UIStats is Data:
  UIStats{total_correct: U32, total_misses: U32, accuracy_bps: Nat}

type UIState is Data:
  UIState{
    phase: Phase,
    you: Maybe<&2, String>,
    is_host: Bool,
    host_id: Maybe<&2, String>,
    players: List<&2, UIPlayerRow>,
    lobby: UILobby,
    hud: UIHud,
    scoreboard: List<&2, UIPlayerRow>,
    team_scores: TeamScores,
    banner: Maybe<&2, String>,
    map_patch: UIMapPatch,
    stats: UIStats
  }

type GhostStamp is Data:
  GhostStamp{player_id: String, at_ms: Ts}

type GhostSweepPlan is Data:
  GhostSweepPlan{
    ghosts: List<&2, String>,
    kept: List<&2, String>,
    stamps: List<&2, GhostStamp>
  }

# --- Pure List & Sorted-KV Helpers ---

def default_core_config() -> CoreRoundConfig:
  CoreRoundConfig{Coop{}, Stopwatch{}, None{}, True{}, None{}, None{}}

def bool_or(a: Bool, b: Bool) -> Bool:
  match a:
    case True{}:
      True{}
    case False{}:
      b

def str_list_contains_step(eq: Bool, rest: Bool) -> Bool:
  match eq:
    case True{}:
      True{}
    case False{}:
      rest

def str_list_contains(xs: List<&2, String>, +target: String) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case h <> t:
      str_list_contains_step(String.eq(h, target), str_list_contains(t, target))

def str_list_has_dups(xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case +h <> +t:
      bool_or(str_list_contains(t, h), str_list_has_dups(t))

def str_list_snoc(xs: List<&2, String>, +x: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      x <> Nil{}
    case h <> t:
      h <> str_list_snoc(t, x)

def str_list_len_u32(xs: List<&2, String>) -> U32:
  match xs:
    case Nil{}:
      0
    case _ <> t:
      (1 + str_list_len_u32(t) : U32)

def str_list_get_u32_step(h: String, rest: Maybe<&2, String>, is_zero: Bool) -> Maybe<&2, String>:
  match is_zero:
    case True{}:
      Some{h}
    case False{}:
      rest

def str_list_get_u32(xs: List<&2, String>, +idx: U32) -> Maybe<&2, String>:
  match xs:
    case Nil{}:
      None{}
    case h <> t:
      str_list_get_u32_step(h, str_list_get_u32(t, (idx - 1 : U32)), U32.is_zero(idx))

def str_list_remove_step(+h: String, rest: List<&2, String>, eq: Bool) -> List<&2, String>:
  match eq:
    case True{}:
      rest
    case False{}:
      h <> rest

def str_list_remove(xs: List<&2, String>, +target: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      Nil{}
    case +h <> t:
      str_list_remove_step(h, str_list_remove(t, target), String.eq(h, target))

def maybe_str_eq(a: Maybe<&2, String>, b: Maybe<&2, String>) -> Bool:
  match a b:
    case None{} None{}:
      True{}
    case Some{x} Some{y}:
      String.eq(x, y)
    case _ _:
      False{}

def maybe_str_is_eq(a: Maybe<&2, String>, b: String) -> Bool:
  match a:
    case None{}:
      False{}
    case Some{x}:
      String.eq(x, b)

def kv_get_step(-V: Data, v: V, rest: Maybe<&2, V>, eq: Bool) -> Maybe<&2, V>:
  match eq:
    case True{}:
      Some{v}
    case False{}:
      rest

def kv_get(-V: Data, xs: List<&2, KVEntry<V>>, +key: String) -> Maybe<&2, V>:
  match xs:
    case Nil{}:
      None{}
    case KV{k, v} <> t:
      kv_get_step(V, v, kv_get(V, t, key), String.eq(k, key))

def kv_has(-V: Data, xs: List<&2, KVEntry<V>>, +key: String) -> Bool:
  Maybe.is_some(&2, V, kv_get(V, xs, key))

def kv_set_cmp(-V: Data, +k: String, +v: V, orig_t: List<&2, KVEntry<V>>, rest: List<&2, KVEntry<V>>, +key: String, +val: V, c: Cmp) -> List<&2, KVEntry<V>>:
  match c:
    case LT{}:
      KV{k, v} <> rest
    case EQ{}:
      KV{key, val} <> orig_t
    case GT{}:
      KV{key, val} <> KV{k, v} <> orig_t

def kv_set(-V: Data, xs: List<&2, KVEntry<V>>, +key: String, +val: V) -> List<&2, KVEntry<V>>:
  match xs:
    case Nil{}:
      KV{key, val} <> Nil{}
    case KV{+k, +v} <> +t:
      kv_set_cmp(V, k, v, t, kv_set(V, t, key, val), key, val, String.order(k, key))

def kv_del_step(-V: Data, +k: String, v: V, rest: List<&2, KVEntry<V>>, eq: Bool) -> List<&2, KVEntry<V>>:
  match eq:
    case True{}:
      rest
    case False{}:
      KV{k, v} <> rest

def kv_del(-V: Data, xs: List<&2, KVEntry<V>>, +key: String) -> List<&2, KVEntry<V>>:
  match xs:
    case Nil{}:
      Nil{}
    case KV{+k, v} <> t:
      kv_del_step(V, k, v, kv_del(V, t, key), String.eq(k, key))

def kv_keys(-V: Data, xs: List<&2, KVEntry<V>>) -> List<&2, String>:
  match xs:
    case Nil{}:
      Nil{}
    case KV{k, _} <> t:
      k <> kv_keys(V, t)

def kv_values(-V: Data, xs: List<&2, KVEntry<V>>) -> List<&2, V>:
  match xs:
    case Nil{}:
      Nil{}
    case KV{_, v} <> t:
      v <> kv_values(V, t)

def kv_len_nat(-V: Data, xs: List<&2, KVEntry<V>>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case _ <> t:
      1n+kv_len_nat(V, t)

def kv_is_empty(-V: Data, xs: List<&2, KVEntry<V>>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case _ <> _:
      False{}

def players_ids(ps: List<&2, StoredPlayer>) -> List<&2, String>:
  match ps:
    case Nil{}:
      Nil{}
    case StoredPlayer{id, _, _, _, _} <> t:
      id <> players_ids(t)

def players_len_u32(ps: List<&2, StoredPlayer>) -> U32:
  match ps:
    case Nil{}:
      0
    case _ <> t:
      (1 + players_len_u32(t) : U32)

def players_find_step(+p: StoredPlayer, rest: Maybe<&2, StoredPlayer>, eq: Bool) -> Maybe<&2, StoredPlayer>:
  match eq:
    case True{}:
      Some{p}
    case False{}:
      rest

def players_find(ps: List<&2, StoredPlayer>, +pid: String) -> Maybe<&2, StoredPlayer>:
  match ps:
    case Nil{}:
      None{}
    case +p <> t:
      match p:
        case StoredPlayer{+id, _, _, _, _}:
          players_find_step(p, players_find(t, pid), String.eq(id, pid))

def players_has(ps: List<&2, StoredPlayer>, +pid: String) -> Bool:
  Maybe.is_some(&2, StoredPlayer, players_find(ps, pid))

def players_remove_step(p: StoredPlayer, rest: List<&2, StoredPlayer>, eq: Bool) -> List<&2, StoredPlayer>:
  match eq:
    case True{}:
      rest
    case False{}:
      p <> rest

def players_remove(ps: List<&2, StoredPlayer>, +pid: String) -> List<&2, StoredPlayer>:
  match ps:
    case Nil{}:
      Nil{}
    case +p <> t:
      match p:
        case StoredPlayer{+id, _, _, _, _}:
          players_remove_step(p, players_remove(t, pid), String.eq(id, pid))

def players_replace_last_seen_step(id: String, name: String, avatar: Maybe<&2, String>, joined_at: Ts, last_seen: Maybe<&2, Ts>, orig_t: List<&2, StoredPlayer>, rest: List<&2, StoredPlayer>, +at_ms: Ts, eq: Bool) -> List<&2, StoredPlayer>:
  match eq:
    case True{}:
      StoredPlayer{id, name, avatar, joined_at, Some{at_ms}} <> orig_t
    case False{}:
      StoredPlayer{id, name, avatar, joined_at, last_seen} <> rest

def players_replace_last_seen(ps: List<&2, StoredPlayer>, +pid: String, +at_ms: Ts) -> List<&2, StoredPlayer>:
  match ps:
    case Nil{}:
      Nil{}
    case StoredPlayer{+id, name, avatar, joined_at, last_seen} <> +t:
      players_replace_last_seen_step(id, name, avatar, joined_at, last_seen, t, players_replace_last_seen(t, pid, at_ms), at_ms, String.eq(id, pid))

def players_update_returning_step(id: String, old_name: String, old_avatar: Maybe<&2, String>, joined_at: Ts, last_seen: Maybe<&2, Ts>, orig_t: List<&2, StoredPlayer>, rest: List<&2, StoredPlayer>, +name: String, +avatar: Maybe<&2, String>, +now_ms: Ts, eq: Bool) -> List<&2, StoredPlayer>:
  match eq:
    case True{}:
      StoredPlayer{id, name, avatar, joined_at, Some{now_ms}} <> orig_t
    case False{}:
      StoredPlayer{id, old_name, old_avatar, joined_at, last_seen} <> rest

def players_update_returning(ps: List<&2, StoredPlayer>, +pid: String, +name: String, +avatar: Maybe<&2, String>, +now_ms: Ts) -> List<&2, StoredPlayer>:
  match ps:
    case Nil{}:
      Nil{}
    case StoredPlayer{+id, old_name, old_avatar, joined_at, last_seen} <> +t:
      players_update_returning_step(id, old_name, old_avatar, joined_at, last_seen, t, players_update_returning(t, pid, name, avatar, now_ms), name, avatar, now_ms, String.eq(id, pid))

def players_snoc(ps: List<&2, StoredPlayer>, p: StoredPlayer) -> List<&2, StoredPlayer>:
  match ps:
    case Nil{}:
      p <> Nil{}
    case h <> t:
      h <> players_snoc(t, p)

def players_first_id(ps: List<&2, StoredPlayer>) -> Maybe<&2, String>:
  match ps:
    case Nil{}:
      None{}
    case StoredPlayer{id, _, _, _, _} <> _:
      Some{id}

def phase_eq(a: Phase, b: Phase) -> Bool:
  match a b:
    case Lobby{} Lobby{}:
      True{}
    case Playing{} Playing{}:
      True{}
    case Victory{} Victory{}:
      True{}
    case _ _:
      False{}

def team_eq(a: TeamId, b: TeamId) -> Bool:
  match a b:
    case Red{} Red{}:
      True{}
    case Blue{} Blue{}:
      True{}
    case _ _:
      False{}

def team_is_red(t: Maybe<&2, TeamId>) -> Bool:
  match t:
    case Some{Red{}}:
      True{}
    case _:
      False{}

def team_is_blue(t: Maybe<&2, TeamId>) -> Bool:
  match t:
    case Some{Blue{}}:
      True{}
    case _:
      False{}

def list_has_team_step(eq: Bool, rest: Bool) -> Bool:
  match eq:
    case True{}:
      True{}
    case False{}:
      rest

def list_has_team(ts: List<&2, TeamId>, +target: TeamId) -> Bool:
  match ts:
    case Nil{}:
      False{}
    case h <> t:
      list_has_team_step(team_eq(h, target), list_has_team(t, target))

def sort_strings_go(xs: List<&2, String>) -> List<&2, String>:
  List.sort(~String, ~String.is_le, xs)

def tally_default(m: Maybe<&2, PlayerTally>) -> PlayerTally:
  match m:
    case None{}:
      PlayerTally{0, 0}
    case Some{t}:
      t
