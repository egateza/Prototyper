import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { recordGap, type GapInput } from './apigaps.js';
import { proposalDrafts } from './apiproposals.js';
import { Registry } from './registry.js';
import { MockLog, registerMock } from './apimock.js';
import { effectiveSpecFile, mockConfig, ownSpecFile, readMarkdownScript, readSpec, SPEC_JSON_PATH, SPEC_MARKDOWN_PATH } from './apispec.js';
import { AppError, errorBody, errorMessage } from './errors.js';
import { EMBED_PATH, injectEmbedTag, injectViewportMeta, payloadToString, readEmbedScript } from './embed.js';
import { isDirectory } from './fsutil.js';
import { LIVERELOAD_PATH, LiveReload } from './livereload.js';
import { LogStore, type LogLine } from './logs.js';
import type { CommandConfig, Manifest } from './manifest.js';
import { allocatePort, isPortFree, probeHosts, probePort } from './ports.js';
import type { ResolvedPrototype } from './registry.js';
import type { StateStore } from './state.js';
import { defineMessages, getProcessLocale, type MessageParams } from './i18n.js';

const t = defineMessages({
  id: {
    manifestInvalid: 'Prototype "{id}" tidak valid: {error}',
    manifestUnreadable: 'manifest tidak terbaca',
    noInstall: 'Prototype "{id}" tidak punya command.install',
    startFailed: 'Gagal menjalankan "{id}": {error}. Lihat log: prototyper logs {id}',
    notFound404: '404 - tidak ditemukan',
    // Baris log & status proses (bahasa proses, bukan bahasa peminta: log dibaca bersama)
    logLanOpened: 'akses LAN dibuka: restart',
    logLanClosed: 'akses LAN ditutup: restart',
    logInstallFailed: 'install gagal: {message}',
    logInstallDone: 'install selesai (exit {code})',
    logStart: 'start ({type}) di port {port}',
    logStartLan: 'start ({type}) di port {port} (terbuka ke LAN)',
    logFailed: 'gagal: {error}',
    staticRootMissing: 'folder static.root tidak ditemukan: {path}',
    logChanged: 'berubah',
    logLiveReloadStopped: 'live-reload berhenti: {message}',
    logGapFailed: 'gagal mencatat celah API: {error}',
    logReady: 'siap: {url}',
    cwdMissing: 'folder command.cwd tidak ditemukan: {path}',
    spawnFailed: 'gagal spawn: {message}',
    processExited: 'proses keluar (exit {code}{signal})',
    beforeReady: '{desc} sebelum siap',
    exitedBeforeReady: 'proses berhenti sebelum siap',
    notReadyIn: 'tidak siap dalam {sec} detik',
    portNotListening: 'peringatan: port {port} belum menerima koneksi. Pastikan perintah memakai {placeholder} atau env {env}.',
    portStillUsed: 'peringatan: port {port} masih dipakai setelah stop; mungkin ada proses anak yang tersisa',
  },
  en: {
    manifestInvalid: 'Prototype "{id}" is invalid: {error}',
    manifestUnreadable: 'manifest could not be read',
    noInstall: 'Prototype "{id}" has no command.install',
    startFailed: 'Could not start "{id}": {error}. See the logs: prototyper logs {id}',
    notFound404: '404 - not found',
    logLanOpened: 'LAN access opened: restart',
    logLanClosed: 'LAN access closed: restart',
    logInstallFailed: 'install failed: {message}',
    logInstallDone: 'install finished (exit {code})',
    logStart: 'start ({type}) on port {port}',
    logStartLan: 'start ({type}) on port {port} (open to LAN)',
    logFailed: 'failed: {error}',
    staticRootMissing: 'static.root folder not found: {path}',
    logChanged: 'changed',
    logLiveReloadStopped: 'live-reload stopped: {message}',
    logGapFailed: 'could not record the API gap: {error}',
    logReady: 'ready: {url}',
    cwdMissing: 'command.cwd folder not found: {path}',
    spawnFailed: 'spawn failed: {message}',
    processExited: 'process exited (exit {code}{signal})',
    beforeReady: '{desc} before it was ready',
    exitedBeforeReady: 'process stopped before it was ready',
    notReadyIn: 'not ready within {sec} seconds',
    portNotListening: 'warning: port {port} is not accepting connections yet. Make sure the command uses {placeholder} or the {env} env variable.',
    portStillUsed: 'warning: port {port} is still in use after stop; child processes may be left over',
  },
});
/** Teks log/status proses: bahasa proses (log & status dibaca bersama oleh semua peminta). */
const lt = (key: Parameters<typeof t>[0], params?: MessageParams) => t.in(getProcessLocale(), key, params);

