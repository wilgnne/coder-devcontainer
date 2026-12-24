import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createGateway } from './orca-web-gateway.mjs';
import { requestOffer } from './orca-web-pair.mjs';

async function fixture(t, { privatePairing = true, mobileOffer, unavailable, runtimeOffer } = {}) {
  const offer = { v: 2, endpoint: 'ws://127.0.0.1:6771', deviceToken: 'test-only', hostDescriptor: { name: 'máquina' } };
  let issued = 0;
  const backend = http.createServer((req, res) => { res.setHeader('X-Backend', 'orca'); req.pipe(res); });
  backend.on('upgrade', (req, socket, head) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    if (head.length) socket.write(head);
    socket.on('data', data => socket.write(data));
    socket.on('end', () => socket.destroy());
  });
  backend.listen(0, '127.0.0.1'); await once(backend, 'listening');
  const gateway = createGateway({
    backendPort: backend.address().port,
    runtimeOffer: runtimeOffer ?? (() => {
      if (unavailable) throw new Error('Private details');
      return { ...offer, deviceToken: issued++ ? 'fresh-' + issued : 'test-only' };
    }),
    privatePairing,
    mobileOffer: mobileOffer ?? (() => { throw new Error("Unexpected mobile request"); }),
    projectRoot: '/workspaces/orca-web',
    serverName: 'Coder - workspace-teste',
  });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  t.after(() => { gateway.closeAllConnections(); gateway.close(); backend.closeAllConnections(); backend.close(); });
  return { backend, base: `http://127.0.0.1:${gateway.address().port}` };
}

test('public gateway never serves the pairing API or private page, including encoded paths', async t => {
  const { base } = await fixture(t, { privatePairing: false });
  for (const path of ['/__orca/pairing', '/__orca/desktop', '/__orca/qrcode.js', '/%5f%5forca/pairing', '/__orca%2fpairing']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '');
  }
  const response = await fetch(base);
  assert.equal(response.headers.get('x-backend'), 'orca');
  assert.doesNotMatch(await response.text(), /test-only|pairing|deviceToken/);
});

test('private pairing gateway does not proxy backend HTTP routes', async t => {
  const { base } = await fixture(t);
  assert.equal((await fetch(base + '/api/example')).status, 404);
});

test('pairing rejects foreign origins, invalid origins, cross-site fetches and writes', async t => {
  const { base } = await fixture(t);
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await fetch(base + '/__orca/pairing', { headers })).status, 403);
  }
  assert.equal((await fetch(base + '/__orca/pairing', { method: 'POST' })).status, 405);
  const response = await fetch(base + '/__orca/pairing');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('unavailable offer returns a sanitized error', async t => {
  const { base } = await fixture(t, { unavailable: true });
  const response = await fetch(base + '/__orca/pairing');
  assert.equal(response.status, 503);
  assert.equal(await response.text(), 'Orca pairing is not available.');
});

test('HTTP methods, paths and bodies reach the Orca backend', async t => {
  const { base } = await fixture(t, { privatePairing: false });
  const response = await fetch(base + '/api/example?x=1', { method: 'POST', body: 'payload' });
  assert.equal(response.headers.get('x-backend'), 'orca');
  assert.equal(await response.text(), 'payload');
});

test('WebSocket upgrades and bidirectional traffic pass through the gateway', { timeout: 5000 }, async t => {
  const { base } = await fixture(t, { privatePairing: false });
  await new Promise((resolve, reject) => {
    const req = http.request(base + '/socket', { headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
    req.on('error', reject);
    req.on('upgrade', (response, socket) => {
      assert.equal(response.statusCode, 101);
      socket.on('error', reject);
      socket.once('data', data => { assert.equal(data.toString(), 'test-frame'); socket.destroy(); resolve(); });
      socket.write('test-frame');
    });
    req.end();
  });
});

async function desktop(t, { clipboardFails = false, unavailable = false, origin = 'https://orca-pair--workspace.coder.example' } = {}) {
  const { base } = await fixture(t, {
    unavailable,
    mobileOffer: async () => {
      if (unavailable) throw new Error('Unavailable');
      return { scope: 'mobile', deviceToken: 'mobile-only', endpoint: 'ws://127.0.0.1:6771' };
    },
  });
  const response = await fetch(base + '/__orca/desktop');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
  const html = await response.text();
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: true, disabled: false,
      addEventListener(event, listener) { this[event] = listener; },
      removeAttribute(name) { delete this[name]; }, replaceChildren() { this.innerHTML = ''; }, focus() { this.focused = true; }, select() { this.selected = true; } });
    return elements.get(id);
  };
  element('public-url').value = 'https://92f01roc-orca--orca-web--developer.coder.example.test';
  let copied;
  const context = vm.createContext({ crypto: webcrypto, TextEncoder, btoa, URLSearchParams, URL,
    location: { origin, replace(url) { this.target = url; } },
    document: { getElementById: element },
    navigator: { clipboard: { async writeText(text) { if (clipboardFails) throw new Error(); copied = text; } } },
    fetch: (path, options) => fetch(base + path, options) });
  const asset = await fetch(base + '/__orca/qrcode.js');
  assert.equal(asset.status, 200);
  vm.runInContext(await asset.text(), context);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/initialize\(\);\s*$/, '');
  vm.runInContext(script, context);
  await vm.runInContext(origin.includes('orca-open--') ? 'initialize()' : 'load()', context);
  return { base, element, target: context.location.target, copied: () => copied };
}

