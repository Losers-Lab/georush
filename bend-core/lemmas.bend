import Base

# Reusable proof lemmas for GeoRush's Bend 2 laws (owned by Carbon/Neon).
# All proofs are pure, terminating, and free of @unsafe/foreign/IO.

def cmp_flip(c: Cmp) -> Cmp:
  match c:
    case LT{}:
      GT{}
    case EQ{}:
      EQ{}
    case GT{}:
      LT{}

def bool_not_invol(b: Bool) -> {Bool.not(Bool.not(b)) == b : Bool}:
  match b:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_cmp_refl(b: Bool) -> {Bool.cmp(b, b) == EQ{} : Cmp}:
  match b:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_cmp_antisym(a: Bool, b: Bool) -> {cmp_flip(Bool.cmp(a, b)) == Bool.cmp(b, a) : Cmp}:
  match a b:
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

def bool_disc(b: Bool) -> Type:
  match b:
    case False{}:
      Empty
    case True{}:
      Unit

def bool_true_ne_false(e: {True{} == False{} : Bool}) -> Empty:
  %e : bool_disc(_)
  Unit{}

def bool_false_ne_true(e: {False{} == True{} : Bool}) -> Empty:
  %Equal.sym(Bool, False{}, True{}, e) : bool_disc(_)
  Unit{}

def nat_is_eq_refl(n: Nat) -> {Nat.is_eq(n, n) == True{} : Bool}:
  match n:
    case 0n:
      {==}
    case 1n+p:
      nat_is_eq_refl(p)

def nat_is_le_refl(n: Nat) -> {Nat.is_le(n, n) == True{} : Bool}:
  match n:
    case 0n:
      {==}
    case 1n+p:
      nat_is_le_refl(p)

def nat_le_step(a: Nat, b: Nat, h: {Nat.is_le(a, b) == True{} : Bool}) -> {Nat.is_le(a, 1n+b) == True{} : Bool}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      {==}
    case 1n+ap 0n:
      Empty.absurd({Nat.is_le(1n+ap, 1n) == True{} : Bool}, bool_false_ne_true(h))
    case 1n+ap 1n+bp:
      nat_le_step(ap, bp, h)

def nat_min_le_l(+a: Nat, +b: Nat) -> {Nat.is_le(Nat.min(a, b), a) == True{} : Bool}:
  match a b:
    case 0n 0n:
      {==}
    case 0n 1n+bp:
      {==}
    case 1n+ap 0n:
      {==}
    case 1n+ap 1n+bp:
      nat_min_le_l(ap, bp)

def nat_add_zero_r(n: Nat) -> {Nat.add(n, 0n) == n : Nat}:
  match n:
    case 0n:
      {==}
    case 1n+p:
      %nat_add_zero_r(p) : {1n+Nat.add(p, 0n) == 1n+_ : Nat}
      {==}

