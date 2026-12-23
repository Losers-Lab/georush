/**
 * Loads canonical feature IDs from assets/mappacks/*.mappack.json once,
 * deterministically ordered by PACK_IDS.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PACK_IDS } from "../../shared/pack-manifest.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKS_DIR = path.join(ROOT, "assets", "mappacks");

let cached: Readonly<Record<string, readonly string[]>> | null = null;

export function loadPackFeatureIds(): Readonly<Record<string, readonly string[]>> {
  if (cached) {
    return cached;
  }
  const map: Record<string, readonly string[]> = {};
  for (const packId of PACK_IDS) {
    const file = path.join(PACKS_DIR, `${packId}.mappack.json`);
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as { features: { id: string }[] };
    map[packId] = parsed.features.map((f) => f.id);
  }
  cached = map;
  return cached;
}
