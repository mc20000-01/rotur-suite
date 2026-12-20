const { $, el, toast } = window.Suite;
let vault = { accounts: [] };
let timer = null;

window.NativeShell.boot({
  title: 'Rotur Authenticator',
  subtitle: 'Two-factor codes kept on this computer',
  lead: 'Store your 2FA secrets in a local encrypted-profile vault and get six-digit codes.',
  accent: '#8ba4ff',
  onSignedIn: async () => { build(); await loadVault(); },
  onSignedOut: () => { if (timer) clearInterval(timer); timer = null; },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <h2>Add account</h2>
      <div class="toolbar">
        <input id="name" class="input" placeholder="Name (for example GitHub)" />
        <input id="secret" class="input" placeholder="Base32 secret" />
        <button id="add" class="btn accent">Add</button>
      </div>
      <p class="muted small">Secrets stay on this computer in your Rotur Authenticator profile folder.</p>
    </div>
    <div class="cards" id="accounts"></div>`;
  $('add').addEventListener('click', addAccount);
  timer = setInterval(renderCodes, 1000);
}

async function loadVault() {
  vault = await window.roturSuite.invoke('vault:load');
  if (!vault || !Array.isArray(vault.accounts)) vault = { accounts: [] };
  renderCodes();
}

async function save() {
  await window.roturSuite.invoke('vault:save', vault);
}

async function addAccount() {
  const name = $('name').value.trim();
  const secret = $('secret').value.trim().replace(/\s+/g, '').toUpperCase();
  if (!name || !secret) return toast('Enter a name and a secret.', 'error');
  try {
    await totp(secret);
    vault.accounts.push({ id: `${Date.now()}`, name, secret });
    await save();
    $('name').value = '';
    $('secret').value = '';
    renderCodes();
    toast('Account added.', 'ok');
  } catch (error) {
    toast(String(error?.message || error), 'error');
  }
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of input.replace(/=+$/, '')) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('That secret is not valid base32.');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return new Uint8Array(bytes);
}

async function totp(secret, step = Math.floor(Date.now() / 30000)) {
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  view.setUint32(0, Math.floor(step / 0x100000000));
  view.setUint32(4, step >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const offset = mac[mac.length - 1] & 0x0f;
  const code = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 1000000).padStart(6, '0');
}

async function renderCodes() {
  const host = $('accounts');
  if (!host) return;
  host.innerHTML = '';
  const step = Math.floor(Date.now() / 30000);
  const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);
  if (!vault.accounts.length) {
    host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No accounts yet. Add a base32 secret to get codes.' })]));
    return;
  }
  for (const account of vault.accounts) {
    let code = '------';
    try { code = await totp(account.secret, step); } catch { code = 'ERROR'; }
    const card = el('div', { class: 'card item' }, [
      el('div', { class: 'row-between' }, [
        el('h3', { text: account.name }),
        el('button', { class: 'btn ghost small', text: 'Remove', onclick: () => removeAccount(account.id) }),
      ]),
      el('div', { class: 'code-big', text: `${code.slice(0, 3)} ${code.slice(3)}` }),
      el('div', { class: 'meta', text: `${remaining}s left` }),
      el('div', { class: 'row gap' }, [
        el('button', { class: 'btn ghost small', text: 'Copy', onclick: async () => {
          try { await navigator.clipboard.writeText(code); toast('Code copied.', 'ok'); } catch { toast(code, 'ok'); }
        } }),
      ]),
    ]);
    host.append(card);
  }
}

async function removeAccount(id) {
  vault.accounts = vault.accounts.filter((a) => a.id !== id);
  await save();
  renderCodes();
}
