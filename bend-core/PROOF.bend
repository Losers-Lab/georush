import Base
import ./LAWS.bend as Laws
import ./lemmas.bend as L
import ./types.bend as T
import ./laws_kernel.bend as K
import ./ghost_sweep.bend as G
import ./SPEC.bend as S

# Proofs for every law declared in LAWS.bend.
# Checked by both `bend bend-core/PROOF.bend` and `bend bend-core/PROOF.bend --verdict`.

# === Tier A Proofs ===

def Laws.unanimous_empty(vote_count):
  {==}

def Laws.unanimous_exact(p):
  L.nat_is_eq_refl(p)

def Laws.valid_phase_lobby_victory_false():
  {==}

def Laws.valid_phase_lobby_lobby_true():
  {==}

def Laws.valid_phase_lobby_playing_true():
  {==}

def Laws.valid_phase_playing_all_true(to):
  match to:
    case T.Lobby{}:
      {==}
    case T.Playing{}:
      {==}
    case T.Victory{}:
      {==}

def Laws.valid_phase_victory_all_true(to):
  match to:
    case T.Lobby{}:
      {==}
    case T.Playing{}:
      {==}
    case T.Victory{}:
      {==}

def Laws.advance_rejects_found(idx, order_len):
  {==}

def can_advance_oob_aux(order_len: Nat) -> {Nat.is_lt(order_len, order_len) == False{} : Bool}:
  match order_len:
    case 0n:
      {==}
    case 1n+p:
      can_advance_oob_aux(p)

def Laws.advance_rejects_oob(order_len, already_found):
  match already_found:
    case True{}:
      {==}
    case False{}:
      can_advance_oob_aux(order_len)

def Laws.claim_rejects_not_in_order(already_found):
  {==}

def Laws.claim_rejects_already_found(in_order):
  match in_order:
    case False{}:
      {==}
    case True{}:
      {==}

def Laws.ts_cmp_refl(a):
  match a:
    case T.Ts{ahi, alo}:
      %Equal.sym(Cmp, U32.cmp(ahi, ahi), EQ{}, L.u32_cmp_refl(ahi)) : {T.ts_cmp_step(_, alo, alo) == EQ{} : Cmp}
      L.u32_cmp_refl(alo)

def ts_cmp_step_antisym(c: Cmp, +alo: U32, +blo: U32) -> {L.cmp_flip(T.ts_cmp_step(c, alo, blo)) == T.ts_cmp_step(L.cmp_flip(c), blo, alo) : Cmp}:
  match c:
    case LT{}:
      {==}
    case EQ{}:
      L.u32_cmp_antisym(alo, blo)
    case GT{}:
      {==}

def Laws.ts_cmp_antisym(a, b):
  match a b:
    case T.Ts{ahi, alo} T.Ts{bhi, blo}:
      %L.u32_cmp_antisym(ahi, bhi) : {L.cmp_flip(T.ts_cmp_step(U32.cmp(ahi, bhi), alo, blo)) == T.ts_cmp_step(_, blo, alo) : Cmp}
      ts_cmp_step_antisym(U32.cmp(ahi, bhi), alo, blo)

def Laws.accuracy_zero_zero():
  {==}

def accuracy_step_bounded(+correct: Nat, +total: Nat) -> {Nat.is_le(K.compute_accuracy_step(correct, total), 10000n) == True{} : Bool}:
  match total:
    case 0n:
      {==}
    case 1n+tp:
      L.nat_min_le_l(10000n, K.accuracy_raw_u32(U32.from_nat(correct), U32.from_nat(1n+tp)))

def Laws.accuracy_bounded(correct, misses):
  accuracy_step_bounded(correct, Nat.add(correct, misses))

def Laws.victory_clears_round_fields(st, reason, wheel_seed, next_rng):
  match st:
    case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}:
      {==}

def Laws.lobby_reset_clears_round_fields(st):
  match st:
    case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, config, _, _, _, _, _, _, _}:
      match config:
        case T.CoreRoundConfig{_, _, _, _, _, _}:
          {==}

def Laws.pack_choice_clears_deadline(st, chosen, next_rng):
  match st:
    case T.RoomState{_, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _}:
      {==}

def Laws.empty_room_clean(rng_seed):
  {==}

