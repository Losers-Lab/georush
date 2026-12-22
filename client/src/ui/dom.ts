import type { GameState } from "../game/gameClient";
import { getAverCore } from "../../../aver-core/bridge/aver-bridge.mjs";

export type Screen = {
  update(state: GameState): void;
  destroy(): void;
};

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function setText(node: HTMLElement | null, text: string): void {
  if (node && node.textContent !== text) {
    node.textContent = text;
  }
}

export function formatClock(totalSeconds: number): string {
  return getAverCore().formatClock(Math.floor(totalSeconds));
}

export function accuracyPercent(correct: number, attempts: number): string {
  const misses = Math.max(0, attempts - correct);
  return getAverCore().formatAccuracy(correct, misses);
}
