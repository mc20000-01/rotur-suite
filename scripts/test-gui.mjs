#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const electron = path.join(root, 'node_modules/.bin/electron');
const all = fs.readdirSync(path.join(root,'tests')).filter(f=>f.endsWith('.json')).map(f=>f.replace(/\.json$/,'')).sort();
const args = process.argv.slice(2).filter(a=>!a.startsWith('-'));
const names = args.length ? args : all;
const show = process.argv.includes('--show');

let pass=0, fail=0;
const results=[];
for (const name of names) {
  const r = spawnSync(electron, [
    '--no-sandbox',
    ...(process.env.WAYLAND_DISPLAY ? ['--ozone-platform=wayland'] : []),
    '--disable-gpu',
    'scripts/gui-harness.mjs',
    ...(show?['--show']:[]),
    name,
  ], {
    cwd: root,
    env: { ...process.env, ROTUR_TEST:'1', WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY||'wayland-0', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR||`/run/user/${process.getuid?.()??1000}`, DISPLAY: process.env.DISPLAY||':0' },
    encoding: 'utf8',
    timeout: 30000,
  });
  const out = (r.stdout||'').trim().split('\n').filter(Boolean);
  const last = out[out.length-1] || '';
  let parsed = null;
  try { parsed = JSON.parse(last); } catch { parsed = { target:name, ok:false, error:'no-json', raw:last.slice(0,300), stderr:(r.stderr||'').slice(-400) }; }
  results.push(parsed);
  if (parsed.ok) { pass++; console.log(`OK   ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${(parsed.problems||[]).join(',') || parsed.error || ''}`); if(parsed.result) console.log('  ', JSON.stringify(parsed.result).slice(0,260)); if(parsed.fatal?.length) console.log('  fatal:', JSON.stringify(parsed.fatal[0]).slice(0,260)); }
}
console.log(`\n${pass}/${pass+fail} passed`);
if (fail) process.exit(1);