def Laws.phase_codec_roundtrip(p):
  match p:
    case T.Lobby{}:
      {==}
    case T.Playing{}:
      {==}
    case T.Victory{}:
      {==}

def Laws.end_reason_codec_roundtrip(r):
  match r:
    case T.Cleared{}:
      {==}
    case T.Timeout{}:
      {==}

# === Tier B Helper Lemmas & Proofs ===

def str_in_cons_false(+target: String, +h: String, +rest: List<&2, String>, eq_th: Bool, e_eq: {String.eq(target, h) == eq_th : Bool}, e_false: {eq_th == False{} : Bool}, rest_false: {S.str_in(target, rest) == False{} : Bool}) -> {S.str_in(target, h <> rest) == False{} : Bool}:
  %Equal.sym(Bool, String.eq(target, h), eq_th, e_eq) : {S.str_in_step(_, S.str_in(target, rest)) == False{} : Bool}
  %Equal.sym(Bool, eq_th, False{}, e_false) : {S.str_in_step(_, S.str_in(target, rest)) == False{} : Bool}
  rest_false

def remove_str_not_member_step(
  +target: String,
  +h: String,
  +rest: List<&2, String>,
  +eq_ht: Bool,
  e_sym: {String.eq(target, h) == eq_ht : Bool},
  ih: {S.str_in(target, rest) == False{} : Bool}
) -> {S.str_in(target, K.remove_str_step(h, rest, eq_ht)) == False{} : Bool}:
  match eq_ht:
    case True{}:
      ih
    case False{}:
      str_in_cons_false(target, h, rest, False{}, e_sym, {==}, ih)

def Laws.remove_str_not_member(target, xs):
  match xs:
    case Nil{}:
      {==}
    case +h <> +t:
      remove_str_not_member_step(target, h, K.remove_str(target, t), String.eq(h, target), L.str_eq_sym(target, h), Laws.remove_str_not_member(target, t))

def remove_str_len_le_step(
  +h: String,
  +rem: List<&2, String>,
  +orig: List<&2, String>,
  eq: Bool,
  ih: {Nat.is_le(S.str_list_len(rem), S.str_list_len(orig)) == True{} : Bool}
) -> {Nat.is_le(S.str_list_len(K.remove_str_step(h, rem, eq)), 1n+S.str_list_len(orig)) == True{} : Bool}:
  match eq:
    case True{}:
      L.nat_le_step(S.str_list_len(rem), S.str_list_len(orig), ih)
    case False{}:
      ih

def Laws.remove_str_len_le(target, xs):
  match xs:
    case Nil{}:
      {==}
    case +h <> +t:
      remove_str_len_le_step(h, K.remove_str(target, t), t, String.eq(h, target), Laws.remove_str_len_le(target, t))

def str_in_step_false_head(eq: Bool, rest: Bool, h: {S.str_in_step(eq, rest) == False{} : Bool}) -> {eq == False{} : Bool}:
  match eq:
    case True{}:
      Empty.absurd({True{} == False{} : Bool}, L.bool_true_ne_false(h))
    case False{}:
      {==}

def str_in_step_false_tail(eq: Bool, +rest: Bool, h: {S.str_in_step(eq, rest) == False{} : Bool}) -> {rest == False{} : Bool}:
  match eq:
    case True{}:
      Empty.absurd({rest == False{} : Bool}, L.bool_true_ne_false(h))
    case False{}:
      h

def str_in_remove_false_step(
  +x: String,
  +hd: String,
  +rem: List<&2, String>,
  eq_ht: Bool,
  h_xh_false: {String.eq(x, hd) == False{} : Bool},
  ih: {S.str_in(x, rem) == False{} : Bool}
) -> {S.str_in(x, K.remove_str_step(hd, rem, eq_ht)) == False{} : Bool}:
  match eq_ht:
    case True{}:
      ih
    case False{}:
      str_in_cons_false(x, hd, rem, False{}, h_xh_false, {==}, ih)