test('desktop produces a native URL and local QR, copies the same offer and can refresh', async t => {
  const { element, copied } = await desktop(t);
  const url = new URL(element('url').value);
  assert.equal(url.protocol, 'orca:'); assert.equal(url.hostname, 'pair');
  const offer = JSON.parse(Buffer.from(url.searchParams.get('code'), 'base64url'));
  assert.equal(offer.endpoint, 'wss://92f01roc-orca--orca-web--developer.coder.example.test');
  assert.equal(offer.deviceToken, 'test-only');
  assert.equal(offer.hostDescriptor.name, 'máquina');
  assert.match(element('qr').innerHTML, /<svg/);
  assert.equal(element('qr').hidden, false);
  assert.ok(element('web').href.startsWith('https://92f01roc-orca--orca-web--developer.coder.example.test/web-index.html#pairing='));
  await element('copy').click();
  assert.equal(copied(), element('url').value);
  const previous = element('url').value;
  await element('reload').click();
  assert.notEqual(element('url').value, previous);
});

test('desktop selects URL for manual copying when clipboard is unavailable', async t => {
  const { element } = await desktop(t, { clipboardFails: true });
  await element('copy').click();
  assert.equal(element('url').selected, true);
  assert.match(element('status').textContent, /Ctrl\+C/);
});

test('desktop clears credentials and QR when pairing is unavailable', async t => {
  const { base, element } = await desktop(t, { unavailable: true });
  assert.equal(element('url').value, '');
  assert.equal(element('copy').disabled, true);
  assert.equal(element('qr').hidden, true);
  assert.match(element('status').textContent, /Não foi possível/);
  for (const path of ['/__orca/desktop', '/__orca/qrcode.js']) {
    assert.equal((await fetch(base + path, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(base + path, { method: 'POST' })).status, 405);
  }
});

test('private gateway refuses WebSocket upgrades', async t => {
  const { base } = await fixture(t);
  await new Promise((resolve, reject) => {
    const request = http.request(base + '/socket', { headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
    request.on('upgrade', (_, socket) => { socket.destroy(); reject(new Error('Private WebSocket exposed')); });
    request.on('response', response => { response.resume(); assert.equal(response.statusCode, 404); resolve(); });
    request.on('error', reject);
    request.end();
  });
});

for (const path of ['/', '/__orca/desktop/']) {
  test(`private page accepts Coder entry path ${path}`, async t => {
    const { base } = await fixture(t);
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Parear Orca Desktop/);
    assert.match(html, /use <strong>Coder - workspace-teste<\/strong> no campo Nome/);
  });
}

test('desktop uses the supplied public address independently of the pairing domain', async t => {
  const { element } = await desktop(t, { origin: 'https://330ol4ul-orca-pair--orca-web--developer.coder.example.test' });
  const url = new URL(element('url').value);
  const offer = JSON.parse(Buffer.from(url.searchParams.get('code'), 'base64url'));
  assert.equal(offer.endpoint, 'wss://92f01roc-orca--orca-web--developer.coder.example.test');
});

 test('existing Coder app base path serves pairing API and QR script', async t => {
  const { base } = await fixture(t);
  const response = await fetch(base + '/__orca/desktop/__orca/pairing');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).deviceToken, 'test-only');
  const asset = await fetch(base + '/__orca/desktop/__orca/qrcode.js');
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.equal((await fetch(base + '/__orca/desktop/api/example')).status, 404);
  assert.equal((await fetch(base + '/__orca/desktop/__orca/pairing', {headers: {origin: 'https://evil.example'}})).status, 403);
});

test('submitting another public URL updates the offer and rejects invalid addresses', async t => {
  const { element } = await desktop(t);
  element('public-url').value = 'https://another-orca.example';
  element('public-url').input();
  assert.equal(element('url').value, '');
  await element('public-form').submit({ preventDefault() {} });
  const offer = JSON.parse(Buffer.from(new URL(element('url').value).searchParams.get('code'), 'base64url'));
  assert.equal(offer.deviceToken, 'fresh-2');
  assert.equal(offer.endpoint, 'wss://another-orca.example');
  assert.ok(element('web').href.startsWith('https://another-orca.example/'));
  for (const value of ['http://orca.example', 'https://orca.example/path', 'https://user:pass@orca.example', 'invalid']) {
    element('public-url').value = value;
    await element('public-form').submit({ preventDefault() {} });
    assert.equal(element('url').value, '');
    assert.equal(element('copy').disabled, true);
    assert.match(element('status').textContent, /HTTPS válida/);
  }
});

