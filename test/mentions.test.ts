import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatComment } from '../src/cli/comments.js';
import { agentPrompt, PRESETS } from '../src/core/agent.js';
import { addComment, replyComment } from '../src/core/comments.js';
import { commentMentionIds, mentionIds, resolveMentions } from '../src/core/mentions.js';
import { Registry } from '../src/core/registry.js';
import { buildApp } from '../src/server/app.js';
import { makePrototype, testConfig, tmpDir } from './helpers.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));

async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (ok(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('mentionIds', () => {
  it('mengambil @id unik sesuai urutan; email, path, dan kode tidak terhitung', () => {
    expect(mentionIds('Buat seperti login di @kasir dan header @sembako-ds, lalu @kasir lagi.')).toEqual(['kasir', 'sembako-ds']);
    expect(mentionIds('(@kasir) awal:@pos')).toEqual(['kasir', 'pos']);
    expect(mentionIds('kirim ke a@kasir.com atau /x/@kasir atau @@kasir')).toEqual([]);
    expect(mentionIds('pakai `@kode` saja\n```\n@blok\n```\n@nyata')).toEqual(['nyata']);
    expect(mentionIds('@a terlalu pendek, @Kasir huruf besar bukan id')).toEqual([]);
    expect(mentionIds('')).toEqual([]);
    expect(mentionIds(undefined)).toEqual([]);
  });

  it('commentMentionIds menggabungkan teks komentar dan balasan', () => {
    expect(commentMentionIds({ text: 'lihat @kasir', replies: [{ text: 'dan @pos' }, { text: '@kasir' }] })).toEqual(['kasir', 'pos']);
  });
});

describe('resolveMentions', () => {
  it('hanya id terdaftar, tanpa prototype itu sendiri; jenis dari manifest', async () => {
    const reg = new Registry(tmpDir('prototyper-home-'));
    const kasir = makePrototype({ id: 'kasir', name: 'Kasir', type: 'static' }, { 'index.html': 'x' });
    const ds = makePrototype({ id: 'toko-ds', name: 'Toko DS', type: 'static', designSystem: { source: true } }, { 'index.html': 'x' });
    await reg.add(kasir);
    await reg.add(ds);
    const r = await resolveMentions(reg, ['kasir', 'tidak-ada', 'toko-ds', 'diri'], 'diri');
    expect(r).toEqual([
      { id: 'kasir', name: 'Kasir', path: kasir, kind: 'prototype' },
      { id: 'toko-ds', name: 'Toko DS', path: ds, kind: 'design-system' },
    ]);
    expect(await resolveMentions(reg, ['kasir'], 'kasir')).toEqual([]);
  });
});

describe('agent: mention sebagai referensi', () => {
  const m = [{ id: 'kasir', name: 'Kasir', path: '/proto/kasir', kind: 'prototype' as const }];
  const p = { id: 'pos', path: '/x', addedAt: '', manifest: null, error: null };

  it('prompt mencantumkan project yang di-mention + larangan mengubahnya', () => {
    const s = agentPrompt(p, { mentions: m });
    expect(s).toContain('JANGAN mengubahnya');
    expect(s).toContain('- @kasir — "Kasir" (prototype): `/proto/kasir`');
    expect(agentPrompt(p, { mentions: m, locale: 'en' })).toContain('do NOT change them');
    expect(agentPrompt(p)).not.toContain('@kasir');
  });

  it('Claude mendapat --add-dir per folder referensi', () => {
    const args = PRESETS.claude.args('x', { apikey: false, env: {}, supports: () => true, dirs: ['/a', '/b'] });
    expect(args.join(' ')).toContain('--add-dir /a --add-dir /b');
    expect(PRESETS.claude.args('x', { apikey: false, env: {}, supports: () => true })).not.toContain('--add-dir');
  });

  it('CLI: format teks menampilkan referensi', () => {
    const c = { id: 'c1', text: 'lihat @kasir', page: '/', status: 'open', author: 'u', role: 'user', createdAt: new Date().toISOString(), replies: [] };
    expect(formatComment({ ...(c as unknown as Parameters<typeof formatComment>[0]), mentions: m })).toContain('↗ referensi (hanya baca): @kasir /proto/kasir');
  });
});

describe('API: mention di komentar', () => {
  let app: FastifyInstance;
  const config = testConfig();
  const kasir = makePrototype({ id: 'kasir', name: 'Kasir', type: 'static' }, { 'index.html': '<p>kasir</p>' });
  const spec = makePrototype({ id: 'toko-api', name: 'Toko API', type: 'static', apiSpec: { source: true } }, { 'index.html': 'x' });
  const pos = makePrototype({ id: 'pos', name: 'POS', type: 'static' }, { 'index.html': '<p>pos</p>' });

  beforeAll(async () => {
    ({ app } = await buildApp({ config, agentCommands: { claude: { bin: process.execPath, prefixArgs: [FAKE] } } }));
    for (const dir of [kasir, spec, pos]) {
      expect((await app.inject({ method: 'POST', url: '/api/prototypes', payload: { path: dir } })).statusCode).toBe(201);
    }
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET comments & context menyertakan `mentions` (hanya project terdaftar, bukan diri sendiri)', async () => {
    await addComment(pos, { text: 'Samakan tombol dengan @kasir. Endpoint dari @toko-api, bukan @pos atau @hantu.' });
    await addComment(pos, { text: 'Tanpa mention' });
    await replyComment(pos, 'c2', { text: 'eh, lihat juga @kasir' });
    const list = (await app.inject({ method: 'GET', url: '/api/prototypes/pos/comments' })).json();
    const [c1, c2] = list.comments;
    expect(c1.mentions).toEqual([
      { id: 'kasir', name: 'Kasir', path: kasir, kind: 'prototype' },
      { id: 'toko-api', name: 'Toko API', path: spec, kind: 'api-spec' },
    ]);
    expect(c2.mentions.map((x: { id: string }) => x.id)).toEqual(['kasir']);
    const ctx = (await app.inject({ method: 'GET', url: '/api/prototypes/pos/comments/c1/context' })).json();
    expect(ctx.mentions.map((x: { id: string }) => x.id)).toEqual(['kasir', 'toko-api']);
    const none = (await app.inject({ method: 'GET', url: '/api/prototypes/kasir/comments' })).json();
    expect(none.comments).toEqual([]);
  });

  it('run agent: folder project yang di-mention (komentar yang dikerjakan + pesan) jadi --add-dir dan masuk prompt', async () => {
    const start = await app.inject({ method: 'POST', url: '/api/prototypes/pos/agent/run', payload: { commentIds: ['c2'], message: 'cek juga @toko-api' } });
    expect(start.statusCode).toBe(202);
    await waitFor(async () => (await app.inject({ method: 'GET', url: '/api/prototypes/pos/agent' })).json(), (s) => !s.running);
    const runs = readFileSync(path.join(config.home, 'fake-claude-runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { args: string[]; prompt: string });
    const { args, prompt } = runs.at(-1)!;
    const dirs = args.flatMap((a, i) => (a === '--add-dir' ? [args[i + 1]] : []));
    // c2 menyebut @kasir; pesan menyebut @toko-api; c1 (tidak difokuskan) tidak ikut
    expect(dirs).toEqual([kasir, spec]);
    expect(prompt).toContain(`- @kasir — "Kasir" (prototype): \`${kasir}\``);
    expect(prompt).toContain('- @toko-api — "Toko API" (api-spec)');
  }, 60_000);
});

describe('web/markdown.js: chip mention', () => {
  type Md = { renderInline: (s: string) => string; setMentionResolver: (fn: ((id: string) => { name: string; kind?: string } | null) | null) => void };
  let md: Md;
  beforeAll(async () => {
    md = (await import(pathToFileURL(path.resolve('web', 'markdown.js')).href)) as Md;
  });
  afterAll(() => md.setMentionResolver(null));

  it('@id yang dikenal jadi tautan; yang tidak dikenal, email, dan kode tetap teks', () => {
    md.setMentionResolver((id) => (id === 'kasir' ? { name: 'Kasir <POS>', kind: 'prototype' } : null));
    expect(md.renderInline('lihat @kasir.')).toBe('lihat <a class="mention" href="#kasir" title="Kasir &lt;POS&gt;" data-kind="prototype">@kasir</a>.');
    expect(md.renderInline('@hantu dan a@kasir.com')).toBe('@hantu dan a@kasir.com');
    expect(md.renderInline('`@kasir`')).toBe('<code>@kasir</code>');
    expect(md.renderInline('**@kasir**')).toBe('<strong><a class="mention" href="#kasir" title="Kasir &lt;POS&gt;" data-kind="prototype">@kasir</a></strong>');
    md.setMentionResolver(null);
    expect(md.renderInline('lihat @kasir')).toBe('lihat @kasir');
  });
});