def str_in_remove_false(+x: String, +target: String, +xs: List<&2, String>, +h_not: {S.str_in(x, xs) == False{} : Bool}) -> {S.str_in(x, K.remove_str(target, xs)) == False{} : Bool}:
  match xs:
    case Nil{}:
      {==}
    case +hd <> +t:
      h_xh = str_in_step_false_head(String.eq(x, hd), S.str_in(x, t), h_not)
      h_tl = str_in_step_false_tail(String.eq(x, hd), S.str_in(x, t), h_not)
      str_in_remove_false_step(x, hd, K.remove_str(target, t), String.eq(hd, target), h_xh, str_in_remove_false(x, target, t, h_tl))

def no_dups_step_left(rest_ok: Bool, not_in: Bool, h: {S.no_dups_step(rest_ok, not_in) == True{} : Bool}) -> {not_in == True{} : Bool}:
  match not_in:
    case False{}:
      Empty.absurd({False{} == True{} : Bool}, L.bool_false_ne_true(h))
    case True{}:
      {==}

def no_dups_step_right(+rest_ok: Bool, not_in: Bool, h: {S.no_dups_step(rest_ok, not_in) == True{} : Bool}) -> {rest_ok == True{} : Bool}:
  match not_in:
    case False{}:
      Empty.absurd({rest_ok == True{} : Bool}, L.bool_false_ne_true(h))
    case True{}:
      h

def bool_not_true_is_false(b: Bool, h: {Bool.not(b) == True{} : Bool}) -> {b == False{} : Bool}:
  match b:
    case False{}:
      {==}
    case True{}:
      Empty.absurd({True{} == False{} : Bool}, L.bool_false_ne_true(h))

def no_dups_cons_intro(+hd: String, +rem: List<&2, String>, h_not: {S.str_in(hd, rem) == False{} : Bool}, h_rest: {S.no_dups(rem) == True{} : Bool}) -> {S.no_dups(hd <> rem) == True{} : Bool}:
  %Equal.sym(Bool, S.str_in(hd, rem), False{}, h_not) : {S.no_dups_step(S.no_dups(rem), Bool.not(_)) == True{} : Bool}
  h_rest

def remove_str_nodups_step(
  +hd: String,
  +target: String,
  +t: List<&2, String>,
  eq_ht: Bool,
  h_not_in_t: {S.str_in(hd, t) == False{} : Bool},
  h_rem_nodups: {S.no_dups(K.remove_str(target, t)) == True{} : Bool}
) -> {S.no_dups(K.remove_str_step(hd, K.remove_str(target, t), eq_ht)) == True{} : Bool}:
  match eq_ht:
    case True{}:
      h_rem_nodups
    case False{}:
      no_dups_cons_intro(hd, K.remove_str(target, t), str_in_remove_false(hd, target, t, h_not_in_t), h_rem_nodups)

def remove_str_nodups_go(+target: String, +xs: List<&2, String>, +h: {S.no_dups(xs) == True{} : Bool}) -> {S.no_dups(K.remove_str(target, xs)) == True{} : Bool}:
  match xs:
    case Nil{}:
      {==}
    case +hd <> +t:
      h_not = bool_not_true_is_false(S.str_in(hd, t), no_dups_step_left(S.no_dups(t), Bool.not(S.str_in(hd, t)), h))
      h_tl = no_dups_step_right(S.no_dups(t), Bool.not(S.str_in(hd, t)), h)
      remove_str_nodups_step(hd, target, t, String.eq(hd, target), h_not, remove_str_nodups_go(target, t, h_tl))

def Laws.remove_str_preserves_nodups(target, xs, h):
  remove_str_nodups_go(target, xs, h)

def str_in_snoc_step(eq: Bool, rest: Bool, ih: {rest == True{} : Bool}) -> {S.str_in_step(eq, rest) == True{} : Bool}:
  match eq:
    case True{}:
      {==}
    case False{}:
      ih

def str_in_snoc(+feat: String, +xs: List<&2, String>) -> {S.str_in(feat, T.str_list_snoc(xs, feat)) == True{} : Bool}:
  match xs:
    case Nil{}:
      %Equal.sym(Bool, String.eq(feat, feat), True{}, L.str_eq_refl(feat)) : {S.str_in_step(_, False{}) == True{} : Bool}
      {==}
    case +h <> +t:
      str_in_snoc_step(String.eq(feat, h), S.str_in(feat, T.str_list_snoc(t, feat)), str_in_snoc(feat, t))

