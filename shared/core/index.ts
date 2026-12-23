/**
 * Single opaque entrypoint for the GeoRush deterministic core.
 * External callers (`worker/`, `client/`, `sim/`, `tests/`) must import only
 * from `shared/core/index.ts` (or types from `shared/core/contract.ts`).
 */
import { bendGameCore } from "./bend.ts";
import {
  decodePersistedState,
  decodeSnapshot,
  encodePersistedState,
  encodeSnapshot,
} from "./codec.ts";
import type { GameCore } from "./contract.ts";
import { initialState, reduce } from "./reducer.ts";
import { view } from "./view.ts";

export {
  ALARM_INTERVAL_MS,
  CORE_CONSTANTS,
  GHOST_GRACE_MS,
  GHOST_STAMP_INTERVAL_MS,
  MAX_AVATAR_LENGTH,
  MAX_GUESS_ID_LENGTH,
  MAX_LOCKOUT_MS,
  MAX_NAME_LENGTH,
  MAX_ORDER_ID_LENGTH,
  MAX_ORDER_LENGTH,
  MAX_PARTICIPANTS,
  PACK_VOTE_WINDOW_MS,
} from "./contract.ts";

export type {
  CoreEnv,
  CoreGuessOutcome,
  CoreGuessOutcomeInput,
  CoreRoundConfig,
  CoreRoundConfigPatch,
  GameCore,
  JsonValue,
  PlayerTally,
  ReduceResult,
  RoomCommand,
  RoomEffect,
  RoomEvent,
  RoomState,
  StoredPlayer,
  TimerId,
  UIPlayerRow,
  UIState,
} from "./contract.ts";

export { bendGameCore };

export const tsGameCore: GameCore = {
  initialState,
  reduce,
  view,
  encodeSnapshot,
  decodeSnapshot,
  encodePersistedState,
  decodePersistedState,
};
