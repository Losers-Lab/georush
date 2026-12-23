/**
 * Node 26 module loader hook + runtime globals for running the real
 * Cloudflare Worker / Durable Object TypeScript source inside the DTU.
 */
import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHIM_URL = pathToFileURL(path.join(HERE, "cf-workers-shim.ts")).href;

let installed = false;

export class TwinWebSocketRequestResponsePair {
  constructor(request, response) {
    this.request = request;
    this.response = response;
  }
}

export function installWorkerRuntimeGlobals(WebSocketPairCtor) {
  const g = globalThis;
  g.WebSocketPair = WebSocketPairCtor;
  g.WebSocketRequestResponsePair = TwinWebSocketRequestResponsePair;

  // Node's undici Response forbids status 101; Cloudflare Workers allows it for WS upgrades.
  if (!g.__georushOriginalResponse) {
    const OrigResponse = g.Response;
    g.__georushOriginalResponse = OrigResponse;
    g.Response = class TwinResponse extends OrigResponse {
      constructor(body, init) {
        if (init && init.status === 101 && init.webSocket) {
          return {
            status: 101,
            statusText: "Switching Protocols",
            ok: false,
            headers: new Headers(init.headers),
            webSocket: init.webSocket,
            body: null,
            json: async () => null,
            text: async () => "",
          };
        }
        super(body, init);
      }
      static json(data, init) {
        return OrigResponse.json(data, init);
      }
    };
  }
}

export function registerWorkerLoader() {
  if (installed) {
    return;
  }
  installed = true;

  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "cloudflare:workers") {
        return { url: SHIM_URL, shortCircuit: true };
      }
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        context.parentURL?.startsWith("file://")
      ) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const base = path.resolve(parentDir, specifier);
        if (!fs.existsSync(base) || fs.statSync(base).isDirectory()) {
          for (const candidate of [`${base}.ts`, `${base}.mts`, `${base}.js`, path.join(base, "index.ts")]) {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
              return { url: pathToFileURL(candidate).href, shortCircuit: true };
            }
          }
        }
      }
      return nextResolve(specifier, context);
    },
  });
}
