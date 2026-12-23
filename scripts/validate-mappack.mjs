#!/usr/bin/env node
// CLI wrapper: validates MapPack JSON files against docs/mappack-contract.md
// via the pure checks in lib/mappack-contract.mjs, and when a sibling
// <packId>.topojson exists, cross-checks the geometry join so an id mismatch
// can never ship as a blank map.
// Usage: node scripts/validate-mappack.mjs <pack.json> [more.json ...]

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PACK_FEATURE_IDS } from "../shared/pack-feature-ids.ts";
import { PACK_IDS } from "../shared/pack-manifest.ts";
import { validateGeometryJoin, validatePack } from "./lib/mappack-contract.mjs";

async function expandArgs(rawArgs) {
  const expanded = [];
  for (const arg of rawArgs) {
    if (!arg.includes("*")) {
      expanded.push(arg);
      continue;
    }
    const dir = path.dirname(arg);
    const pattern = path.basename(arg);
    const regex = new RegExp(
      "^" + pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*") + "$",
    );
    const entries = (await readdir(dir)).filter((name) => regex.test(name)).sort();
    for (const name of entries) {
      expanded.push(path.join(dir, name));
    }
  }
  return expanded;
}

async function main() {
  const packPaths = await expandArgs(process.argv.slice(2));
  if (packPaths.length === 0) {
    console.error("Usage: node scripts/validate-mappack.mjs <pack.json> [more.json ...]");
    process.exitCode = 1;
    return;
  }

  let failed = false;
  let validatedFeatures = 0;
  for (const packPath of packPaths) {
    let pack;
    try {
      pack = JSON.parse(await readFile(packPath, "utf8"));
    } catch (error) {
      console.error(`${packPath}: INVALID — ${error.message}`);
      failed = true;
      continue;
    }

    const violations = validatePack(pack);
    if (violations.length === 0) {
      violations.push(...(await validateGeometryJoin(packPath, pack)));
    }
    if (violations.length === 0) {
      const expected = PACK_FEATURE_IDS[pack.packId];
      const actual = pack.features.map((f) => f.id);
      if (!expected) {
        violations.push(
          `shared/pack-feature-ids.ts is missing packId "${pack.packId}" (run node scripts/generate-pack-feature-ids.mjs)`,
        );
      } else if (
        expected.length !== actual.length ||
        expected.some((id, idx) => id !== actual[idx])
      ) {
        violations.push(
          `shared/pack-feature-ids.ts is out of sync with ${pack.packId} features (run node scripts/generate-pack-feature-ids.mjs)`,
        );
      }
    }
    if (violations.length > 0) {
      failed = true;
      console.error(`${packPath}: INVALID (${violations.length} violation${violations.length === 1 ? "" : "s"})`);
      for (const violation of violations) console.error(`  - ${violation}`);
    } else {
      validatedFeatures += pack.features.length;
      console.log(`${packPath}: VALID — ${pack.features.length} features, packId "${pack.packId}"`);
    }
  }

  if (packPaths.length >= PACK_IDS.length) {
    const featureKeys = Object.keys(PACK_FEATURE_IDS);
    const sortedFeatureKeys = [...featureKeys].sort();
    const sortedManifestIds = [...PACK_IDS].sort();
    if (JSON.stringify(featureKeys) !== JSON.stringify(sortedFeatureKeys)) {
      console.error("shared/pack-feature-ids.ts keys are not sorted lexicographically");
      failed = true;
    }
    if (JSON.stringify(sortedFeatureKeys) !== JSON.stringify(sortedManifestIds)) {
      console.error("shared/pack-feature-ids.ts keys do not match shared/pack-manifest.ts PACK_IDS");
      failed = true;
    }
  }

  if (failed) {
    process.exitCode = 1;
  } else {
    console.log(`All packs passed validation (${validatedFeatures} features total).`);
  }
}

await main();
