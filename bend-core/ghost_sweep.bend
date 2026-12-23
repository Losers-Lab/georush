import Base
import ./types.bend as T

# Exact pure port of shared/core/ghostSweep.ts.
# Every player is partitioned into either `ghosts` or `kept`, so conservation
# (len(ghosts) + len(kept) == len(players)) and live-seat immunity are provable.

def ghost_is_evict(is_live: Bool, last_seen: T.Ts, now_ms: T.Ts, grace_ms: U32) -> Bool:
  match is_live:
    case True{}:
      False{}
    case False{}:
      T.ts_diff_gt_u32(now_ms, last_seen, grace_ms)

def ghost_should_stamp_time(last_seen_opt: Maybe<&2, T.Ts>, now_ms: T.Ts, stamp_interval_ms: U32) -> Bool:
  match last_seen_opt:
    case None{}:
      True{}
    case Some{last_seen}:
      T.ts_diff_gt_u32(now_ms, last_seen, stamp_interval_ms)

def ghost_should_stamp(is_live: Bool, last_seen_opt: Maybe<&2, T.Ts>, now_ms: T.Ts, stamp_interval_ms: U32) -> Bool:
  match is_live:
    case True{}:
      ghost_should_stamp_time(last_seen_opt, now_ms, stamp_interval_ms)
    case False{}:
      match last_seen_opt:
        case None{}:
          True{}
        case Some{_}:
          False{}

def ghost_add_stamp(pid: String, now_ms: T.Ts, stamps: List<&2, T.GhostStamp>, do_stamp: Bool) -> List<&2, T.GhostStamp>:
  match do_stamp:
    case True{}:
      T.GhostStamp{pid, now_ms} <> stamps
    case False{}:
      stamps

def ghost_step(
  +pid: String,
  last_seen_opt: Maybe<&2, T.Ts>,
  +now_ms: T.Ts,
  +is_live: Bool,
  stamp_interval_ms: U32,
  rest: T.GhostSweepPlan,
  evict: Bool
) -> T.GhostSweepPlan:
  match rest:
    case T.GhostSweepPlan{ghosts, kept, stamps}:
      match evict:
        case True{}:
          T.GhostSweepPlan{pid <> ghosts, kept, stamps}
        case False{}:
          T.GhostSweepPlan{
            ghosts,
            pid <> kept,
            ghost_add_stamp(pid, now_ms, stamps, ghost_should_stamp(is_live, last_seen_opt, now_ms, stamp_interval_ms))
          }

def plan_ghost_sweep_pure(
  players: List<&2, T.StoredPlayer>,
  +live_ids: List<&2, String>,
  +now_ms: T.Ts,
  +grace_ms: U32,
  +stamp_interval_ms: U32
) -> T.GhostSweepPlan:
  match players:
    case Nil{}:
      T.GhostSweepPlan{Nil{}, Nil{}, Nil{}}
    case T.StoredPlayer{+pid, _, _, _, +last_seen_opt} <> t:
      rest = plan_ghost_sweep_pure(t, live_ids, now_ms, grace_ms, stamp_interval_ms)
      +is_live = T.str_list_contains(live_ids, pid)
      +last_seen = Maybe.default(&2, T.Ts, last_seen_opt, now_ms)
      ghost_step(pid, last_seen_opt, now_ms, is_live, stamp_interval_ms, rest, ghost_is_evict(is_live, last_seen, now_ms, grace_ms))
