import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createAtlasGateway } from '../../scripts/atlas-gateway.mjs';

const markup = '<!doctype html><html><head></head><body><main>Atlas Kendal</main></body></html>';
const menuScript = '/__sandbox/atlas-menu.js';
const binary = Buffer.from([0, 255, 128, 2, 7, 3, 4]);
const running = [];
let origin;
let completeStream;

async function listen(server) {
  running.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

function fixture(app) {
  return createServer(async (req, res) => {
    res.setHeader('X-Fixture', app);
    const path = req.url.split('?')[0];
    if (path === '/atlas/ikhtisar' && req.headers.rsc === '1') {
      res.writeHead(200, { 'Content-Type': 'text/x-component' });
      res.end('1:' + req.url);
    } else if (path === '/atlas/ikhtisar') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(markup) });
      res.end(markup);
    } else if (path === '/atlas/pindah') {
      res.writeHead(307, { Location: '/atlas/peta?mode=drone' }).end();
    } else if (path === '/dunia/medan.pmtiles') {
      if (req.headers.range !== 'bytes=1-4') return res.writeHead(416).end();
      res.writeHead(206, { 'Content-Type': 'application/octet-stream', 'Content-Range': 'bytes 1-4/7',
        'Content-Length': 4, 'Accept-Ranges': 'bytes' }).end(binary.subarray(1, 5));
    } else if (path === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: mulai\n\n');
      completeStream = () => res.end('data: selesai\n\n');
    } else {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ app, method: req.method, url: req.url, body: Buffer.concat(chunks).toString() }));
    }
  });
}

before(async () => {
  const atlas = await listen(fixture('atlas'));
  const sandbox = await listen(fixture('sandbox'));
  origin = await listen(createAtlasGateway({ atlas, sandbox }));
});

after(async () => {
  completeStream?.();
  for (const server of running.reverse()) {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

test('routes both Next builds and both apps’ data requests with search parameters intact', async () => {
  const routes = [
    ['/', 'atlas'], ['/atlas/peta?mode=drone&wilayah=33.24', 'atlas'],
    ['/api/dunia/model.glb', 'atlas'], ['/_next/static/chunks/runtime.js', 'atlas'],
    ['/atlas/simulasi?periode=2025', 'sandbox'], ['/atlas/simulasi.rsc?_rsc=123', 'sandbox'],
    ['/atlas/kalkulator-makro?periode=2025', 'sandbox'],
    ['/atlas/simulasi-lama', 'atlas'],
    ['/kondisi', 'sandbox'], ['/pelabuhan', 'sandbox'], ['/katalog', 'sandbox'], ['/riwayat', 'sandbox'],
    ['/?run=test-run', 'sandbox'], ['/wilayah-data/snapshot', 'sandbox'], ['/api/health', 'sandbox'],
    ['/_sandbox/_next/static/chunks/runtime.js?v=1', 'sandbox', '/_next/static/chunks/runtime.js?v=1'],
  ];
  for (const [path, app, forwarded = path] of routes) {
    const response = await fetch(origin + path, { redirect: 'manual' });
    assert.equal(response.headers.get('x-fixture'), app, path);
    assert.equal((await response.json()).url, forwarded, path);
  }
});

test('adds the launcher to Atlas documents and leaves Flight payloads intact', async () => {
  const html = await fetch(origin + '/atlas/ikhtisar', { headers: { Accept: 'text/html' } });
  const document = await html.text();
  assert.ok(document.includes('<main>Atlas Kendal</main>'));
  assert.ok(document.includes(menuScript));
  const script = await fetch(origin + menuScript);
  assert.equal(script.status, 200);
  const navigation = await script.text();
  assert.match(navigation, /\/atlas\/simulasi/);
  assert.match(navigation, /\/atlas\/simulasi\/portofolio/);
  assert.match(navigation, /Simulator Ekonomi Daerah/);
  const path = '/atlas/ikhtisar?_rsc=fixture&periode=2025';
  const flight = await fetch(origin + path, { headers: { RSC: '1', Accept: 'text/x-component' } });
  assert.equal(flight.headers.get('content-type'), 'text/x-component');
  assert.equal(await flight.text(), '1:' + path);
});

test('forwards partial PMTiles bytes and preserves Atlas redirect semantics', async () => {
  const res = await fetch(origin + '/dunia/medan.pmtiles', { headers: { Range: 'bytes=1-4' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 1-4/7');
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), binary.subarray(1, 5));
  const head = await fetch(origin + '/dunia/medan.pmtiles', { method: 'HEAD', headers: { Range: 'bytes=1-4' } });
  assert.equal(head.status, 206);
  assert.equal(head.headers.get('content-length'), '4');
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  const unsatisfied = await fetch(origin + '/dunia/medan.pmtiles', { headers: { Range: 'bytes=50-70' } });
  assert.equal(unsatisfied.status, 416);
  const redirect = await fetch(origin + '/atlas/pindah', { redirect: 'manual' });
  assert.equal(redirect.status, 307);
  assert.equal(new URL(redirect.headers.get('location'), origin).href, origin + '/atlas/peta?mode=drone');
});

test('preserves POST method, request body and encoded query in Sandbox API calls', async () => {
  const path = '/api/v3/kendal/macro/simulate?lokasi=A%2FB';
  const body = JSON.stringify({ name: 'Kebijakan Kendal', units: 0 });
  const res = await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.deepEqual(await res.json(), { app: 'sandbox', method: 'POST', url: path, body });
});

test('passes SSE data to the client while the upstream connection remains open', async () => {
  const response = await fetch(origin + '/api/events', { signal: AbortSignal.timeout(4000) });
  const reader = response.body.getReader();
  try {
    assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: mulai\n\n');
    completeStream();
    assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: selesai\n\n');
    assert.equal((await reader.read()).done, true);
  } finally {
    completeStream = undefined;
    await reader.cancel();
  }
});
