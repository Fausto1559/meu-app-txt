import { readdir, readFile } from 'node:fs/promises';

const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
const manifestUrl = new URL('../supabase/homologation-migrations.manifest.json', import.meta.url);
const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
const actual = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort();
const expected = manifest.migrations.map((entry) => entry.filename).sort();
const errors = [];

if (manifest.profile !== 'homologation') errors.push('Manifest profile must be homologation.');
if (manifest.projectRef !== 'eerqeimqzkgdpvutjfhm') errors.push('Manifest points to an unexpected Supabase project.');

for (const entry of manifest.migrations) {
  const match = /^(\\d{14})_(.+)\\.sql$/.exec(entry.filename);
  if (!match || match[1] !== entry.version || match[2] !== entry.name) {
    errors.push(`Invalid migration version/name: ${entry.filename}`);
  }
}
for (const name of expected) if (!actual.includes(name)) errors.push(`Missing homologation migration: ${name}`);
for (const name of actual) if (!expected.includes(name)) errors.push(`Unexpected migration in homologation runner: ${name}`);
if (actual.length !== expected.length) errors.push(`Expected ${expected.length} files; found ${actual.length}.`);

if (errors.length) {
  console.error('Homologation migration guard failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Homologation migration guard passed: ${actual.length} SQL files match the reviewed allowlist.`);
console.log('Repository check only: no database connection or SQL execution.');
