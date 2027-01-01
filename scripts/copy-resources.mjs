// Copies the static extension resources next to the tsc output in dist/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const targets = [
  ['resources/icons', 'icons'],
  ['resources/metadata.json', 'metadata.json'],
  ['resources/schemas', 'schemas'],
];

for (const [source, target] of targets) {
  fs.cpSync(path.join(root, source), path.join(dist, target), { recursive: true, force: true });
}