def str_in_snoc_other_step(+eq: Bool, +rest: Bool, h_xh: {eq == False{} : Bool}, ih: {rest == False{} : Bool}) -> {S.str_in_step(eq, rest) == False{} : Bool}:
  %Equal.sym(Bool, eq, False{}, h_xh) : {S.str_in_step(_, rest) == False{} : Bool}
  ih

def str_in_snoc_other(+x: String, +feat: String, +xs: List<&2, String>, +h_in: {S.str_in(x, xs) == False{} : Bool}, h_ne: {String.eq(x, feat) == False{} : Bool}) -> {S.str_in(x, T.str_list_snoc(xs, feat)) == False{} : Bool}:
  match xs:
    case Nil{}:
      %Equal.sym(Bool, String.eq(x, feat), False{}, h_ne) : {S.str_in_step(_, False{}) == False{} : Bool}
      {==}
    case +h <> +t:
      h_xh = str_in_step_false_head(String.eq(x, h), S.str_in(x, t), h_in)
      h_tl = str_in_step_false_tail(String.eq(x, h), S.str_in(x, t), h_in)
      str_in_snoc_other_step(String.eq(x, h), S.str_in(x, T.str_list_snoc(t, feat)), h_xh, str_in_snoc_other(x, feat, t, h_tl, h_ne))

def str_in_eq_contains_same(b: Bool, r1: Bool, r2: Bool, ih: {r1 == r2 : Bool}) -> {S.str_in_step(b, r1) == T.str_list_contains_step(b, r2) : Bool}:
  match b:
    case True{}:
      {==}
    case False{}:
      ih

def str_in_eq_contains_step(+b1: Bool, +b2: Bool, +r1: Bool, +r2: Bool, eb: {b1 == b2 : Bool}, ih: {r1 == r2 : Bool}) -> {S.str_in_step(b1, r1) == T.str_list_contains_step(b2, r2) : Bool}:
  %Equal.sym(Bool, b1, b2, eb) : {S.str_in_step(_, r1) == T.str_list_contains_step(b2, r2) : Bool}
  str_in_eq_contains_same(b2, r1, r2, ih)

def str_in_eq_contains(+x: String, xs: List<&2, String>) -> {S.str_in(x, xs) == T.str_list_contains(xs, x) : Bool}:
  match xs:
    case Nil{}:
      {==}
    case +h <> +t:
      str_in_eq_contains_step(String.eq(x, h), String.eq(h, x), S.str_in(x, t), T.str_list_contains(t, x), L.str_eq_sym(x, h), str_in_eq_contains(x, t))

def claim_str_in_step(+feat: String, +found: List<&2, String>, +exists: Bool, e_eq: {S.str_in(feat, found) == exists : Bool}) -> {S.str_in(feat, K.claim_str_step(feat, found, exists)) == True{} : Bool}:
  match exists:
    case True{}:
      e_eq
    case False{}:
      str_in_snoc(feat, found)

def Laws.claim_str_in_list(feat, found):
  claim_str_in_step(feat, found, T.str_list_contains(found, feat), str_in_eq_contains(feat, found))

def snoc_preserves_nodups(+feat: String, +xs: List<&2, String>, +h_nodups: {S.no_dups(xs) == True{} : Bool}, +h_not_in: {S.str_in(feat, xs) == False{} : Bool}) -> {S.no_dups(T.str_list_snoc(xs, feat)) == True{} : Bool}:
  match xs:
    case Nil{}:
      {==}
    case +hd <> +t:
      h_hd_not = bool_not_true_is_false(S.str_in(hd, t), no_dups_step_left(S.no_dups(t), Bool.not(S.str_in(hd, t)), h_nodups))
      h_tl_nodups = no_dups_step_right(S.no_dups(t), Bool.not(S.str_in(hd, t)), h_nodups)
      h_feat_ne_hd = str_in_step_false_head(String.eq(feat, hd), S.str_in(feat, t), h_not_in)
      h_hd_ne_feat = Equal.trans(Bool, String.eq(hd, feat), String.eq(feat, hd), False{}, L.str_eq_sym(hd, feat), h_feat_ne_hd)
      h_feat_not_tl = str_in_step_false_tail(String.eq(feat, hd), S.str_in(feat, t), h_not_in)
      no_dups_cons_intro(
        hd,
        T.str_list_snoc(t, feat),
        str_in_snoc_other(hd, feat, t, h_hd_not, h_hd_ne_feat),
        snoc_preserves_nodups(feat, t, h_tl_nodups, h_feat_not_tl)
      )

