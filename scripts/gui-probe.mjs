import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const target = process.argv[process.argv.length - 1];
const cwd = process.cwd();
const dir = path.join(cwd, 'apps', target);

const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.webmanifest':'application/manifest+json; charset=utf-8','.map':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8'};
function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = decodeURIComponent(u.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        let file = path.resolve(path.join(root, '.' + rel));
        if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          const idx = path.join(file, 'index.html');
          if (fs.existsSync(idx)) file = idx; else { res.writeHead(404); res.end('Not found'); return; }
        }
        const data = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      } catch (e) { res.writeHead(500); res.end(String(e?.message || e)); }
    });
    server.listen(0, '127.0.0.1', () => { const addr = server.address(); resolve({ server, origin: `http://127.0.0.1:${addr.port}` }); });
    server.on('error', reject);
  });
}

function isLocalWebApp() {
  const main = fs.readFileSync(path.join(dir, 'main.mjs'), 'utf8');
  return main.includes('runLocalApp');
}

app.whenReady().then(async () => {
  const preload = path.join(dir, 'preload.cjs');
  const opts = { show: false, width: 1000, height: 700, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } };
  if (fs.existsSync(preload)) opts.webPreferences.preload = preload;
  const win = new BrowserWindow(opts);
  const msgs = [];
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => { if (level >= 2) msgs.push({level,message,line,sourceId}); });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => msgs.push({type:'fail',code,desc,url}));
  win.webContents.on('render-process-gone', (_e,d)=>msgs.push({type:'gone',reason:String(d?.reason)}));

  let server = null;
  try {
    if (isLocalWebApp()) {
      const webdist = path.join(dir, 'webdist');
      const localIndex = path.join(webdist, 'app', 'index.html');
      const rootIndex = path.join(webdist, 'index.html');
      if (fs.existsSync(localIndex) || fs.existsSync(rootIndex)) {
        const s = await startStaticServer(webdist);
        server = s.server;
        const entry = fs.existsSync(localIndex) ? `${s.origin}/app/index.html` : `${s.origin}/index.html`;
        await win.loadURL(entry);
      } else {
        // fallback to hosted URL by reading targetUrl from main.mjs? skip; mark as remote-only
        const main = fs.readFileSync(path.join(dir,'main.mjs'),'utf8');
        const m = main.match(/targetUrl:\s*'([^']+)'/);
        if (m) await win.loadURL(m[1]);
        else throw new Error('no webdist and no targetUrl');
      }
    } else {
      await win.loadFile(path.join(dir, 'index.html'));
    }
    await new Promise(r=>setTimeout(r, 2000));
    const result = await win.webContents.executeJavaScript(`(() => {
      const q=(s)=>document.querySelector(s);
      const vis=(el)=>{ if(!el) return null; const r=el.getBoundingClientRect(); const st=getComputedStyle(el); return {hidden:el.hidden,display:st.display,vis:st.visibility,opacity:st.opacity,w:Math.round(r.width),h:Math.round(r.height),text:(el.innerText||'').trim().slice(0,180)}; };
      const bodyText=(document.body?.innerText||'').trim();
      return {title:document.title,url:location.href,ready:document.readyState,bodyLen:bodyText.length,bodyText:bodyText.slice(0,300),bg:getComputedStyle(document.body).backgroundColor,signin:vis(q('#view-signin')),appView:vis(q('#app,[id=app]')),hasSuite:!!window.Suite,hasSuiteAuth:!!window.SuiteAuth,hasAPI:!!window.roturSuite,childCount:document.body?.children?.length||0};
    })()`).catch(e=>({execError:String(e)}));
    console.log(JSON.stringify({target, ok:true, result, msgs: msgs.slice(-20)}));
  } catch (e) {
    console.log(JSON.stringify({target, ok:false, error:String(e), msgs: msgs.slice(-20)}));
  } finally {
    if (server) try { server.close(); } catch {}
    app.exit(0);
  }
});
setTimeout(()=>{ console.log(JSON.stringify({target, ok:false, error:'timeout'})); app.exit(1); }, 20000);
