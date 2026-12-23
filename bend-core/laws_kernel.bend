import Base

def is_unanimous(vote_count: Nat, player_count: Nat) -> Bool:
  match player_count:
    case 0n:
      False{}
    case 1n+p:
      Nat.is_eq(vote_count, 1n+p)