const IS_WIN = process.platform === 'win32';

export type RunStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed' | 'failed';
const ACTIVE: ReadonlySet<RunStatus> = new Set<RunStatus>(['starting', 'running', 'stopping']);

export interface RunInfo {
  status: RunStatus;
  port: number | null;
  pid: number | null;
  startedAt: string | null;
  exitCode: number | null;
  error: string | null;
  /** true bila proses yang berjalan bind 0.0.0.0 (bisa dibuka dari perangkat lain di LAN). */
  lan: boolean;
}

export const STOPPED_INFO: RunInfo = {
  status: 'stopped',
  port: null,
  pid: null,
  startedAt: null,
  exitCode: null,
  error: null,
  lan: false,
};

/** Host untuk prototype yang dibuka ke LAN. */
export const LAN_HOST = '0.0.0.0';

interface Run {
  id: string;
  status: RunStatus;
  port: number;
  /** Host yang di-bind run ini (127.0.0.1, atau 0.0.0.0 bila terbuka ke LAN). */
  host: string;
  startedAt: string;
  exitCode: number | null;
  error: string | null;
  child?: ChildProcess | undefined;
  exited?: Promise<void> | undefined;
  server?: FastifyInstance | undefined;
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Hentikan proses beserta seluruh proses anaknya (npm run dev memunculkan anak). */
export async function killTree(child: ChildProcess, exited?: Promise<void>): Promise<void> {
  const pid = child.pid;
  if (pid === undefined) return;
  const waitExit = (ms: number) =>
    exited ? Promise.race([exited.then(() => true), delay(ms).then(() => false)]) : delay(ms).then(() => false);

  if (IS_WIN) {
    await new Promise<void>((resolve) => {
      const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      k.once('exit', () => resolve());
      k.once('error', () => resolve());
    });
    await waitExit(5000);
    return;
  }
  const signalGroup = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      /* grup sudah tidak ada */
    }
  };
  signalGroup('SIGTERM');
  await waitExit(5000);
  signalGroup('SIGKILL'); // bersihkan anak yang masih tersisa
}

