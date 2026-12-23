#!/usr/bin/env node
/**
 * Starts a local wrangler dev server against worker/wrangler.jsonc,
 * waits for /api/health, runs scripts/verify-room.mjs against localhost,
 * and always tears the server down cleanly.
 */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.VERIFY_PORT ?? 8787);
const HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;
const WS_URL = `ws://127.0.0.1:${PORT}/api/room`;

function checkPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function waitForHealth(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(HEALTH_URL);
      if (res.ok) return true;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
      killer.once("exit", () => resolve());
      killer.once("error", () => resolve());
    } else {
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
    }
  });
}

async function main() {
  const alreadyUp = await waitForHealth(1000);
  let child = null;
  if (!alreadyUp) {
    const portFree = await checkPortFree(PORT);
    if (!portFree) {
      console.error(`Port ${PORT} is busy but ${HEALTH_URL} did not respond ok`);
      process.exit(1);
    }
    const wranglerBin = path.join(
      ROOT,
      "worker",
      "node_modules",
      "wrangler",
      "bin",
      "wrangler.js",
    );
    child = spawn(
      process.execPath,
      [
        wranglerBin,
        "dev",
        "--config",
        path.join(ROOT, "worker", "wrangler.jsonc"),
        "--var",
        "OPEN_ROOMS:true",
        "--ip",
        "127.0.0.1",
        "--port",
        String(PORT),
      ],
      {
        cwd: path.join(ROOT, "worker"),
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let logs = "";
    child.stdout.on("data", (chunk) => {
      logs += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      logs += chunk.toString();
    });

    const ready = await waitForHealth(35_000);
    if (!ready) {
      console.error("Timed out waiting for local wrangler dev server:\n" + logs);
      await killTree(child);
      process.exit(1);
    }
  }

  let code = 1;
  try {
    code = await new Promise((resolve) => {
      const verifier = spawn(
        process.execPath,
        [path.join(ROOT, "scripts", "verify-room.mjs"), WS_URL],
        { cwd: ROOT, stdio: "inherit" },
      );
      verifier.once("exit", (exitCode) => resolve(exitCode ?? 1));
    });
  } finally {
    await killTree(child);
  }
  process.exit(code);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
