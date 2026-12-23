import Base
import ./types.bend as T
import ./codec.bend as C
import ./view.bend as V
import ./reducer.bend as Red

# Explicit JS ESM export facade for `bend bend-core/exports.bend -o bend-core/dist/core.mjs`.
# Only non-IO defs defined directly in this file are included in `export default { ... }`.

def initial_state(rng_seed: U32) -> T.RoomState:
  Red.initial_state(rng_seed)

def reduce(state: T.RoomState, command: T.RoomCommand, env: T.CoreEnv) -> T.ReduceResult:
  Red.reduce(state, command, env)

def view(state: T.RoomState, player_id: Maybe<&2, String>, now_ms: T.Ts) -> T.UIState:
  V.view(state, player_id, now_ms)

def encode_snapshot(state: T.RoomState, now_ms: T.Ts, with_order: Bool) -> T.RoomSnapshotData:
  C.encode_snapshot(state, now_ms, with_order)

def decode_snapshot(snapshot: T.RoomSnapshotData, prior_order: List<&2, String>, rng_seed: U32) -> T.RoomState:
  C.decode_snapshot(snapshot, prior_order, rng_seed)