/** Mengelola prototype yang sedang berjalan. Hanya dipakai oleh daemon. */
export class Runtime {
  private readonly runs = new Map<string, Run>();
  private readonly logStores = new Map<string, Promise<LogStore>>();
  private readonly mockLogs = new Map<string, MockLog>();
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly config: Config,
    private readonly state: StateStore,
  ) {}

  info(id: string): RunInfo {
    const r = this.runs.get(id);
    if (!r) return { ...STOPPED_INFO };
    const live = ACTIVE.has(r.status);
    return {
      status: r.status,
      port: live ? r.port : null,
      pid: live ? (r.child?.pid ?? null) : null,
      startedAt: r.startedAt,
      exitCode: r.exitCode,
      error: r.error,
      lan: live && r.host === LAN_HOST,
    };
  }

  /** Host yang dipakai saat prototype ini dijalankan: 0.0.0.0 pada mode LAN daemon atau bila dibuka ke LAN sendiri. */
  hostFor(id: string): string {
    return this.state.isLanExposed(id) ? LAN_HOST : this.config.prototypeHost;
  }

  /** Apakah prototype ini dibuka ke LAN secara tersendiri (lepas dari mode LAN daemon). */
  isLanExposed(id: string): boolean {
    return this.state.isLanExposed(id);
  }

  /**
   * Buka/tutup akses LAN satu prototype. Host baru berlaku saat start, jadi prototype yang sedang
   * berjalan di-restart bila host-nya berubah.
   */
  setLanExposed(p: ResolvedPrototype, on: boolean): Promise<RunInfo> {
    return this.exclusive(p.id, async () => {
      await this.state.setLanExposed(p.id, on);
      const run = this.runs.get(p.id);
      if (run && ACTIVE.has(run.status) && run.host !== this.hostFor(p.id)) {
        (await this.logs(p.id)).system(lt(on ? 'logLanOpened' : 'logLanClosed'));
        await this.doStop(p.id);
        return this.doStart(p);
      }
      return this.info(p.id);
    });
  }

  /** true bila prototype sedang starting/running/stopping. */
  isActive(id: string): boolean {
    const r = this.runs.get(id);
    return !!r && ACTIVE.has(r.status);
  }

  logs(id: string): Promise<LogStore> {
    let p = this.logStores.get(id);
    if (!p) {
      p = LogStore.open(path.join(this.config.home, 'logs', `${id}.log`));
      this.logStores.set(id, p);
    }
    return p;
  }

  /** Riwayat request mock API (memori daemon; tetap ada lintas restart prototype). */
  mockLog(id: string): MockLog {
    let l = this.mockLogs.get(id);
    if (!l) {
      l = new MockLog();
      this.mockLogs.set(id, l);
    }
    return l;
  }

  start(p: ResolvedPrototype): Promise<RunInfo> {
    return this.exclusive(p.id, () => this.doStart(p));
  }

  stop(id: string): Promise<RunInfo> {
    return this.exclusive(id, () => this.doStop(id));
  }

  restart(p: ResolvedPrototype): Promise<RunInfo> {
    return this.exclusive(p.id, async () => {
      await this.doStop(p.id);
      return this.doStart(p);
    });
  }

  /** Hentikan dan lupakan prototype (dipakai saat dihapus dari registry). */
  async forget(id: string): Promise<void> {
    await this.stop(id);
    this.runs.delete(id);
    this.mockLogs.delete(id);
    const store = this.logStores.get(id);
    this.logStores.delete(id);
    if (store) (await store).close();
    await this.state.forget(id);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.runs.keys()].map((id) => this.stop(id)));
    for (const s of this.logStores.values()) (await s).close();
    this.logStores.clear();
    await this.state.flush();
  }

  /** Jalankan command.install dan tunggu selesai; output masuk ke log. */
  install(p: ResolvedPrototype): Promise<{ exitCode: number | null }> {
    return this.exclusive(p.id, async () => {
      const m = p.manifest;
      if (!m) throw new AppError('INVALID_MANIFEST', t('manifestInvalid', { id: p.id, error: p.error ?? '' }));
      if (m.type !== 'command' || !m.command.install) {
        throw new AppError('BAD_REQUEST', t('noInstall', { id: p.id }));
      }
      const logs = await this.logs(p.id);
      const cwd = path.resolve(p.path, m.command.cwd);
      logs.system(`install: ${m.command.install}  (cwd: ${cwd})`);
      const child = spawn(m.command.install, {
        cwd,
        shell: true,
        windowsHide: true,
        env: { ...process.env, ...m.command.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.setEncoding('utf8').on('data', (d: string) => logs.write('stdout', d));
      child.stderr?.setEncoding('utf8').on('data', (d: string) => logs.write('stderr', d));
      const exitCode = await new Promise<number | null>((resolve) => {
        child.once('exit', (code) => resolve(code));
        child.once('error', (err) => {
          logs.system(lt('logInstallFailed', { message: err.message }));
          resolve(null);
        });
      });
      logs.flush();
      logs.system(lt('logInstallDone', { code: exitCode ?? '-' }));
      return { exitCode };
    });
  }

  private exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const next = prev.then(fn);
    this.locks.set(
      id,
      next.catch(() => undefined),
    );
    return next;
  }

  private activePorts(except: string): Set<number> {
    const s = new Set<number>();
    for (const r of this.runs.values()) if (r.id !== except && ACTIVE.has(r.status)) s.add(r.port);
    return s;
  }

  private async doStart(p: ResolvedPrototype): Promise<RunInfo> {
    const m = p.manifest;
    if (!m) throw new AppError('INVALID_MANIFEST', t('manifestInvalid', { id: p.id, error: p.error ?? t('manifestUnreadable') }));
    const existing = this.runs.get(p.id);
    if (existing && ACTIVE.has(existing.status)) return this.info(p.id);

    const host = this.hostFor(p.id);
    const port = await allocatePort({
      range: this.config.portRange,
      preferred: this.state.getPort(p.id),
      exclude: this.activePorts(p.id),
      hosts: probeHosts(host),
    });
    await this.state.setPort(p.id, port);
    const logs = await this.logs(p.id);
    const run: Run = { id: p.id, status: 'starting', port, host, startedAt: new Date().toISOString(), exitCode: null, error: null };
    this.runs.set(p.id, run);
    logs.system(lt(host === LAN_HOST ? 'logStartLan' : 'logStart', { type: m.type, port }));

    try {
      if (m.type === 'static') await this.startStatic(run, p.path, m, logs);
      else await this.startCommand(run, p.path, m.command, logs);
    } catch (err) {
      run.status = 'failed';
      run.error = errorMessage(err);
      logs.system(lt('logFailed', { error: run.error }));
      throw new AppError('START_FAILED', t('startFailed', { id: p.id, error: run.error }));
    }
    return this.info(p.id);
  }

  private async startStatic(run: Run, dir: string, m: Manifest & { type: 'static' }, logs: LogStore): Promise<void> {
    const cfg = m.static;
    const specFile = ownSpecFile(m);
    const mock = mockConfig(m);
    const root = path.resolve(dir, cfg.root);
    if (!(await isDirectory(root))) throw new Error(lt('staticRootMissing', { path: root }));
    const server = Fastify({ logger: false, forceCloseConnections: true });
    try {
      // Data Prototyper di folder prototype (.prototyper/, mis. komentar) tidak ikut disajikan.
      server.addHook('onRequest', async (req, reply) => {
        let pathname = req.url.split('?')[0] ?? '';
        try {
          pathname = decodeURIComponent(pathname);
        } catch {
          /* biarkan apa adanya */
        }
        if (pathname.split(/[\\/]/).some((seg) => seg.toLowerCase() === '.prototyper')) {
          return reply.code(404).type('text/plain; charset=utf-8').send(t('notFound404'));
        }
      });
      if (specFile) {
        // API Spec / spec sendiri: dokumen OpenAPI sebagai JSON (YAML diparse di sini, jadi halaman
        // dokumentasi tidak butuh parser YAML). Dibaca ulang tiap request agar selalu terbaru.
        server.get(SPEC_JSON_PATH, async (_req, reply) => {
          const r = await readSpec(dir, specFile);
          reply.header('Cache-Control', 'no-store');
          if (r.doc) return reply.send(r.doc);
          return reply.code(r.exists ? 422 : 404).send(errorBody(r.exists ? 'INVALID_SPEC' : 'NOT_FOUND', r.error ?? ''));
        });
        server.get(SPEC_MARKDOWN_PATH, async (_req, reply) =>
          reply.type('application/javascript; charset=utf-8').header('Cache-Control', 'no-store').send(await readMarkdownScript()),
        );
      }
      if (mock) {
        // Mock API dari contoh di spec (apimock.ts); file spec dicari ulang tiap request.
        // Celah (request yang tidak cocok spec) dicatat untuk pemakai & spec sendiri, bukan untuk
        // API Spec itu sendiri (request dari tombol Coba di halaman docs-nya).
        const gaps = m.apiSpec?.use || m.apiSpec?.local;
        await registerMock(server, {
          id: run.id,
          config: mock,
          dir,
          specFile: () => effectiveSpecFile(dir, m),
          log: this.mockLog(run.id),
          ...(gaps ? { onGap: (g: GapInput) => void recordGap(dir, g).catch((err) => logs.system(lt('logGapFailed', { error: errorMessage(err) }))) } : {}),
          // Pemakai: endpoint dari usulannya yang masih open dijawab sementara (apiproposals.ts).
          ...(m.apiSpec?.use ? { drafts: () => proposalDrafts(new Registry(this.config.home), run.id) } : {}),
        });
      }
      const liveReload = cfg.inject && cfg.liveReload;
      if (cfg.inject) {
        // Skrip komentar-elemen untuk pratinjau Web UI; disisipkan ke setiap respons HTML.
        server.get(EMBED_PATH, async (_req, reply) =>
          reply.type('application/javascript; charset=utf-8').header('Cache-Control', 'no-store').send(await readEmbedScript()),
        );
        server.addHook('onSend', async (req, reply, payload) => {
          if (req.method !== 'GET' || !String(reply.getHeader('content-type') ?? '').startsWith('text/html')) return payload;
          const html = await payloadToString(payload);
          if (html === null) return payload;
          reply.removeHeader('content-length');
          return injectEmbedTag(cfg.viewport ? injectViewportMeta(html) : html, { liveReload });
        });
      }
      if (liveReload) {
        const lr = new LiveReload(root, {
          onBroadcast: (kind, files) => {
            const list = files.length > 3 ? `${files.slice(0, 3).join(', ')}, +${files.length - 3}` : files.join(', ');
            logs.system(`live-reload${kind === 'css' ? ' (css)' : ''}: ${list || lt('logChanged')}`);
          },
          onError: (msg) => logs.system(lt('logLiveReloadStopped', { message: msg })),
        });
        server.get(LIVERELOAD_PATH, (req, reply) => {
          reply.hijack();
          lr.attach(reply.raw);
        });
        server.addHook('preClose', async () => lr.close()); // akhiri aliran SSE agar close tidak menunggu
        server.addHook('onClose', async () => lr.close());
      }
      await server.register(fastifyStatic, {
        root,
        index: [cfg.index],
        cacheControl: false,
        etag: false,
        lastModified: false,
        setHeaders: (reply) => {
          reply.header('Cache-Control', 'no-store');
        },
      });
      server.setNotFoundHandler((req, reply) => {
        const pathname = req.url.split('?')[0] ?? '';
        if (cfg.spa && req.method === 'GET' && !path.extname(pathname)) return reply.sendFile(cfg.index);
        return reply.code(404).type('text/plain; charset=utf-8').send(t('notFound404'));
      });
      server.addHook('onResponse', async (req, reply) => {
        logs.write('stdout', `${req.method} ${req.url} ${reply.statusCode}\n`);
      });
      await server.listen({ host: run.host, port: run.port });
    } catch (err) {
      await server.close().catch(() => undefined);
      throw err;
    }
    run.server = server;
    run.status = 'running';
    logs.system(lt('logReady', { url: `http://localhost:${run.port}` }));
  }

  private async startCommand(run: Run, dir: string, cfg: CommandConfig, logs: LogStore): Promise<void> {
    const cwd = path.resolve(dir, cfg.cwd);
    if (!(await isDirectory(cwd))) throw new Error(lt('cwdMissing', { path: cwd }));
    const host = run.host;
    const cmd = cfg.run.replaceAll('{port}', String(run.port)).replaceAll('{host}', host);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      BROWSER: 'none', // cegah dev server membuka browser sendiri
      HOST: host,
      ...cfg.env,
      [cfg.portEnv]: String(run.port),
    };
    logs.system(`$ ${cmd}  (cwd: ${cwd})`);

    const child = spawn(cmd, {
      cwd,
      env,
      shell: true,
      detached: !IS_WIN, // grup proses sendiri agar bisa dibunuh sekaligus (Linux/macOS)
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    run.child = child;
    child.stdout?.setEncoding('utf8').on('data', (d: string) => logs.write('stdout', d));
    child.stderr?.setEncoding('utf8').on('data', (d: string) => logs.write('stderr', d));

    run.exited = new Promise<void>((resolve) => {
      let done = false;
      const finish = (code: number | null, signal: NodeJS.Signals | null, err?: Error) => {
        if (done) return;
        done = true;
        logs.flush();
        void this.state.setProcess(run.id, undefined);
        run.exitCode = code;
        const desc = err
          ? lt('spawnFailed', { message: err.message })
          : lt('processExited', { code: code ?? '-', signal: signal ? `, signal ${signal}` : '' });
        logs.system(desc);
        if (run.status === 'stopping') run.status = 'stopped';
        else if (run.status === 'starting') {
          run.status = 'failed';
          run.error ??= lt('beforeReady', { desc });
        } else if (run.status === 'running') {
          run.status = 'crashed';
          run.error = desc;
        }
        resolve();
      };
      child.once('exit', (code, signal) => finish(code, signal));
      child.once('error', (err) => finish(null, null, err));
    });

    const ready = this.waitReady(run, cfg, logs); // pasang listener sebelum await apa pun
    if (child.pid !== undefined) await this.state.setProcess(run.id, { pid: child.pid, startedAt: run.startedAt });
    const result = await ready;

    if (result === 'exited') throw new Error(run.error ?? lt('exitedBeforeReady'));
    if (result === 'timeout') {
      const msg = lt('notReadyIn', { sec: cfg.readyTimeoutSec });
      run.status = 'stopping';
      await killTree(child, run.exited);
      await this.waitPortReleased(run, 3000);
      run.status = 'failed';
      run.error = msg;
      throw new Error(msg);
    }
    run.status = 'running';
    if (cfg.readyPattern && !(await probePort(run.port))) {
      logs.system(lt('portNotListening', { port: run.port, placeholder: '{port}', env: cfg.portEnv }));
    }
    logs.system(lt('logReady', { url: `http://localhost:${run.port}` }));
  }

  private waitReady(run: Run, cfg: CommandConfig, logs: LogStore): Promise<'ready' | 'exited' | 'timeout'> {
    return new Promise((resolve) => {
      let settled = false;
      const cleanups: Array<() => void> = [];
      const settle = (r: 'ready' | 'exited' | 'timeout') => {
        if (settled) return;
        settled = true;
        for (const c of cleanups) c();
        resolve(r);
      };
      const timer = setTimeout(() => settle('timeout'), cfg.readyTimeoutSec * 1000);
      cleanups.push(() => clearTimeout(timer));
      void run.exited?.then(() => settle('exited'));

      if (cfg.readyPattern) {
        const re = new RegExp(cfg.readyPattern);
        const onLine = (l: LogLine) => {
          if (l.stream !== 'system' && re.test(l.line)) settle('ready');
        };
        logs.on('line', onLine);
        cleanups.push(() => logs.off('line', onLine));
      } else {
        void (async () => {
          while (!settled) {
            if (await probePort(run.port)) return settle('ready');
            await delay(300);
          }
        })();
      }
    });
  }

  private async waitPortReleased({ port, host }: Run, timeoutMs: number): Promise<boolean> {
    const hosts = probeHosts(host);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await isPortFree(port, hosts)) return true;
      await delay(100);
    }
    return false;
  }

  private async doStop(id: string): Promise<RunInfo> {
    const run = this.runs.get(id);
    if (!run || !ACTIVE.has(run.status)) return this.info(id);
    const logs = await this.logs(id);
    logs.system('stop');
    run.status = 'stopping';
    if (run.server) {
      await run.server.close();
      run.server = undefined;
    } else if (run.child) {
      await killTree(run.child, run.exited);
      // Proses cucu (mis. node di bawah npm/cmd) bisa melepas port sedikit lebih lambat.
      if (!(await this.waitPortReleased(run, 5000))) {
        logs.system(lt('portStillUsed', { port: run.port }));
      }
    }
    run.status = 'stopped';
    return this.info(id);
  }
}
