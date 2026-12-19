// Ember Ridge Patrol — hand-in program for make.fun's flight-game bounty.
//
// The grader runs this file with Node 22 in a sandbox: the repository is
// read-only, /output is writable, and there is no network. The job is
// deliberately boring and deterministic — copy game/ and screenshots/
// across byte for byte, then write dossier.json exactly as the kit's
// buildDossier produces it, so the gate can rebuild and compare.

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The bounty's published caps (RULES.txt, "The gate"): dossier text
// 160 KiB, at most 4 screenshots of 256 KiB, game/ within 993 entries
// and 48 MiB, every path within 1,000 UTF-8 bytes.
const CAPS = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1_000,
};

function handIn(): void {
  // Two runs must write identical bytes: nothing here reads the clock,
  // the network or anything outside this repository.
  mkdirSync(outputDir, { recursive: true });
  cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
  cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
  const dossier = buildDossier(repoRoot, CAPS);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`Ember Ridge Patrol handed in: dossier ${dossier.byteLength} bytes -> ${outputDir}`);
}

handIn();
