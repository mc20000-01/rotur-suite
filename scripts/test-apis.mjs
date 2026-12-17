#!/usr/bin/env node
// Live API check for every native app. Public endpoints must answer 200.
// Sign-in endpoints are checked for reachability (401 is expected with no token).
const checks = [
  ['photos', '/api/me', 'https://photos.rotur.dev/api/me', [200, 401], null],
  ['pounce', '/v2/posts', 'https://api.rotur.dev/v2/posts?limit=3', [200], (b) => Array.isArray(b)],
  ['pounce', '/v2/posts/top', 'https://api.rotur.dev/v2/posts/top?time_period=24h', [200], (b) => Array.isArray(b)],
  ['pounce', '/v2/users', 'https://api.rotur.dev/v2/users/SanDisk', [200], (b) => Boolean(b.username)],
  ['forums', '/api/feed/all', 'https://forums.rotur.dev/api/feed/all?page=1&sort=new', [200], (b) => Array.isArray(b.posts), { 'x-forums': '1' }],
  ['forums', '/api/me', 'https://forums.rotur.dev/api/me', [200], null, { 'x-forums': '1' }],
  ['devfund', '/api/stats', 'https://devfund.rotur.dev/api/stats', [200], (b) => typeof b === 'object'],
  ['devfund', '/api/petitions', 'https://devfund.rotur.dev/api/petitions?filter=all&sort=funded', [200], (b) => Array.isArray(b.petitions)],
  ['embed', '/api/comments', 'https://embed.rotur.dev/api/comments?thread=test', [200], (b) => Array.isArray(b.comments)],
  ['connect', '/api/session', 'https://connect.rotur.dev/api/session', [200], null],
  ['git', '/api/v1/repos/search', 'https://git.rotur.dev/api/v1/repos/search?limit=3', [200], (b) => Array.isArray(b.data)],
  ['place', '/api/canvas', 'https://place.rotur.dev/api/canvas', [200], (b) => Array.isArray(b.canvas) && Number.isFinite(b.width)],
  ['games', '/api/config', 'https://games.rotur.dev/api/config', [200], (b) => Boolean(b.app), { 'x-games': '1' }],
  ['originchats', '/info', 'https://chats.mistium.com/info', [200], (b) => Boolean(b.server)],
  ['gifs', '/api/gifs', 'https://gifs.originchats.com/api/gifs?q=cat&limit=3', [200], (b) => Array.isArray(b.gifs)],
  ['gifs', '/api/gifs/tags', 'https://gifs.originchats.com/api/gifs/tags?limit=5', [200], (b) => Array.isArray(b.tags)],
  ['reel', '/api/ice', 'https://reel.rotur.dev/api/ice', [200], (b) => Boolean(b.iceServers || b.data?.iceServers)],
];

const sockets = [
  ['sable', 'wss://sable.rotur.dev/api/ws'],
  ['games', 'wss://games.rotur.dev/api/live'],
  ['reel', 'wss://api.rotur.dev/status/ws'],
  ['connect', 'wss://connect.rotur.dev/ws'],
];

let pass = 0;
let fail = 0;

for (const [app, label, url, okStatuses, validate, headers] of checks) {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...(headers || {}) },
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let body = text;
    try { body = JSON.parse(text); } catch { /* keep text */ }
    const statusOk = okStatuses.includes(res.status);
    const shapeOk = !validate || validate(body);
    if (statusOk && shapeOk) {
      pass += 1;
      console.log(`OK   ${app.padEnd(12)} ${label} [${res.status}]`);
    } else {
      fail += 1;
      console.log(`FAIL ${app.padEnd(12)} ${label} [${res.status}] ${shapeOk ? '' : 'unexpected shape: ' + JSON.stringify(body).slice(0, 120)}`);
    }
  } catch (error) {
    fail += 1;
    console.log(`FAIL ${app.padEnd(12)} ${label} error: ${String(error?.message || error)}`);
  }
}

for (const [app, url] of sockets) {
  const result = await new Promise((resolve) => {
    let ws;
    let first = '';
    try {
      ws = new WebSocket(url);
      ws.onmessage = (e) => { first = String(e.data).slice(0, 80); };
      ws.onopen = () => { setTimeout(() => { try { ws.close(); } catch {} resolve('open ' + first); }, 900); };
      ws.onerror = () => resolve('error');
      setTimeout(() => resolve('timeout'), 8000);
    } catch (error) {
      resolve('throw ' + String(error?.message || error));
    }
  });
  if (result.startsWith('open')) {
    pass += 1;
    console.log(`OK   ${app.padEnd(12)} websocket ${result}`);
  } else {
    fail += 1;
    console.log(`FAIL ${app.padEnd(12)} websocket ${result}`);
  }
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
