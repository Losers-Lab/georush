export class TwinWebSocketRequestResponsePair {
  readonly request: string;
  readonly response: string;
  constructor(request: string, response: string);
}
export function installWorkerRuntimeGlobals(WebSocketPairCtor: unknown): void;
export function registerWorkerLoader(): void;
