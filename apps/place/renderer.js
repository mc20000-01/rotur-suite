const { $, el } = window.Suite;
const ORIGIN = 'https://place.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Place',
  subtitle: 'Shared pixel canvas',
  lead: 'View the shared pixel canvas from place.rotur.dev.',
  accent: '#57cdac',
  onSignedIn: async () => { build(); load(); },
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
      <canvas id="canvas" width="512" height="512" style="max-width:100%;background:#111;border-radius:8px"></canvas>
    </div>
    <p class="muted small" id="status"></p>`;
  $('refresh').addEventListener('click', load);
}

function pixelColor(color) {
  if (typeof color === 'string') {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color;
    const n = Number(color);
    if (Number.isFinite(n)) color = n;
    else return '#ffffff';
  }
  return `#${((Number(color) >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
}

async function load() {
  const status = $('status');
  status.textContent = 'Loading…';
  try {
    await window.roturSuite.svcSession('place.rotur.dev', 'rotur-place').catch(() => {});
    const result = await window.roturSuite.svc({ url: `${ORIGIN}/api/canvas` });
    if (!result.ok) throw new Error(result.body?.error || `Place answered ${result.status}`);
    const body = result.body;
    const list = Array.isArray(body) ? body : (body.pixels || body.entries || body.canvas || []);
    const pixels = (Array.isArray(list) ? list : []).filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)));
    const canvas = $('canvas');
    const ctx = canvas.getContext('2d');
    const maxX = Math.max(64, ...pixels.map((p) => Number(p.x) + 1));
    const maxY = Math.max(64, ...pixels.map((p) => Number(p.y) + 1));
    const size = body.width || body.size || maxX;
    canvas.width = maxX;
    canvas.height = maxY;
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, maxX, maxY);
    for (const pixel of pixels) {
      ctx.fillStyle = pixelColor(pixel.color);
      ctx.fillRect(Number(pixel.x), Number(pixel.y), 1, 1);
    }
    $('count').textContent = `${pixels.length} pixels · ${size}px canvas`;
    status.textContent = pixels.length ? '' : 'Canvas is empty.';
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}
