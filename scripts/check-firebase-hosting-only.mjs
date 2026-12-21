import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile('firebase.hosting-only.json', 'utf8'));
assert.deepEqual(
  Object.keys(config).sort(),
  ['hosting'],
  'The isolated Firebase deploy config must contain Hosting only; Firestore and Functions are forbidden.',
);

assert.equal(config.hosting?.public, 'dist', 'Firebase Hosting must publish only the Vite build output.');
assert.ok(Array.isArray(config.hosting?.ignore), 'Hosting ignore list is required.');
assert.ok(config.hosting.ignore.includes('**/.*'), 'Hidden files must be excluded.');
assert.ok(config.hosting.ignore.includes('**/node_modules/**'), 'node_modules must be excluded.');
assert.deepEqual(
  config.hosting?.rewrites,
  [{ source: '**', destination: '/index.html' }],
  'Only the single-page-app fallback rewrite is allowed in this hosting-only preview config.',
);

console.log('PASS Firebase Hosting-only config: dist + SPA fallback; no Firestore, Functions, or billing deployment.');
