// Fails when a file of the list it is given holds a character outside ASCII. `npm run lint` gives it the files
// tracked by git, and those added and not yet ignored, each with a zero character after it.
import { readFileSync } from 'node:fs';
import { filesToCheck, nonAscii } from './ascii.mjs';

const files = filesToCheck(readFileSync(0, 'utf8'));
// A list that could not be made must not pass as a repository without faults.
if (files.length === 0) throw new Error('The list of files to check is empty.');
let failures = 0;
for (const file of files) {
  const bytes = readFileSync(file);
  if (bytes.includes(0)) continue;
  for (const { line, column, character } of nonAscii(bytes.toString('utf8'))) {
    console.error(`${file}:${line}:${column} ${character} is not ASCII.`);
    failures += 1;
  }
}
if (failures > 0) {
  console.error(`${failures} characters outside ASCII. Replace them with ASCII.`);
  process.exitCode = 1;
}
