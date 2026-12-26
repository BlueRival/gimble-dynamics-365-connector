// Fails when a code file of the list it is given has a comment that switches a lint rule off. `npm run lint` gives
// it the files git has, and new ones it does not ignore, each with a zero character after it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { suppressionLines } from './suppressions.mjs';

const root = path.resolve(import.meta.dirname, '..');
// git still lists a deleted file until the deletion is staged.
const files = readFileSync(0, 'utf8')
  .split('\0')
  .filter((file) => /\.[cm]?[jt]s$/.test(file) && existsSync(path.join(root, file)));
// A list that could not be made must not pass as a repository without faults.
if (files.length === 0) throw new Error('The list of files to check is empty.');
const found = files.flatMap((file) =>
  suppressionLines(readFileSync(path.join(root, file), 'utf8')).map((line) => `${file}:${line}`),
);
for (const place of found) {
  console.error(`${place}: this comment switches a lint rule off. Remove it and fix the code it hides.`);
}
if (found.length > 0) process.exitCode = 1;
