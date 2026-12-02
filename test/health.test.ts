import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.js';
import { healthLanMode } from '../src/server/routes/health.js';
import { VERSION } from '../src/version.js';
import { testConfig } from './helpers.js';

describe('HTTP API dasar', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    ({ app } = await buildApp({ config: testConfig() }));
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health mengembalikan status ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', version: VERSION, lan: false, lanMode: 'off' });
  });

  it('mode LAN prototype saja: health melaporkannya, URL LAN prototype tersedia, Web UI tetap lokal', async () => {
    const config = { ...testConfig(), lanMode: 'prototypes' as const, prototypeHost: '0.0.0.0' };
    const built = await buildApp({ config });
    try {
      const h = (await built.app.inject({ method: 'GET', url: '/api/health' })).json();
      expect(h).toMatchObject({ lan: true, lanMode: 'prototypes' });
      expect(healthLanMode(h)).toBe('prototypes');
      expect(config.host).toBe('127.0.0.1');
    } finally {
      await built.app.close();
    }
    // daemon lama tanpa lanMode
    expect(healthLanMode({ lan: true })).toBe('all');
    expect(healthLanMode({ lan: false })).toBe('off');
  });

  it('route tak dikenal mengembalikan format error seragam', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/tidak-ada' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) } });
  });

  it('perangkat lain tanpa pairing: POST ditolak, GET API butuh pairing, health & Web UI terbuka', async () => {
    const post = await app.inject({ method: 'POST', url: '/api/prototypes', remoteAddress: '192.168.1.20', payload: {} });
    expect(post.statusCode).toBe(403);
    expect(post.json().error.code).toBe('FORBIDDEN');
    const get = await app.inject({ method: 'GET', url: '/api/prototypes', remoteAddress: '192.168.1.20' });
    expect(get.statusCode).toBe(401);
    expect(get.json().error.code).toBe('UNAUTHORIZED');
    const h = await app.inject({ method: 'GET', url: '/api/health', remoteAddress: '192.168.1.20' });
    expect(h.json()).toMatchObject({ access: 'none', home: '', workspace: '' });
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json().access).toBe('local');
    expect((await app.inject({ method: 'GET', url: '/', remoteAddress: '192.168.1.20' })).statusCode).toBe(200);
  });

  it('menyajikan Web UI di /', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<title>Prototyper</title>');
    expect(res.body).toContain('id="side-list"'); // layout Workspace
    for (const asset of ['/app.js', '/style.css', '/carbon.css']) {
      expect((await app.inject({ method: 'GET', url: asset })).statusCode).toBe(200);
    }
  });

  it('gaya IBM Carbon: dimuat setelah style.css dan semua aturannya hanya aktif dengan data-style="carbon"', async () => {
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    const iStyle = html.indexOf('href="/style.css"');
    const iCarbon = html.indexOf('href="/carbon.css"');
    expect(iStyle).toBeGreaterThan(-1);
    expect(iCarbon).toBeGreaterThan(iStyle);
    expect(html).toContain('id="dlg-theme"');
    const css = (await app.inject({ method: 'GET', url: '/carbon.css' })).body
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/@media[^{]*\{/g, '');
    // Setiap selector (dipisah koma) harus diawali :root[data-style="carbon"] agar gaya default tidak tersentuh.
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim())).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(20);
    for (const s of selectors) expect(s, s).toMatch(/^:root\[data-style="carbon"\]/);
  });

  it('shutdown tanpa handler = 501', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/shutdown' });
    expect(res.statusCode).toBe(501);
  });
});
