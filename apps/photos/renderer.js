const { $, el, bytes, toast, autoRefresh } = window.Suite;
const ORIGIN = 'https://photos.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Photos',
  subtitle: 'Photos kept with your Rotur account',
  lead: 'View photos and albums saved to your Rotur account.',
  accent: '#57cdac',
  onSignedIn: async () => { build(); await load(); autoRefresh(() => load(), 90000); },
});

function pickList(body, keys) {
  if (Array.isArray(body)) return body;
  for (const key of keys) if (Array.isArray(body?.[key])) return body[key];
  return [];
}

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="refresh" class="btn accent">Refresh</button>
        <span class="pill" id="count"></span>
      </div>
    </div>
    <div class="cards" id="photos"></div>
    <div class="card pad" id="preview-card" hidden>
      <div class="row-between"><strong id="preview-title"></strong><button class="btn ghost small" id="close-preview">Close</button></div>
      <img id="preview" class="photo-preview" alt="" />
    </div>
    <div class="cards two" id="albums"></div>
    <p class="muted small" id="status"></p>`;
  $('refresh').addEventListener('click', load);
  $('close-preview').addEventListener('click', () => { $('preview-card').hidden = true; $('preview').removeAttribute('src'); });
}

async function api(path) {
  const result = await window.roturSuite.svc({ url: ORIGIN + path });
  if (!result.ok) throw new Error(result.body?.error || `Photos answered ${result.status}`);
  return result.body;
}

async function load() {
  const status = $('status');
  status.textContent = 'Loading…';
  $('photos').innerHTML = '';
  $('albums').innerHTML = '';
  try {
    await window.roturSuite.svcSession('photos.rotur.dev', 'rotur-photos').catch(() => {});
    const [imagesBody, albumsBody] = await Promise.all([api('/api/images/all'), api('/api/albums').catch(() => null)]);
    const images = pickList(imagesBody, ['images', 'photos', 'items']);
    const albums = pickList(albumsBody, ['albums']);
    $('count').textContent = `${images.length} photos · ${albums.length} albums`;
    for (const image of images) {
      const card = el('div', { class: 'card item' }, [
        el('h3', { text: image.name || image.filename || image.title || `Photo ${image.id}` }),
        el('div', { class: 'meta', text: `${image.width && image.height ? `${image.width}×${image.height} · ` : ''}${image.size ? bytes(image.size) : ''}` }),
        el('div', { class: 'row gap' }, [
          el('button', { class: 'btn ghost small', text: 'View', onclick: () => showPreview(image) }),
        ]),
      ]);
      $('photos').append(card);
    }
    if (!images.length) $('photos').append(el('p', { class: 'muted', text: 'No photos yet.' }));
    for (const album of albums) {
      $('albums').append(el('div', { class: 'card item' }, [
        el('h3', { text: album.name || album.title || `Album ${album.id}` }),
        el('div', { class: 'meta', text: `${album.count ?? album.images?.length ?? 0} photos` }),
      ]));
    }
    status.textContent = '';
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}

async function showPreview(image) {
  const card = $('preview-card');
  const img = $('preview');
  $('preview-title').textContent = image.name || image.filename || image.title || String(image.id);
  card.hidden = false;
  img.removeAttribute('src');
  try {
    const id = encodeURIComponent(image.id);
    let src = '';
    for (const path of [`/api/image/${id}/preview`, `/api/image/${id}`, `/api/bin/preview/${id}`, `/api/bin/image/${id}`]) {
      src = await window.roturSuite.svcBinary({ url: ORIGIN + path, type: 'image/jpeg' }).catch(() => '');
      if (src) break;
    }
    if (src) img.src = src;
    else toast('Could not load this photo.', 'error');
  } catch (error) {
    toast(String(error?.message || error), 'error');
  }
}
