import Base
import ./laws_kernel.bend as K

law unanimous_empty:
  for vote_count: Nat
  {K.is_unanimous(vote_count, 0n) == False{} : Bool}
