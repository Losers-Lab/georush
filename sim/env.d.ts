/**
 * Minimal ambient declarations for Node built-ins used by sim/ harnesses
 * so tsconfig.sim.json typechecks strictly without installing @types/node.
 */
declare module "node:assert" {
  export function deepStrictEqual(actual: unknown, expected: unknown, message?: string | Error): void;
}
declare module "node:assert/strict" {
  const assert: {
    (value: unknown, message?: string | Error): asserts value;
    ok(value: unknown, message?: string | Error): asserts value;
    equal<T>(actual: T, expected: T, message?: string | Error): void;
    deepEqual<T>(actual: T, expected: T, message?: string | Error): void;
    rejects(fn: () => Promise<unknown>, regExpOrMsg?: RegExp | string): Promise<void>;
  };
  export default assert;
}
declare module "node:fs" {
  export function existsSync(p: string): boolean;
  export function readFileSync(p: string, enc: "utf8"): string;
  export function writeFileSync(p: string, data: string, enc: "utf8"): void;
  export function mkdirSync(p: string, opts?: { recursive?: boolean }): void;
  export function readdirSync(p: string): string[];
  const fs: {
    existsSync: typeof existsSync;
    readFileSync: typeof readFileSync;
    writeFileSync: typeof writeFileSync;
    mkdirSync: typeof mkdirSync;
    readdirSync: typeof readdirSync;
  };
  export default fs;
}
declare module "node:path" {
  export function resolve(...segments: string[]): string;
  export function join(...segments: string[]): string;
  export function dirname(p: string): string;
  export function relative(from: string, to: string): string;
  const path: {
    resolve: typeof resolve;
    join: typeof join;
    dirname: typeof dirname;
    relative: typeof relative;
  };
  export default path;
}
declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
interface ImportMeta {
  readonly url: string;
}
declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  exit(code?: number): never;
};
