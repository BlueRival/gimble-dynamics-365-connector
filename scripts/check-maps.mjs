// `npm run check:maps`: fails when a source map in the built package names a source the package does not ship. It reads
// what `npm pack --dry-run --json` prints. A package without a map fails too, because then nothing was checked.

import { readFileSync } from 'node:fs';
import { missingSources } from './maps.mjs';

const [{ name, files }] = JSON.parse(readFileSync(0, 'utf8'));
const packed = files.map(({ path }) => path);
const maps = Object.fromEntries(
  packed.filter((file) => file.endsWith('.map')).map((file) => [file, JSON.parse(readFileSync(file, 'utf8'))]),
);
const count = Object.keys(maps).length;
if (count === 0) throw new Error(`${name} has no source map. Run npm run build first.`);

const missing = missingSources(packed, maps);
for (const { map, source } of missing)
  console.error(`${name}: ${map} names ${source}, which the package does not ship.`);
console.log(`${name}: ${count} source maps, ${missing.length} missing sources.`);
if (missing.length > 0) process.exitCode = 1;