def nat_add_succ_r(a: Nat, b: Nat) -> {Nat.add(a, 1n+b) == 1n+Nat.add(a, b) : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      %nat_add_succ_r(p, b) : {1n+Nat.add(p, 1n+b) == 1n+_ : Nat}
      {==}

def word_cmp_refl(+n: Nat, +a: Word(n)) -> {Word.cmp(n, a, a) == EQ{} : Cmp}:
  match n:
    case 0n:
      match a:
        case WNil{}:
          {==}
    case 1n+p:
      match a:
        case WCon{ab, at}:
          %Equal.sym(Cmp, Word.cmp(p, at, at), EQ{}, word_cmp_refl(p, at)) : {Word.cmp.fin(ab, ab, _) == EQ{} : Cmp}
          bool_cmp_refl(ab)

def word_cmp_fin_antisym(ab: Bool, bb: Bool, t: Cmp) -> {cmp_flip(Word.cmp.fin(ab, bb, t)) == Word.cmp.fin(bb, ab, cmp_flip(t)) : Cmp}:
  match t:
    case LT{}:
      {==}
    case EQ{}:
      bool_cmp_antisym(ab, bb)
    case GT{}:
      {==}

def word_cmp_antisym(+n: Nat, +a: Word(n), +b: Word(n)) -> {cmp_flip(Word.cmp(n, a, b)) == Word.cmp(n, b, a) : Cmp}:
  match n:
    case 0n:
      match a b:
        case WNil{} WNil{}:
          {==}
    case 1n+p:
      match a b:
        case WCon{ab, at} WCon{bb, bt}:
          %word_cmp_antisym(p, at, bt) : {cmp_flip(Word.cmp.fin(ab, bb, Word.cmp(p, at, bt))) == Word.cmp.fin(bb, ab, _) : Cmp}
          word_cmp_fin_antisym(ab, bb, Word.cmp(p, at, bt))

def u32_cmp_refl(+a: U32) -> {U32.cmp(a, a) == EQ{} : Cmp}:
  match a:
    case U32{x}:
      word_cmp_refl(32n, x)

def u32_cmp_antisym(+a: U32, +b: U32) -> {cmp_flip(U32.cmp(a, b)) == U32.cmp(b, a) : Cmp}:
  match a b:
    case U32{x} U32{y}:
      word_cmp_antisym(32n, x, y)

def cmp_is_eq_flip(c: Cmp) -> {Cmp.is_eq(cmp_flip(c)) == Cmp.is_eq(c) : Bool}:
  match c:
    case LT{}:
      {==}
    case EQ{}:
      {==}
    case GT{}:
      {==}

def u32_is_eq_sym(+a: U32, +b: U32) -> {U32.is_eq(a, b) == U32.is_eq(b, a) : Bool}:
  e1 = Equal.cong(Cmp, Bool, c => Cmp.is_eq(c), cmp_flip(U32.cmp(a, b)), U32.cmp(b, a), u32_cmp_antisym(a, b))
  e2 = cmp_is_eq_flip(U32.cmp(a, b))
  Equal.trans(Bool, U32.is_eq(a, b), Cmp.is_eq(cmp_flip(U32.cmp(a, b))), U32.is_eq(b, a), Equal.sym(Bool, Cmp.is_eq(cmp_flip(U32.cmp(a, b))), U32.is_eq(a, b), e2), e1)

def u32_is_eq_refl(+a: U32) -> {U32.is_eq(a, a) == True{} : Bool}:
  %Equal.sym(Cmp, U32.cmp(a, a), EQ{}, u32_cmp_refl(a)) : {Cmp.is_eq(_) == True{} : Bool}
  {==}

def char_is_eq_refl(+c: Char) -> {Char.is_eq(c, c) == True{} : Bool}:
  match c:
    case Chr{x}:
      u32_is_eq_refl(x)

def char_is_eq_sym(+a: Char, +b: Char) -> {Char.is_eq(a, b) == Char.is_eq(b, a) : Bool}:
  match a b:
    case Chr{x} Chr{y}:
      u32_is_eq_sym(x, y)

def str_eq_refl(+s: String) -> {String.eq(s, s) == True{} : Bool}:
  match s:
    case SNil{}:
      {==}
    case SCon{h, t}:
      %Equal.sym(Bool, Char.is_eq(h, h), True{}, char_is_eq_refl(h)) : {String.eq.go(t, t, _) == True{} : Bool}
      str_eq_refl(t)

def str_eq_go_sym_same(t1: String, t2: String, s: Bool, ih: {String.eq(t1, t2) == String.eq(t2, t1) : Bool}) -> {String.eq.go(t1, t2, s) == String.eq.go(t2, t1, s) : Bool}:
  match s:
    case False{}:
      {==}
    case True{}:
      ih

def str_eq_go_sym(t1: String, t2: String, s1: Bool, s2: Bool, es: {s1 == s2 : Bool}, ih: {String.eq(t1, t2) == String.eq(t2, t1) : Bool}) -> {String.eq.go(t1, t2, s1) == String.eq.go(t2, t1, s2) : Bool}:
  %Equal.sym(Bool, s1, s2, es) : {String.eq.go(t1, t2, _) == String.eq.go(t2, t1, s2) : Bool}
  str_eq_go_sym_same(t1, t2, s2, ih)

def str_eq_sym(+a: String, +b: String) -> {String.eq(a, b) == String.eq(b, a) : Bool}:
  match a b:
    case SNil{} SNil{}:
      {==}
    case SNil{} SCon{h, t}:
      {==}
    case SCon{h, t} SNil{}:
      {==}
    case SCon{h1, t1} SCon{h2, t2}:
      str_eq_go_sym(t1, t2, Char.is_eq(h1, h2), Char.is_eq(h2, h1), char_is_eq_sym(h1, h2), str_eq_sym(t1, t2))
