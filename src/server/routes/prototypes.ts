import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { Config } from '../../core/config.js';
import { syncAgentFiles, type AgentFileResult } from '../../core/agentfiles.js';
import { detectManifest, type InitOptions } from '../../core/detect.js';
import {
  detachDesignSystem,
  detectLocalCandidates,
  listDesignSystems,
  listLocalDesignSystems,
  setLocalDesignSystem,
  syncDesignSystem,
  useDesignSystem,
  type UseResult,
} from '../../core/designsystem.js';
import {
  apiSpecDir,
  detachApiSpec,
  detectSpecCandidates,
  listApiSpecs,
  listLocalApiSpecs,
  mockConfig,
  prototypeSpec,
  setLocalApiSpec,
  syncApiSpec,
  updateSpecDocs,
  useApiSpec,
  type SpecUseResult,
} from '../../core/apispec.js';
import type { MockEntry } from '../../core/apimock.js';
import { clearGaps, listGaps, parseGapStatus, setGapStatus, type ApiGap, type GapFilter } from '../../core/apigaps.js';
import { listProposals, proposeApiChange } from '../../core/apiproposals.js';
import { requestSource } from './comments.js';
import { AppError, errorMessage } from '../../core/errors.js';
import { fileExists, isDirectory } from '../../core/fsutil.js';
import { loadManifest, MANIFEST_FILE, parseManifest, writeManifest } from '../../core/manifest.js';
import type { LogLine } from '../../core/logs.js';
import { lanAddresses, rankLanAddresses } from '../../core/net.js';
import type { Registry, ResolvedPrototype } from '../../core/registry.js';
import type { Runtime } from '../../core/runtime.js';
import type { AgentRunner } from '../../core/agent.js';
import { EXPORT_MIME, exportFileName, parseExportQuery, type Capturer, type ExportQuery } from '../../core/capture.js';
import { createPrototype, isTemplate, TEMPLATES } from '../../core/scaffold.js';
import { toView, type PrototypeView } from '../../core/views.js';
import { defineMessages } from '../../core/i18n.js';

const t = defineMessages({
  id: {
    pathBody: 'Body harus berisi { "path": "<folder prototype>" }',
    folderNotFound: 'Folder tidak ditemukan: {path}',
    idBody: 'Body harus berisi { "id": "<id-prototype>" }',
    badTemplate: 'template harus salah satu dari: {choices}',
    htmlString: 'html harus berupa string',
    tagsArray: 'tags harus berupa array string',
    manifestBody: 'Body harus berisi { "manifest": { … } }',
    stopBeforeRename: 'Hentikan "{id}" dulu sebelum mengganti id-nya',
    manifestInvalidSync: 'Manifest "{id}" tidak valid; perbaiki dulu sebelum sinkron',
    localList: '"local" harus berupa daftar path, mis. ["src/styles/tokens.css"]',
    dsBody: 'Body harus berisi { "id": "<id-desain-sistem>" } atau { "local": ["<path>"] }',
    specBody: 'Body harus berisi { "id": "<id-api-spec>" } atau { "local": "<file spec>" }',
    specLocal: '"local" harus berupa path file spec, mis. "docs/openapi.yaml"',
    gapStatusFilter: 'status harus open, proposed, resolved, ignored, active, atau all',
    gapsNoSpec: '"{id}" tidak punya spec untuk dicatat celahnya',
    exposedBody: 'Body harus berisi { "exposed": true | false }',
    notRunning: 'Prototype "{id}" belum berjalan. Jalankan dulu (Start / prototyper start {id}).',
    notDetected: 'Jenis prototype tidak terdeteksi otomatis (tidak ada index.html atau package.json dengan script dev/start).',
    adjustExample: 'Contoh di bawah perlu disesuaikan sebelum disimpan.',
    manifestInvalid: 'manifest tidak valid',
  },
  en: {
    pathBody: 'Body must contain { "path": "<prototype folder>" }',
    folderNotFound: 'Folder not found: {path}',
    idBody: 'Body must contain { "id": "<prototype-id>" }',
    badTemplate: 'template must be one of: {choices}',
    htmlString: 'html must be a string',
    tagsArray: 'tags must be an array of strings',
    manifestBody: 'Body must contain { "manifest": { … } }',
    stopBeforeRename: 'Stop "{id}" before changing its id',
    manifestInvalidSync: 'Manifest "{id}" is invalid; fix it before syncing',
    localList: '"local" must be a list of paths, e.g. ["src/styles/tokens.css"]',
    dsBody: 'Body must contain { "id": "<design-system-id>" } or { "local": ["<path>"] }',
    specBody: 'Body must contain { "id": "<api-spec-id>" } or { "local": "<spec file>" }',
    specLocal: '"local" must be a spec file path, e.g. "docs/openapi.yaml"',
    gapStatusFilter: 'status must be open, proposed, resolved, ignored, active, or all',
    gapsNoSpec: '"{id}" has no spec to record gaps for',
    exposedBody: 'Body must contain { "exposed": true | false }',
    notRunning: 'Prototype "{id}" is not running. Start it first (Start / prototyper start {id}).',
    notDetected: 'The prototype type was not detected automatically (no index.html or package.json with a dev/start script).',
    adjustExample: 'Adjust the example below before saving.',
    manifestInvalid: 'invalid manifest',
  },
});

