import Base
import ./types.bend as T
import ./laws_kernel.bend as K

def spike_is_unanimous(vote_count: Nat, player_count: Nat) -> Bool:
  K.is_unanimous(vote_count, player_count)

def spike_ts_eq(ahi: U32, alo: U32, bhi: U32, blo: U32) -> Bool:
  T.ts_eq(T.Ts{ahi, alo}, T.Ts{bhi, blo})
