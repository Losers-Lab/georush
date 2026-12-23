/**
 * Runtime boundary enforcement helpers for DST and DTU tests.
 * - `deepFreeze` recursively freezes returned core state to catch accidental mutation.
 * - `assertPlainJsonBoundary` verifies values contain only plain JSON-serializable data
 *   with no undefined ambiguity, sparse arrays, class instances, or non-finite numbers.
 */
import { deepStrictEqual } from "node:assert";

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      deepFreeze(value[i]);
    }
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function validateJsonNode(value: unknown, path: string): void {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Boundary violation at ${path}: non-finite number ${String(value)}`);
    }
    return;
  }
  if (typeof value !== "object") {
    throw new Error(`Boundary violation at ${path}: disallowed type "${typeof value}"`);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!(i in value)) {
        throw new Error(`Boundary violation at ${path}[${i}]: sparse array hole`);
      }
      validateJsonNode(value[i], `${path}[${i}]`);
    }
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`Boundary violation at ${path}: non-plain prototype`);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    const child = (value as Record<string, unknown>)[key];
    if (child === undefined) {
      throw new Error(`Boundary violation at ${path}.${key}: undefined value (use null)`);
    }
    validateJsonNode(child, `${path}.${key}`);
  }
}

export function assertPlainJsonBoundary(value: unknown, label: string): void {
  validateJsonNode(value, label);
  const roundTripped = JSON.parse(JSON.stringify(value)) as unknown;
  deepStrictEqual(roundTripped, value);
}