export interface RouteContext {
  config: Config;
  registry: Registry;
  runtime: Runtime;
  agent: AgentRunner;
  capture: Capturer;
}

type IdParams = { Params: { id: string } };
type TailQuery = { Querystring: { tail?: string } };

function parseGapFilter(v: string | undefined): GapFilter['status'] {
  if (v === undefined || v === '') return 'active';
  if (v === 'all' || v === 'active' || v === 'open' || v === 'proposed' || v === 'resolved' || v === 'ignored') return v;
  throw new AppError('BAD_REQUEST', t('gapStatusFilter'));
}

function parseTail(v: string | undefined, def = 200): number {
  const n = v === undefined ? def : Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(0, Math.min(1000, Math.floor(n)));
}

/** Hasil install yang dijalankan otomatis setelah membuat prototype. */
export interface InstallResult {
  exitCode: number | null;
  ok: boolean;
}

/** Hasil POST /api/prototypes/new. */
export type NewPrototypeResponse = PrototypeView & {
  template: string;
  files: string[];
  install: InstallResult | null;
  agentFiles: AgentFileResult[];
  designSystem: UseResult | null;
  apiSpec: SpecUseResult | null;
};

/** Respons pendaftaran: view + hasil pemasangan petunjuk agent. */
export type RegisterResponse = PrototypeView & { agentFiles: AgentFileResult[] };
export type InstructionsSyncResult = { id: string; agentFiles: AgentFileResult[]; prototype: PrototypeView };

/** Batas body untuk impor HTML artifact (bisa berisi gambar base64). */
const NEW_BODY_LIMIT = 25 * 1024 * 1024;

/** Hasil POST /api/manifest/detect. */
export interface DetectResponse {
  path: string;
  /** prototyper.json sudah ada di folder. */
  exists: boolean;
  /** Manifest (yang ada atau hasil deteksi) lolos validasi. */
  valid: boolean;
  /** true bila jenis prototype berhasil dideteksi otomatis. */
  detected: boolean;
  manifest: unknown;
  /** Isi mentah file bila sudah ada (untuk diperbaiki di editor). */
  raw: string | null;
  error: string | null;
  notes: string[];
}

function requirePath(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) {
    throw new AppError('BAD_REQUEST', t('pathBody'));
  }
  return path.resolve(v.trim());
}

