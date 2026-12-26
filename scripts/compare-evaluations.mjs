import { readFileSync } from 'node:fs';

import { diagnostics } from '../apps/api/dist/diagnostics.js';
import { compare } from './evaluation.mjs';
function read(path) {
  return readFileSync(path, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
}
try {
  const [before, after] = process.argv.slice(2);
  console.log(JSON.stringify(compare(read(before), read(after))));
} catch {
  diagnostics.error(
    { event: 'evaluation.incompatible' },
    'provide two complete reports with different prompts and matching controls',
  );
  process.exitCode = 1;
}
