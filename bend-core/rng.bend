import Base
import ./types.bend as T

# Pure, bit-exact mulberry32 PRNG and team balancing helpers matching
# shared/core/rng.ts and shared/roundConfig.ts identically.
# Note: 0x6d2b79f5 == 1831565813.

def step_rng_u32(s: U32) -> U32 & U32:
  +next = (s + 1831565813 : U32)
  +t0 = ((next .^. (next >> 15n)) * (1 .|. next) : U32)
  +t1 = ((t0 + ((t0 .^. (t0 >> 7n)) * (61 .|. t0)) : U32) .^. t0 : U32)
  out = (t1 .^. (t1 >> 14n) : U32)
  (out, next)

# Exact 16-bit split matching Math.floor((out / 4294967296) * n) for all 0 <= n < 65536.
def rng_index_u32(+out: U32, +n: U32) -> U32:
  hi = (out >> 16n : U32)
  lo = (out .&. 65535 : U32)
  p_lo = (lo * n : U32)
  p_hi = (hi * n : U32)
  ((p_hi + (p_lo >> 16n) : U32) >> 16n : U32)

def rng_index_clamped(+out: U32, +len: U32) -> U32:
  +idx = rng_index_u32(out, len)
  U32.min((len - 1 : U32), idx)

def pick_ticket_step(tickets: List<&2, String>, +len: U32, pair: U32 & U32) -> String & U32:
  (out, next_rng) = pair
  chosen = Maybe.default(&2, String, T.str_list_get_u32(tickets, rng_index_clamped(out, len)), "")
  (chosen, next_rng)

def pick_ticket_pure(+tickets: List<&2, String>, rng: U32) -> String & U32:
  +len = T.str_list_len_u32(tickets)
  pick_ticket_step(tickets, len, step_rng_u32(rng))

# Pure list swap for Fisher-Yates (list length <= MAX_PARTICIPANTS = 30).
def str_list_set_step(h: String, rest: List<&2, String>, is_zero: Bool, +val: String) -> List<&2, String>:
  match is_zero:
    case True{}:
      val <> rest
    case False{}:
      h <> rest

def str_list_set_orig_step(orig_t: List<&2, String>, h: String, rest: List<&2, String>, is_zero: Bool, +val: String) -> List<&2, String>:
  match is_zero:
    case True{}:
      val <> orig_t
    case False{}:
      h <> rest

