#!/usr/bin/env node
// Builds/bundles local web frontends into apps/<slug>/webdist.
// Requires source clones in build/src/ (gitignored). For originChats it clones from GitHub if missing.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const run = (cmd, cwd=root) => execSync(cmd, { cwd, stdio: 'inherit', env: process.env });

const staticApps = [
  ['photos','build/src/photos/frontend','../static'],
  ['pounce','build/src/pounce/frontend','../static'],
  ['reel','build/src/reel/frontend','../static'],
  ['embed','build/src/embed/frontend','../static'],
  ['devfund','build/src/devfund/frontend','../static'],
  ['connect','build/src/connect/frontend','../static'],
  ['place','build/src/place/frontend','../static'],
];

function copyStatic(slug, staticDir) {
  const src = path.join(root, staticDir);
  const dst = path.join(root, 'apps', slug, 'webdist');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  fs.cpSync(src, path.join(dst,'static'), { recursive: true });
  const index = path.join(src, 'app/index.html');
  if (fs.existsSync(index)) {
    let html = fs.readFileSync(index, 'utf8');
    html = html.replace('href="/manifest.webmanifest"', 'href="/static/manifest.webmanifest"');
    html = html.replace('href="/icon-192.png"', 'href="/static/icons/icon-192.png"');
    html = html.replace('href="/icon-512.png"', 'href="/static/icons/icon-512.png"');
    fs.writeFileSync(path.join(dst,'index.html'), html);
    fs.mkdirSync(path.join(dst,'app'), { recursive: true });
    fs.writeFileSync(path.join(dst,'app/index.html'), html);
  }
  console.log('bundled', slug);
}

for (const [slug, frontend, staticRel] of staticApps) {
  const dir = path.join(root, frontend);
  if (!fs.existsSync(dir)) { console.log('skip (missing source)', slug); continue; }
  const hasNm = fs.existsSync(path.join(dir,'node_modules'));
  if (!hasNm) run('npm install', dir);
  run('npm run build', dir);
  copyStatic(slug, path.join(dir, staticRel));
}

// forums/games (bun, @rotur/ui local link)
for (const slug of ['forums','games']) {
  const dir = path.join(root, `build/src/${slug}/web`);
  if (!fs.existsSync(dir)) { console.log('skip (missing source)', slug); continue; }
  run('bun install', dir);
  run('bun run build', dir);
  const src = path.join(root, `build/src/${slug}/server/public`);
  const dst = path.join(root, 'apps', slug, 'webdist');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  console.log('bundled', slug);
}

// originchats
const oc = path.join(root, 'build/src/originchats-client');
if (!fs.existsSync(oc)) run('git clone --depth 1 https://github.com/originChats/client.git build/src/originchats-client');
run('npm install', oc);
run('npm run build', oc);
{
  const src = path.join(oc,'dist');
  const dst = path.join(root,'apps/originchats/webdist');
  fs.rmSync(dst,{recursive:true,force:true});
  fs.cpSync(src,dst,{recursive:true});
  console.log('bundled originchats');
}