async function requireDir(v: unknown): Promise<string> {
  const abs = requirePath(v);
  if (!(await isDirectory(abs))) throw new AppError('BAD_REQUEST', t('folderNotFound', { path: abs }));
  return abs;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export const prototypeRoutes: FastifyPluginAsync<{ ctx: RouteContext }> = async (app, { ctx }) => {
  const { config, registry, runtime } = ctx;
  const view = (p: ResolvedPrototype): PrototypeView => {
    const info = runtime.info(p.id);
    return toView(p, info, { lanAddrs: info.lan ? rankLanAddresses(lanAddresses()) : [], lanExposed: runtime.isLanExposed(p.id) });
  };

  app.get('/prototypes', async () => (await registry.list()).map(view));

  // Daftarkan folder. Bila `manifest` dikirim, prototyper.json ditulis dulu (dipakai Web UI
  // untuk folder yang belum punya manifest). File yang sudah ada hanya ditimpa bila overwrite: true.
  app.post<{ Body: { path?: unknown; manifest?: unknown; overwrite?: unknown } | null }>(
    '/prototypes',
    async (req, reply) => {
      const b = req.body ?? {};
      const abs = await requireDir(b.path);
      if (b.manifest !== undefined) {
        const m = parseManifest(b.manifest);
        await registry.assertCanAdd(abs, m.id); // cek bentrok sebelum menulis file
        await writeManifest(abs, b.manifest, { overwrite: b.overwrite === true });
      }
      const p = await registry.add(abs);
      const agentFiles = p.manifest ? await syncAgentFiles(p.path, p.manifest, { home: config.home }) : [];
      reply.code(201);
      return { ...view(p), agentFiles } satisfies RegisterResponse;
    },
  );

  // Buat prototype baru dari template (opsional: impor HTML), daftarkan, lalu install bila diminta.
  app.post<{
    Body: {
      id?: unknown; name?: unknown; description?: unknown; tags?: unknown; template?: unknown;
      dir?: unknown; html?: unknown; install?: unknown; designSystem?: unknown; apiSpec?: unknown;
    } | null;
  }>('/prototypes/new', { bodyLimit: NEW_BODY_LIMIT }, async (req, reply): Promise<NewPrototypeResponse> => {
    const b = req.body ?? {};
    const id = str(b.id);
    if (!id) throw new AppError('BAD_REQUEST', t('idBody'));
    if (b.template !== undefined && !isTemplate(b.template)) {
      throw new AppError('BAD_REQUEST', t('badTemplate', { choices: TEMPLATES.join(', ') }));
    }
    if (b.html !== undefined && typeof b.html !== 'string') throw new AppError('BAD_REQUEST', t('htmlString'));
    if (b.tags !== undefined && (!Array.isArray(b.tags) || b.tags.some((x) => typeof x !== 'string'))) {
      throw new AppError('BAD_REQUEST', t('tagsArray'));
    }
    const tags = (b.tags ?? []) as string[];
    const name = str(b.name);
    const description = str(b.description);
    const dir = str(b.dir);
    const designSystem = str(b.designSystem);
    const apiSpec = str(b.apiSpec);
    const r = await createPrototype(registry, {
      id,
      workspace: config.workspace,
      dsWorkspace: config.dsWorkspace,
      apiWorkspace: config.apiWorkspace,
      ...(isTemplate(b.template) ? { template: b.template } : {}),
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
      ...(tags.length ? { tags } : {}),
      ...(dir ? { dir } : {}),
      ...(typeof b.html === 'string' ? { html: b.html } : {}),
      ...(designSystem ? { designSystem } : {}),
      ...(apiSpec ? { apiSpec } : {}),
    });
    let install: InstallResult | null = null;
    const m = r.prototype.manifest;
    if (b.install !== false && m?.type === 'command' && m.command.install) {
      const { exitCode } = await runtime.install(r.prototype);
      install = { exitCode, ok: exitCode === 0 };
    }
    reply.code(201);
    return { ...view(r.prototype), template: r.template, files: r.files, install, agentFiles: r.agentFiles, designSystem: r.designSystem, apiSpec: r.apiSpec };
  });

  // Periksa folder: kembalikan manifest yang ada, atau hasil deteksi untuk diedit sebelum disimpan.
  app.post<{ Body: { path?: unknown; type?: unknown; id?: unknown; name?: unknown; run?: unknown } | null }>(
    '/manifest/detect',
    async (req): Promise<DetectResponse> => {
      const b = req.body ?? {};
      const abs = await requireDir(b.path);
      const file = path.join(abs, MANIFEST_FILE);

      if (await fileExists(file)) {
        const raw = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
        try {
          const manifest = await loadManifest(abs);
          return { path: abs, exists: true, valid: true, detected: false, manifest, raw, error: null, notes: [] };
        } catch (err) {
          let parsed: unknown = null;
          try {
            parsed = JSON.parse(raw);
          } catch {
            /* biarkan null */
          }
          return { path: abs, exists: true, valid: false, detected: false, manifest: parsed, raw, error: errorMessage(err), notes: [] };
        }
      }

      const type = b.type === 'static' || b.type === 'command' ? b.type : undefined;
      const id = str(b.id);
      const name = str(b.name);
      const run = str(b.run);
      const opts: InitOptions = { ...(type ? { type } : {}), ...(id ? { id } : {}), ...(name ? { name } : {}), ...(run ? { run } : {}) };
      try {
        const r = await detectManifest(abs, opts);
        return { path: abs, exists: false, valid: true, detected: true, manifest: r.manifest, raw: null, error: null, notes: r.notes };
      } catch (err) {
        if (!(err instanceof AppError) || err.code !== 'BAD_REQUEST') throw err;
        // Tidak terdeteksi: isi contoh agar pengguna tinggal menyesuaikan.
        const fallback: InitOptions = type === 'command' ? { ...opts, run: run ?? 'npm run dev' } : { ...opts, type: 'static' };
        const r = await detectManifest(abs, fallback);
        return {
          path: abs,
          exists: false,
          valid: true,
          detected: false,
          manifest: r.manifest,
          raw: null,
          error: null,
          notes: [
            t('notDetected'),
            t('adjustExample'),
            ...r.notes,
          ],
        };
      }
    },
  );

  app.get<IdParams>('/prototypes/:id', async (req) => view(await registry.require(req.params.id)));

  app.delete<IdParams>('/prototypes/:id', async (req) => {
    const p = await registry.require(req.params.id);
    await runtime.forget(p.id);
    const removed = await registry.remove(p.id);
    await ctx.agent.forget(p.id).catch(() => undefined); // repo checkpoint; gagal menghapus tidak menggagalkan remove
    return { removed: { id: removed.id, path: removed.path } };
  });

  // Tulis ulang prototyper.json prototype yang sudah terdaftar (editor/perbaikan manifest di Web UI).
  app.put<IdParams & { Body: { manifest?: unknown } | null }>('/prototypes/:id/manifest', async (req) => {
    const p = await registry.require(req.params.id);
    const raw = req.body?.manifest;
    if (raw === undefined) throw new AppError('BAD_REQUEST', t('manifestBody'));
    const m = parseManifest(raw);
    if (m.id !== p.id) {
      await registry.assertIdFree(m.id, p.path);
      if (runtime.isActive(p.id)) {
        throw new AppError('CONFLICT', t('stopBeforeRename', { id: p.id }));
      }
    }
    await writeManifest(p.path, raw, { overwrite: true });
    await syncAgentFiles(p.path, m, { home: config.home }); // id/nama/perintah di petunjuk ikut berubah
    return view(await registry.require(m.id));
  });

  // Pasang/perbarui petunjuk agent (AGENTS.md + CLAUDE.md), sama dengan `prototyper agents sync <id>`.
  app.post<IdParams>('/prototypes/:id/instructions/sync', async (req): Promise<InstructionsSyncResult> => {
    const p = await registry.require(req.params.id);
    if (!p.manifest) throw new AppError('BAD_REQUEST', t('manifestInvalidSync', { id: p.id }));
    const agentFiles = await syncAgentFiles(p.path, p.manifest, { home: config.home });
    return { id: p.id, agentFiles, prototype: view(await registry.require(p.id)) };
  });

  // Semua prototype terdaftar, sama dengan `prototyper agents sync`. Manifest tidak valid dilewati.
  app.post('/instructions/sync', async (): Promise<{ results: Array<{ id: string; agentFiles: AgentFileResult[]; error: string | null }> }> => {
    const results = [];
    for (const p of await registry.list()) {
      results.push(p.manifest
        ? { id: p.id, agentFiles: await syncAgentFiles(p.path, p.manifest, { home: config.home }), error: null }
        : { id: p.id, agentFiles: [], error: p.error || t('manifestInvalid') });
    }
    return { results };
  });

  // ---------- Desain sistem (lihat src/core/designsystem.ts) ----------
  app.get('/design-systems', async () => ({
    designSystems: await listDesignSystems(registry),
    locals: await listLocalDesignSystems(registry),
  }));

  // Pasang desain sistem ke prototype: { "id": "<desain-sistem>", "dir"?: "design-system", "link"?: true },
  // atau catat desain sistem milik prototype sendiri: { "local": ["src/styles/tokens.css", ...] }.
  app.put<IdParams & { Body: { id?: unknown; dir?: unknown; link?: unknown; local?: unknown } | null }>('/prototypes/:id/design-system', async (req) => {
    const b = req.body ?? {};
    if (b.local !== undefined) {
      if (!Array.isArray(b.local) || !b.local.every((x) => typeof x === 'string')) {
        throw new AppError('BAD_REQUEST', t('localList'));
      }
      const r = await setLocalDesignSystem(registry, req.params.id, b.local as string[], { home: config.home });
      return { ...r, prototype: view(await registry.require(r.id)) };
    }
    const dsId = str(b.id);
    if (!dsId) throw new AppError('BAD_REQUEST', t('dsBody'));
    const dir = str(b.dir);
    const r = await useDesignSystem(registry, req.params.id, dsId, { home: config.home, link: b.link !== false, ...(dir ? { dir } : {}) });
    return { ...r, prototype: view(await registry.require(r.id)) };
  });

  app.delete<IdParams>('/prototypes/:id/design-system', async (req) => {
    const r = await detachDesignSystem(registry, req.params.id, { home: config.home });
    return { ...r, prototype: view(await registry.require(r.id)) };
  });

  // Tebakan lokasi desain sistem sendiri di folder prototype (untuk diisi otomatis).
  app.get<IdParams>('/prototypes/:id/design-system/candidates', async (req) => {
    const p = await registry.require(req.params.id);
    return { id: p.id, candidates: await detectLocalCandidates(p.path) };
  });

  // Salin ulang: id pemakai = prototype itu; id desain sistem = semua pemakainya.
  // { "force": true } = timpa juga salinan yang diubah di prototype pemakai (lihat copybase.ts).
  app.post<IdParams & { Body: { force?: unknown } | null }>('/prototypes/:id/design-system/sync', async (req) => ({
    results: await syncDesignSystem(registry, req.params.id, { force: req.body?.force === true }),
  }));

  // ---------- API Spec (lihat src/core/apispec.ts) ----------
  app.get('/api-specs', async () => ({
    apiSpecs: await listApiSpecs(registry),
    locals: await listLocalApiSpecs(registry),
  }));

  // Spec yang berlaku untuk prototype ini (miliknya, salinannya, atau spec sendiri) + daftar operasi.
  app.get<IdParams>('/prototypes/:id/api-spec', async (req) => prototypeSpec(registry, req.params.id));

  // Pasang API Spec: { "id": "<api-spec>", "dir"?: "api" }, atau catat spec sendiri: { "local": "docs/openapi.yaml" }.
  app.put<IdParams & { Body: { id?: unknown; dir?: unknown; local?: unknown } | null }>('/prototypes/:id/api-spec', async (req) => {
    const b = req.body ?? {};
    if (b.local !== undefined) {
      if (typeof b.local !== 'string') throw new AppError('BAD_REQUEST', t('specLocal'));
      const r = await setLocalApiSpec(registry, req.params.id, b.local, { home: config.home });
      return { ...r, prototype: view(await registry.require(r.id)) };
    }
    const specId = str(b.id);
    if (!specId) throw new AppError('BAD_REQUEST', t('specBody'));
    const dir = str(b.dir);
    const r = await useApiSpec(registry, req.params.id, specId, { home: config.home, ...(dir ? { dir } : {}) });
    return { ...r, prototype: view(await registry.require(r.id)) };
  });

  app.delete<IdParams>('/prototypes/:id/api-spec', async (req) => {
    const r = await detachApiSpec(registry, req.params.id, { home: config.home });
    return { ...r, prototype: view(await registry.require(r.id)) };
  });

  // Tebakan file spec OpenAPI di folder prototype (folder salinan dilewati).
  app.get<IdParams>('/prototypes/:id/api-spec/candidates', async (req) => {
    const p = await registry.require(req.params.id);
    const skip = p.manifest?.apiSpec?.use ? [apiSpecDir(p.manifest)] : [];
    return { id: p.id, candidates: await detectSpecCandidates(p.path, { skip }) };
  });

  // Salin ulang: id pemakai = prototype itu; id API Spec = semua pemakainya.
  // { "force": true } = timpa juga salinan yang diubah di prototype pemakai (lihat copybase.ts).
  // { "dryRun": true } = hanya tampilkan dampak per pemakai; { "notify": false } = tanpa komentar otomatis.
  // Log mock daemon ikut dipakai untuk mendeteksi endpoint yang dipakai pemakai (apiimpact.ts).
  app.post<IdParams & { Body: { force?: unknown; dryRun?: unknown; notify?: unknown } | null }>('/prototypes/:id/api-spec/sync', async (req) => ({
    results: await syncApiSpec(registry, req.params.id, {
      force: req.body?.force === true,
      dryRun: req.body?.dryRun === true,
      notify: req.body?.notify !== false,
      mockLog: (id) => runtime.mockLog(id).tail(300),
    }),
  }));

  // Perbarui halaman docs API Spec (docs.js, docs.css) ke template versi ini: { "create"?: true }.
  app.post<IdParams & { Body: { create?: unknown } | null }>('/prototypes/:id/api-spec/docs', async (req) =>
    updateSpecDocs(registry, req.params.id, { create: req.body?.create === true }));

  // ---------- Dua arah: celah & usulan (src/core/apigaps.ts, apiproposals.ts) ----------
  // Celah yang dicatat mock: pemakai/spec sendiri = miliknya; API Spec = gabungan semua pemakainya.
  app.get<IdParams & { Querystring: { status?: string } }>('/prototypes/:id/api-spec/gaps', async (req) => {
    const p = await registry.require(req.params.id);
    const status = parseGapFilter(req.query.status);
    const a = p.manifest?.apiSpec;
    if (a?.source) {
      const gaps: Array<ApiGap & { from: string }> = [];
      for (const c of await registry.list()) {
        if (c.manifest?.apiSpec?.use !== p.id) continue;
        for (const g of await listGaps(c.path, { status }).catch(() => [])) gaps.push({ ...g, from: c.id });
      }
      gaps.sort((x, y) => y.lastSeen.localeCompare(x.lastSeen));
      return { id: p.id, role: 'source', gaps };
    }
    if (!a?.use && !a?.local) throw new AppError('BAD_REQUEST', t('gapsNoSpec', { id: p.id }));
    return { id: p.id, role: a.use ? 'use' : 'local', gaps: await listGaps(p.path, { status }) };
  });

  // Ubah status satu celah: { "status": "ignored" | "open" }.
  app.patch<{ Params: { id: string; gid: string }; Body: { status?: unknown } | null }>('/prototypes/:id/api-spec/gaps/:gid', async (req) => {
    const p = await registry.require(req.params.id);
    return setGapStatus(p.path, req.params.gid, p.id, parseGapStatus(req.body?.status));
  });

  app.delete<IdParams>('/prototypes/:id/api-spec/gaps', async (req) => {
    const p = await registry.require(req.params.id);
    return { id: p.id, cleared: await clearGaps(p.path) };
  });

  // Ajukan kebutuhan prototype pemakai ke API Spec-nya: { text, endpoint?, operationId?, gap?, copy? } → komentar di API Spec.
  // copy: true = sertakan perbedaan salinan spec yang diubah langsung di prototype itu.
  // spec: potongan OpenAPI ({ paths, components? } atau teks YAML/JSON) yang dijawab mock peminta selama usulan open.
  app.post<IdParams & { Body: { text?: unknown; endpoint?: unknown; operationId?: unknown; gap?: unknown; copy?: unknown; spec?: unknown } | null }>(
    '/prototypes/:id/api-spec/propose',
    async (req, reply) => {
      const b = req.body ?? {};
      const r = await proposeApiChange(registry, req.params.id, { text: b.text, endpoint: b.endpoint, operationId: b.operationId, gap: b.gap, copy: b.copy === true, draft: b.spec }, requestSource(req));
      reply.code(201);
      return r;
    },
  );

  // Usulan yang diterima API Spec ini, atau yang diajukan prototype pemakai ini.
  app.get<IdParams & { Querystring: { status?: string; archive?: string } }>('/prototypes/:id/api-spec/proposals', async (req) => {
    const s = req.query.status;
    const status = s === 'open' || s === 'resolved' ? s : 'all';
    return listProposals(registry, req.params.id, { status, includeArchive: req.query.archive === '1' || req.query.archive === 'true' });
  });

  // ---------- Mock API (src/core/apimock.ts) ----------
  // Konfigurasi mock + riwayat request terakhir. Mock dilayani server static prototype, bukan daemon.
  app.get<IdParams & TailQuery>('/prototypes/:id/mock', async (req) => {
    const p = await registry.require(req.params.id);
    const cfg = p.manifest?.type === 'static' ? mockConfig(p.manifest) : null;
    const port = runtime.info(p.id).port;
    return {
      id: p.id,
      enabled: !!cfg,
      /** Alasan mock tidak aktif: tanpa spec, dimatikan di manifest, atau mode command (belum didukung). */
      reason: cfg ? null : !p.manifest?.apiSpec ? 'no-spec' : p.manifest.apiSpec.mock === false ? 'disabled' : p.manifest.type === 'command' ? 'command' : null,
      basePath: cfg?.basePath ?? null,
      delayMs: cfg?.delayMs ?? null,
      url: cfg && port ? `http://localhost:${port}${cfg.basePath}` : null,
      requests: runtime.mockLog(p.id).tail(parseTail(req.query.tail, 100)),
    };
  });

  // Server-Sent Events: request mock terakhir lalu yang baru secara realtime ({ "clear": true } saat dikosongkan).
  app.get<IdParams & TailQuery>('/prototypes/:id/mock/stream', async (req, reply) => {
    const p = await registry.require(req.params.id);
    const log = runtime.mockLog(p.id);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (e: MockEntry) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const clear = () => res.write(`data: ${JSON.stringify({ clear: true })}\n\n`);
    for (const e of log.tail(parseTail(req.query.tail, 100))) send(e);
    log.on('entry', send);
    log.on('clear', clear);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      log.off('entry', send);
      log.off('clear', clear);
    });
  });

  app.delete<IdParams>('/prototypes/:id/mock/requests', async (req) => {
    const p = await registry.require(req.params.id);
    runtime.mockLog(p.id).clear();
    return { id: p.id, cleared: true };
  });

  app.post<IdParams>('/prototypes/:id/reload',async (req) => view(await registry.require(req.params.id)));

  app.post<IdParams>('/prototypes/:id/start', async (req) => {
    const p = await registry.require(req.params.id);
    await runtime.start(p);
    return view(p);
  });

  app.post<IdParams>('/prototypes/:id/stop', async (req) => {
    const p = await registry.require(req.params.id);
    await runtime.stop(p.id);
    return view(p);
  });

  app.post<IdParams>('/prototypes/:id/restart', async (req) => {
    const p = await registry.require(req.params.id);
    await runtime.restart(p);
    return view(p);
  });

  // Buka/tutup akses LAN satu prototype (bind 0.0.0.0); yang sedang berjalan di-restart bila perlu.
  // Seperti request non-GET lain, hanya bisa dari mesin ini.
  app.put<IdParams & { Body: { exposed?: unknown } | null }>('/prototypes/:id/lan', async (req) => {
    const p = await registry.require(req.params.id);
    const exposed = req.body?.exposed;
    if (typeof exposed !== 'boolean') throw new AppError('BAD_REQUEST', t('exposedBody'));
    await runtime.setLanExposed(p, exposed);
    return view(p);
  });

  app.post<IdParams>('/prototypes/:id/install', async (req) => {
    const p = await registry.require(req.params.id);
    const { exitCode } = await runtime.install(p);
    return { id: p.id, exitCode, ok: exitCode === 0 };
  });

  // Ekspor satu halaman prototype yang sedang berjalan ke PNG/JPG/PDF (dirender Chromium headless).
  // GET: hanya membaca, jadi juga tersedia untuk HP terpasang.
  app.get<IdParams & { Querystring: ExportQuery }>('/prototypes/:id/export', async (req, reply) => {
    const p = await registry.require(req.params.id);
    const info = runtime.info(p.id);
    if (info.status !== 'running' || info.port === null) {
      throw new AppError('CONFLICT', t('notRunning', { id: p.id }));
    }
    const r = parseExportQuery(`http://localhost:${info.port}`, req.query ?? {});
    const out = await ctx.capture(r);
    const name = exportFileName(p.id, r.page, r.width, r.format);
    return reply
      .type(EXPORT_MIME[r.format])
      .header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="${name}"`)
      .header('X-Prototyper-Truncated', out.truncated ? '1' : '0')
      .send(out.data);
  });

  app.get<IdParams & TailQuery>('/prototypes/:id/logs', async (req) => {
    const p = await registry.require(req.params.id);
    const store = await runtime.logs(p.id);
    return { id: p.id, lines: store.tail(parseTail(req.query.tail)) };
  });

  // Server-Sent Events: kirim tail lalu baris baru secara realtime.
  app.get<IdParams & TailQuery>('/prototypes/:id/logs/stream', async (req, reply) => {
    const p = await registry.require(req.params.id);
    const store = await runtime.logs(p.id);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (l: LogLine) => res.write(`data: ${JSON.stringify(l)}\n\n`);
    for (const l of store.tail(parseTail(req.query.tail, 100))) send(l);
    store.on('line', send);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      store.off('line', send);
    });
  });
};