def str_list_set_u32(xs: List<&2, String>, +idx: U32, +val: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      Nil{}
    case h <> +t:
      str_list_set_orig_step(t, h, str_list_set_u32(t, (idx - 1 : U32), val), U32.is_zero(idx), val)

def str_list_swap(+xs: List<&2, String>, +i: U32, +j: U32) -> List<&2, String>:
  +vi = Maybe.default(&2, String, T.str_list_get_u32(xs, i), "")
  +vj = Maybe.default(&2, String, T.str_list_get_u32(xs, j), "")
  str_list_set_u32(str_list_set_u32(xs, i, vj), j, vi)

def fisher_yates_apply(xs: List<&2, String>, +i: U32, rng_pair: U32 & U32) -> List<&2, String> & U32:
  (out, next_rng) = rng_pair
  j = rng_index_u32(out, (i + 1 : U32))
  (str_list_swap(xs, i, j), next_rng)

def fisher_yates_step(+i: U32, pair: List<&2, String> & U32) -> List<&2, String> & U32:
  (xs, rng) = pair
  fisher_yates_apply(xs, i, step_rng_u32(rng))

def fisher_yates_go(+fuel: Nat, +i: U32, pair: List<&2, String> & U32) -> List<&2, String> & U32:
  match fuel:
    case 0n:
      pair
    case 1n+p:
      fisher_yates_go(p, (i - 1 : U32), fisher_yates_step(i, pair))

def len_to_shuffle_fuel_step(+len: U32, is_le1: Bool) -> Nat:
  match is_le1:
    case True{}:
      0n
    case False{}:
      U32.to_nat((len - 1 : U32))

def len_to_shuffle_fuel(+len: U32) -> Nat:
  len_to_shuffle_fuel_step(len, U32.is_le(len, 1))

def assign_red_blue_step(is_red: Bool) -> T.TeamId:
  match is_red:
    case True{}:
      T.Red{}
    case False{}:
      T.Blue{}

def assign_shuffled_teams(xs: List<&2, String>, +idx: U32, +red_count: U32, acc: List<&2, T.KVEntry<T.TeamId>>) -> List<&2, T.KVEntry<T.TeamId>>:
  match xs:
    case Nil{}:
      acc
    case h <> t:
      assign_shuffled_teams(t, (idx + 1 : U32), red_count, T.kv_set(T.TeamId, acc, h, assign_red_blue_step(U32.is_lt(idx, red_count))))

def balance_teams_finish(+len: U32, pair: List<&2, String> & U32) -> List<&2, T.KVEntry<T.TeamId>> & U32:
  (shuffled, next_rng) = pair
  red_count = U32.div((len + 1 : U32), 2)
  (assign_shuffled_teams(shuffled, 0, red_count, Nil{}), next_rng)

def balance_teams_nonempty(+sorted: List<&2, String>, +len: U32, rng: U32) -> List<&2, T.KVEntry<T.TeamId>> & U32:
  balance_teams_finish(len, fisher_yates_go(len_to_shuffle_fuel(len), (len - 1 : U32), (sorted, rng)))

def balance_teams_pure(player_ids: List<&2, String>, rng: U32) -> List<&2, T.KVEntry<T.TeamId>> & U32:
  +sorted = T.sort_strings_go(player_ids)
  +len = T.str_list_len_u32(sorted)
  balance_teams_nonempty(sorted, len, rng)

# Exact port of shared/roundConfig.ts: assignNextTeam & ensureTeamsPopulated.
def count_teams_add(tm: Maybe<&2, T.TeamId>, red: U32, blue: U32) -> U32 & U32:
  match tm:
    case Some{T.Red{}}:
      ((red + 1 : U32), blue)
    case Some{T.Blue{}}:
      (red, (blue + 1 : U32))
    case None{}:
      (red, blue)

def count_teams_step(+teams: List<&2, T.KVEntry<T.TeamId>>, id: String, rb: U32 & U32) -> U32 & U32:
  (red, blue) = rb
  count_teams_add(T.kv_get(T.TeamId, teams, id), red, blue)

def count_teams_go(+teams: List<&2, T.KVEntry<T.TeamId>>, ids: List<&2, String>, rb: U32 & U32) -> U32 & U32:
  match ids:
    case Nil{}:
      rb
    case id <> t:
      count_teams_go(teams, t, count_teams_step(teams, id, rb))

def pick_team_step(is_le: Bool) -> T.TeamId:
  match is_le:
    case True{}:
      T.Red{}
    case False{}:
      T.Blue{}

def pick_team_from_counts(rb: U32 & U32) -> T.TeamId:
  (red, blue) = rb
  pick_team_step(U32.is_le(red, blue))

def assign_next_team(teams: List<&2, T.KVEntry<T.TeamId>>, player_ids: List<&2, String>) -> T.TeamId:
  pick_team_from_counts(count_teams_go(teams, player_ids, (0, 0)))

def filter_active_teams_step(entry: T.KVEntry<T.TeamId>, rest: List<&2, T.KVEntry<T.TeamId>>, keep: Bool) -> List<&2, T.KVEntry<T.TeamId>>:
  match keep:
    case True{}:
      entry <> rest
    case False{}:
      rest

def filter_active_teams(teams: List<&2, T.KVEntry<T.TeamId>>, +active_ids: List<&2, String>) -> List<&2, T.KVEntry<T.TeamId>>:
  match teams:
    case Nil{}:
      Nil{}
    case T.KV{+k, v} <> t:
      filter_active_teams_step(T.KV{k, v}, filter_active_teams(t, active_ids), T.str_list_contains(active_ids, k))

def ensure_teams_fill_step(+teams: List<&2, T.KVEntry<T.TeamId>>, +all_ids: List<&2, String>, +id: String, has_team: Bool) -> List<&2, T.KVEntry<T.TeamId>>:
  match has_team:
    case True{}:
      teams
    case False{}:
      # Note: assignNextTeam filters to players who already have a team (or == id),
      # which gives the exact same counts as counting against `teams` directly.
      T.kv_set(T.TeamId, teams, id, assign_next_team(teams, all_ids))

def ensure_teams_fill(ids: List<&2, String>, +all_ids: List<&2, String>, +teams: List<&2, T.KVEntry<T.TeamId>>) -> List<&2, T.KVEntry<T.TeamId>>:
  match ids:
    case Nil{}:
      teams
    case +id <> t:
      +t2 = ensure_teams_fill_step(teams, all_ids, id, T.kv_has(T.TeamId, teams, id))
      ensure_teams_fill(t, all_ids, t2)

def ensure_teams_populated(teams: List<&2, T.KVEntry<T.TeamId>>, +player_ids: List<&2, String>) -> List<&2, T.KVEntry<T.TeamId>>:
  cleaned = filter_active_teams(teams, player_ids)
  ensure_teams_fill(player_ids, player_ids, cleaned)
