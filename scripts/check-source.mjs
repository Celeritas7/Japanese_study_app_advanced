import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
const root = resolve(new URL('..', import.meta.url).pathname);
const checked = new Set();
function check(file) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || 'Source syntax check failed');
}
async function moduleFile(file) {
  file = resolve(file);
  if (checked.has(file)) return;
  const text = await readFile(file, 'utf8'); check(file); checked.add(file);
  for (const match of text.matchAll(/(?:import|export)\s[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g)) {
    if (match[1].startsWith('.')) await moduleFile(resolve(dirname(file), match[1].split('?')[0]));
  }
}
const temporary = await mkdtemp(join(tmpdir(), 'ol3c-japanese-'));
let inline = 0;
try {
  for (const filename of ['index.html', 'anime-reader.html', 'script-reader.html', 'data-manager.html', 'kanji-stories.html']) {
    const html = await readFile(join(root, filename), 'utf8');
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      const src = /\bsrc=['"]([^'"]+)['"]/.exec(attributes)?.[1];
      if (src) { if (!src.startsWith('http')) await moduleFile(join(root, src.split('?')[0])); continue; }
      if (!body.trim()) continue;
      const file = join(temporary, `${inline++}.${attributes.includes('module') ? 'mjs' : 'cjs'}`);
      await writeFile(file, body); check(file);
      for (const match of body.matchAll(/\bimport\s[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g)) {
        if (match[1].startsWith('.')) await moduleFile(join(root, match[1].split('?')[0]));
      }
    }
  }
  console.log(`PASS: ${checked.size} reachable local modules and ${inline} inline scripts parse`);
} finally { await rm(temporary, { recursive: true, force: true }); }