test('Coder hash derives the correct public app URL and initializes the editable field', async t => {
  const { base } = await fixture(t);
  const html = await (await fetch(base)).text();
  assert.ok(!html.includes('__ORCA_AGENT_NAME_JSON__'));
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const functions = script.slice(0, script.indexOf('const direct ='));
  const context = vm.createContext({ crypto: webcrypto, TextEncoder, URL });
  vm.runInContext(functions, context);
  assert.equal(await vm.runInContext("coderAppURL('https://orca-pair--example--developer.coder.example.test', agentName, 'orca')", context),
    'https://orca--example--developer.coder.example.test');
  assert.equal(await vm.runInContext("coderAppURL('https://330ol4ul-orca-pair--orca-web--developer.coder.example.test', agentName, 'orca')", context),
    'https://92f01roc-orca--orca-web--developer.coder.example.test');
});

test('Abrir Orca redirects to native pairing without displaying the offer', async t => {
  for (const prefix of ['', '12345678-']) {
    const origin = 'https://' + prefix + 'orca-open--orca-web--developer.coder.example.test';
    const { target, element } = await desktop(t, { origin });
    const url = new URL(target);
    assert.equal(url.protocol, 'orca:');
    assert.equal(url.hostname, 'pair');
    const offer = JSON.parse(Buffer.from(url.searchParams.get('code'), 'base64url'));
    assert.equal(offer.endpoint, 'wss://' + (prefix ? '92f01roc-' : '') + 'orca--orca-web--developer.coder.example.test');
    assert.equal(offer.scope, 'mobile');
    assert.equal(offer.deviceToken, 'mobile-only');
    assert.equal(element('manual').hidden, true);
    assert.equal(element('url').value, '');
    assert.equal(element('qr').hidden, true);
  }
});

test('Abrir Orca stays on the private page when pairing is unavailable', async t => {
  const { target, element } = await desktop(t, { origin: 'https://orca-open--workspace.coder.example', unavailable: true });
  assert.equal(target, undefined);
  assert.match(element('opening-status').textContent, /Não foi possível/);
});

test('mobile pairing rejects foreign requests and wrong scopes', async t => {
  let calls = 0;
  const { base } = await fixture(t, { mobileOffer: async () => {
    calls++;
    return { scope: 'desktop', deviceToken: 'test-only' };
  } });
  const headers = { 'X-Orca-Client': 'mobile' };
  const url = base + '/__orca/pairing';
  assert.equal((await fetch(url, { headers: { ...headers, Origin: 'https://foreign.example' } })).status, 403);
  assert.equal(calls, 0);
  assert.equal((await fetch(url, { headers })).status, 503);
  assert.equal(calls, 1);
});

test('probes never rotate and concurrent requests each issue an offer', async t => {
  let calls = 0;
  const { base } = await fixture(t, { runtimeOffer: async () => ({ deviceToken: String(++calls) }) });
  const api = base + '/__orca/pairing';
  await fetch(base);
  await fetch(api, { method: 'HEAD' });
  assert.equal(calls, 0);
  const offers = await Promise.all([fetch(api), fetch(api)].map(async r => (await r).json()));
  assert.equal(new Set(offers.map(o => o.deviceToken)).size, 2);
});

test('native requests rotate locally and reject malformed CLI responses', async () => {
  for (const scope of ['runtime', 'mobile']) {
    let args;
    await assert.rejects(requestOffer(scope, async (_, flags) => {
      args = flags;
      return { stdout: 'bad response' };
    }), SyntaxError);
    assert.ok(args.includes('--rotate'));
    assert.equal(args.includes('--mobile'), scope === 'mobile');
    assert.equal(args[args.indexOf('--environment') + 1], 'local');
  }
});

test('public gateway reconnects after a backend update or failed restart', async t => {
  const { backend, base } = await fixture(t, { privatePairing: false });
  const port = backend.address().port;
  assert.equal((await fetch(base)).status, 200);
  backend.closeAllConnections();
  await new Promise(resolve => backend.close(resolve));
  assert.equal((await fetch(base)).status, 502);
  assert.equal((await fetch(base + '/__orca/pairing')).status, 404);
  backend.listen(port, '127.0.0.1');
  await once(backend, 'listening');
  assert.equal((await fetch(base)).headers.get('x-backend'), 'orca');
});
