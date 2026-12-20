import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createApp } from '../server.js';

export async function startApp(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hadar-'));
  const dbUrl = options.dbUrl ?? `file:${join(dir, 'test.db')}`;
  const app = await createApp({ dbUrl, limits: { signup: 500, login: 500, api: 5000, ...(options.limits ?? {}) } });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    db: app.locals.db,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function makeClient(base) {
  const jar = new Map();
  const absorb = (response) => {
    const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const cookie of cookies) {
      const [pair] = cookie.split(';');
      const index = pair.indexOf('=');
      if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1));
    }
  };
  const header = () => [...jar].map(([key, value]) => `${key}=${value}`).join('; ');

  const request = async (path, { method = 'GET', form, json, csrf } = {}) => {
    const headers = { cookie: header() };
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      headers['x-csrf-token'] = csrf ?? jar.get('csrf') ?? '';
      body = JSON.stringify(json);
    } else if (form !== undefined) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      headers['x-csrf-token'] = csrf ?? jar.get('csrf') ?? '';
      body = new URLSearchParams(form).toString();
    }
    const response = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    absorb(response);
    return response;
  };

  return {
    request,
    get: (path) => request(path),
    post: (path, json) => request(path, { method: 'POST', json }),
    csrf: () => jar.get('csrf'),
    async signup(name, email, password = 'hadar-test-pass-1') {
      await request('/');
      return request('/signup', { method: 'POST', form: { name, email, password } });
    },
    async login(email, password = 'hadar-test-pass-1') {
      await request('/');
      return request('/login', { method: 'POST', form: { email, password } });
    },
  };
}

// PNG صغير مولد في الذاكرة (32×32) عشان اختبار رفع الصورة.
export function tinyPngDataUrl() {
  const size = 32;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const offset = row + 1 + x * 3;
      raw[offset] = 40 + x * 4;
      raw[offset + 1] = 90 + y * 3;
      raw[offset + 2] = 120;
    }
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crcTable = [];
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const crcBuffer = Buffer.alloc(4);
    crcBuffer.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, crcBuffer]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

export async function createBuilding(client, overrides = {}) {
  const response = await client.post('/api/buildings', {
    name: 'عمارة ١٢ - الجمهورية',
    address: 'شارع الجمهورية، أسيوط',
    city: 'أسيوط',
    ...overrides,
  });
  const body = await response.json();
  if (response.status !== 201) throw new Error(`building failed: ${JSON.stringify(body)}`);
  return body.code;
}

export async function addProvider(client, code, { name = 'شركة النور للمصاعد', service = 'elevator', contact = '' } = {}) {
  const response = await client.post(`/api/buildings/${code}/providers`, { name, service, contact });
  const body = await response.json();
  if (response.status !== 201) throw new Error(`provider failed: ${JSON.stringify(body)}`);
  return body.invite;
}

export async function addContract(client, code, providerId, overrides = {}) {
  const response = await client.post(`/api/buildings/${code}/contracts`, {
    providerId,
    visitsPerMonth: 2,
    monthlyFee: 1200,
    startsOn: new Date().toISOString().slice(0, 10),
    ...overrides,
  });
  const body = await response.json();
  if (response.status !== 201) throw new Error(`contract failed: ${JSON.stringify(body)}`);
  return body.contractId;
}

export async function buildingState(client, code, period) {
  const query = period ? `?period=${period}` : '';
  const response = await client.get(`/api/buildings/${code}${query}`);
  if (response.status !== 200) throw new Error(`state failed: ${response.status}`);
  return response.json();
}