def claim_str_nodups_step(+feat: String, +found: List<&2, String>, +exists: Bool, e_eq: {S.str_in(feat, found) == exists : Bool}, h_nodups: {S.no_dups(found) == True{} : Bool}) -> {S.no_dups(K.claim_str_step(feat, found, exists)) == True{} : Bool}:
  match exists:
    case True{}:
      h_nodups
    case False{}:
      snoc_preserves_nodups(feat, found, h_nodups, e_eq)

def Laws.claim_str_preserves_nodups(feat, found, h):
  claim_str_nodups_step(feat, found, T.str_list_contains(found, feat), str_in_eq_contains(feat, found), h)

def ghost_step_total(
  +pid: String,
  last_seen_opt: Maybe<&2, T.Ts>,
  +now_ms: T.Ts,
  +is_live: Bool,
  stamp_interval_ms: U32,
  +ghosts: List<&2, String>,
  +kept: List<&2, String>,
  stamps: List<&2, T.GhostStamp>,
  evict: Bool
) -> {S.ghost_plan_total(G.ghost_step(pid, last_seen_opt, now_ms, is_live, stamp_interval_ms, T.GhostSweepPlan{ghosts, kept, stamps}, evict)) == 1n+Nat.add(S.str_list_len(ghosts), S.str_list_len(kept)) : Nat}:
  match evict:
    case True{}:
      {==}
    case False{}:
      L.nat_add_succ_r(S.str_list_len(ghosts), S.str_list_len(kept))

def ghost_sweep_cons_total(
  +pid: String,
  last_seen_opt: Maybe<&2, T.Ts>,
  +now_ms: T.Ts,
  +is_live: Bool,
  stamp_interval_ms: U32,
  +rest: T.GhostSweepPlan,
  evict: Bool,
  +tail_len: Nat,
  ih: {S.ghost_plan_total(rest) == tail_len : Nat}
) -> {S.ghost_plan_total(G.ghost_step(pid, last_seen_opt, now_ms, is_live, stamp_interval_ms, rest, evict)) == 1n+tail_len : Nat}:
  match rest:
    case T.GhostSweepPlan{+ghosts, +kept, stamps}:
      Equal.trans(
        Nat,
        S.ghost_plan_total(G.ghost_step(pid, last_seen_opt, now_ms, is_live, stamp_interval_ms, T.GhostSweepPlan{ghosts, kept, stamps}, evict)),
        1n+Nat.add(S.str_list_len(ghosts), S.str_list_len(kept)),
        1n+tail_len,
        ghost_step_total(pid, last_seen_opt, now_ms, is_live, stamp_interval_ms, ghosts, kept, stamps, evict),
        Equal.cong(Nat, Nat, n => 1n+n, Nat.add(S.str_list_len(ghosts), S.str_list_len(kept)), tail_len, ih)
      )

def Laws.ghost_sweep_partition_count(players, live_ids, now_ms, grace_ms, stamp_interval_ms):
  match players:
    case Nil{}:
      {==}
    case T.StoredPlayer{+pid, _, _, _, +last_seen_opt} <> +t:
      +is_live = T.str_list_contains(live_ids, pid)
      +last_seen = Maybe.default(&2, T.Ts, last_seen_opt, now_ms)
      evict = G.ghost_is_evict(is_live, last_seen, now_ms, grace_ms)
      ghost_sweep_cons_total(
        pid,
        last_seen_opt,
        now_ms,
        is_live,
        stamp_interval_ms,
        G.plan_ghost_sweep_pure(t, live_ids, now_ms, grace_ms, stamp_interval_ms),
        evict,
        S.players_len_nat(t),
        Laws.ghost_sweep_partition_count(t, live_ids, now_ms, grace_ms, stamp_interval_ms)
      )

def Laws.ghost_sweep_never_evicts_live(last_seen, now_ms, grace_ms):
  {==}
