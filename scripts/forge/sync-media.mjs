// Run from the Arcanum checkout, linked with the Supabase CLI. No media in git or the PWA precache.
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const run = promisify(execFile);
const cli = async (...args) => (await run(process.execPath, ['node_modules/supabase/dist/supabase.js', ...args, '--linked'], { timeout: 240000 })).stdout;
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const root = resolve(process.env.FORGE_NOTEBOOKLM_DIR || 'D:/academico/engineering-forge-notebooklm');
const bucket = 'arcanum-forge-media';
const project = (await readFile('supabase/.temp/project-ref', 'utf8')).trim();
if (project !== 'tssmjabfszndxwlpzngv') throw Error('Vincula la CLI al proyecto Arcanum.');

async function inventory() {
  const sql = `select o.name, o.metadata->>'size' as bytes from storage.buckets b left join storage.objects o on b.id=o.bucket_id where b.id='${bucket}' and not b.public`;
  const rows = JSON.parse(await cli('db', 'query', sql, '-o', 'json'));
  if (!rows.length) throw Error('No se encontró el bucket privado de Arcanum.');
  return new Map(rows.map(r => [r.name, Number(r.bytes)]));
}

const { items } = await json(join(root, 'queue.json'));
const paths = new Map();
const ids = new Set();
for (const item of items) {
  const { id, module_slug: slug, kind, code } = item;
  if (!/^[a-z0-9]+$/.test(slug) || ids.has(id)) throw Error(`Entrada inválida: ${id}`);
  const route = await json(`src/forge/data/routes/${slug}.json`);
  const module = kind === 'module' && /^M\d{2}$/.test(id) && route.code === code;
  const lesson = kind === 'sublesson' && /^S\d{3}$/.test(id) && route.cells.some(c => c.code === code);
  const key = module ? slug : code;
  if ((!module && !lesson) || paths.has(key)) throw Error(`Correspondencia inválida: ${id} / ${code}`);
  paths.set(key, id);
  ids.add(id);
}
if (paths.size !== 187) throw Error('Cola incompleta');

async function sync() {
  const state = await json(join(root, 'state.json'));
  const local = [];
  for (const [key, id] of paths) {
    for (const [kind, ext] of [['audio', 'm4a'], ['video', 'mp4']]) {
      if (state.items[id]?.[kind]?.status !== 'downloaded') continue;
      const file = relative(process.cwd(), join(root, 'media', `${id}_${kind}.${ext}`));
      const { size } = await stat(file);
      if (!size) throw Error(`Archivo vacío: ${file}`);
      local.push({ file, size, name: `${key}/${kind}.${ext}`, type: `${kind}/mp4` });
    }
  }
  const remote = await inventory();
  const pending = local.filter(m => !remote.has(m.name));
  console.log(new Date().toISOString(), `${paths.size} contenidos, ${local.length} archivos, ${pending.length} por subir`);
  async function worker() {
    while (pending.length) {
      const { file, name, type } = pending.shift();
      try {
        await cli('storage', 'cp', file, `ss:///${bucket}/${name}`, '--content-type', type, '--experimental');
        console.log('Subido:', name);
      } catch (error) {
        console.error('No se pudo subir:', name, error.code);
      }
    }
  }
  if (pending.length) await Promise.all([worker(), worker()]);
  const checked = await inventory();
  const missing = local.filter(m => checked.get(m.name) !== m.size);
  if (missing.length) throw Error(`Falta verificar: ${missing.map(m => m.name).join(', ')}`);
  console.log(`Verificados ${local.length} archivos por nombre y tamaño.`);
}

do {
  await sync();
  if (!process.argv.includes('--watch') || (await json(join(root, 'state.json'))).quota?.blocked) break;
  await sleep(300000);
} while (true);
