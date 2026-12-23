import Base

# 64-bit epoch millisecond timestamp represented as two U32 halves
# (Bend 2 has no U64/F64). JS converts:
#   hi = Math.floor(ms / 4294967296) >>> 0
#   lo = ms >>> 0
type Ts is Data:
  Ts{hi: U32, lo: U32}

def cmp_eq(c: Cmp) -> Bool:
  match c:
    case EQ{}:
      True{}
    case LT{}:
      False{}
    case GT{}:
      False{}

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
