const { $, el, relativeTime, autoRefresh } = window.Suite;
const ORIGIN = 'https://place.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Place',
  subtitle: 'Shared pixel canvas',
  lead: 'View the shared pixel canvas from place.rotur.dev.',
  accent: '#57cdac',
  onSignedIn: async () => { build(); load(); autoRefresh(() => load(), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="refresh" class="btn accent">Refresh canvas</button>
        <span class="pill" id="count"></span>
      </div>
    </div>
    <div class="card pad">
      <canvas id="canvas" width="512" height="512" style="max-width:100%;background:#111;border-radius:8px;image-rendering:pixelated"></canvas>
    </div>
    <div class="cards" id="recent"></div>
    <p class="muted small" id="status"></p>`;
  $('refresh').addEventListener('click', load);
}

function hexToRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

async function load() {
  const status = $('status');
  status.textContent = 'Loading…';
  try {
    await window.roturSuite.svcSession('place.rotur.dev', 'rotur-place').catch(() => {});
    const result = await window.roturSuite.svc({ url: `${ORIGIN}/api/canvas` });
    if (!result.ok) throw new Error(result.body?.error || `Place answered ${result.status}`);
    const body = result.body || {};
    const width = Number(body.width) || 512;
    const height = Number(body.height) || 512;
    const palette = Array.isArray(body.palette) && body.palette.length ? body.palette : ['#ffffff', '#222222'];
    const canvas = $('canvas');
    const ctx = canvas.getContext('2d');
    let painted = 0;
    if (Array.isArray(body.canvas) && body.canvas.length === width * height && typeof body.canvas[0] === 'number') {
      canvas.width = width;
      canvas.height = height;
      const image = ctx.createImageData(width, height);
      for (let i = 0; i < body.canvas.length; i += 1) {
        const [r, g, b] = hexToRgb(palette[body.canvas[i]] || '#222222');
        image.data[i * 4] = r;
        image.data[i * 4 + 1] = g;
        image.data[i * 4 + 2] = b;
        image.data[i * 4 + 3] = 255;
        if (body.canvas[i] !== 0) painted += 1;
      }
      ctx.putImageData(image, 0, 0);
    } else {
      const objects = Array.isArray(body.canvas) ? body.canvas : [];
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, width, height);
      for (const pixel of objects) {
        const index = Number(pixel.color);
        ctx.fillStyle = palette[index] || (typeof pixel.color === 'string' ? pixel.color : '#ffffff');
        ctx.fillRect(Number(pixel.x), Number(pixel.y), 1, 1);
        painted += 1;
      }
    }
    $('count').textContent = `${width}×${height} canvas · ${painted} placed pixels`;
    const recent = Array.isArray(body.recent) ? body.recent : [];
    const host = $('recent');
    host.innerHTML = '';
    for (const entry of recent.slice(0, 12)) {
      const swatch = el('span', { class: 'pill', text: `color ${entry.color}` });
      swatch.style.borderLeft = `6px solid ${palette[entry.color] || '#fff'}`;
      host.append(el('div', { class: 'card item row-between' }, [
        el('div', {}, [
          el('strong', { text: `@${entry.username || 'unknown'}` }),
          el('div', { class: 'meta', text: `(${entry.x}, ${entry.y}) · ${entry.count || 1} px · ${relativeTime(entry.ts || 0)}` }),
        ]),
        swatch,
      ]));
    }
    status.textContent = '';
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}
