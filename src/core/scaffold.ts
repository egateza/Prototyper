import { promises as fs } from 'node:fs';
import path from 'node:path';
import { devRunFor } from './detect.js';
import { useDesignSystem, type UseResult } from './designsystem.js';
import { designSystemTemplateFiles, DS_TEMPLATE_NOTES } from './dstemplate.js';
import { useApiSpec, type SpecUseResult } from './apispec.js';
import { apiSpecTemplateFiles, SPEC_TEMPLATE_NOTES } from './apispectemplate.js';
import { syncAgentFiles, type AgentFileResult } from './agentfiles.js';
import { AppError } from './errors.js';
import { isDirectory } from './fsutil.js';
import { parseManifest, SCHEMA_URL, writeManifest, type ManifestInput } from './manifest.js';
import type { Registry, ResolvedPrototype } from './registry.js';
import { defineMessages } from './i18n.js';

const t = defineMessages({
  id: {
    tplStatic: 'HTML + CSS + JS biasa, tanpa build (bisa dari HTML artifact)',
    tplViteVanilla: 'Vite + JavaScript, dengan HMR',
    tplViteReact: 'Vite + React 19 (JSX), dengan HMR',
    tplDesignSystem: 'Desain sistem: token + komponen + halaman katalog, untuk dipakai prototype lain',
    unknownTemplate: 'Template tidak dikenal: "{template}". Pilihan: {choices}',
    htmlStaticOnly: 'Impor HTML hanya untuk template static',
    htmlEmpty: 'File HTML kosong',
    dsCannotUseDs: 'Desain sistem tidak memakai desain sistem lain',
    dsNotRegistered: 'Desain sistem "{id}" tidak terdaftar. Lihat daftar: prototyper ds list',
    notDs: '"{id}" bukan desain sistem',
    tplApiSpec: 'API Spec: kontrak API (OpenAPI) + halaman dokumentasi, untuk dipakai prototype lain',
    specCannotUseSpec: 'API Spec tidak memakai API Spec lain',
    specNotRegistered: 'API Spec "{id}" tidak terdaftar. Lihat daftar: prototyper api list',
    notSpec: '"{id}" bukan API Spec',
    folderNotEmpty: 'Folder {dir} sudah ada dan tidak kosong. Pilih folder lain atau daftarkan dengan: prototyper add "{dir}"',
  },
  en: {
    tplStatic: 'Plain HTML + CSS + JS, no build (can start from an HTML artifact)',
    tplViteVanilla: 'Vite + JavaScript, with HMR',
    tplViteReact: 'Vite + React 19 (JSX), with HMR',
    tplDesignSystem: 'Design system: tokens + components + catalog page, for use by other prototypes',
    unknownTemplate: 'Unknown template: "{template}". Choices: {choices}',
    htmlStaticOnly: 'HTML import is only for the static template',
    htmlEmpty: 'The HTML file is empty',
    dsCannotUseDs: 'Design systems do not use other design systems',
    dsNotRegistered: 'Design system "{id}" is not registered. See the list: prototyper ds list',
    notDs: '"{id}" is not a design system',
    tplApiSpec: 'API Spec: API contract (OpenAPI) + documentation page, for use by other prototypes',
    specCannotUseSpec: 'API Specs do not use other API Specs',
    specNotRegistered: 'API Spec "{id}" is not registered. See the list: prototyper api list',
    notSpec: '"{id}" is not an API Spec',
    folderNotEmpty: 'Folder {dir} already exists and is not empty. Choose another folder or register it with: prototyper add "{dir}"',
  },
});

export const TEMPLATES = ['static', 'vite-vanilla', 'vite-react', 'design-system', 'api-spec'] as const;
export type TemplateName = (typeof TEMPLATES)[number];

/** Deskripsi template (dalam bahasa aktif saat dibaca). */
export const TEMPLATE_INFO: Readonly<Record<TemplateName, string>> = {
  get static() {
    return t('tplStatic');
  },
  get 'vite-vanilla'() {
    return t('tplViteVanilla');
  },
  get 'vite-react'() {
    return t('tplViteReact');
  },
  get 'design-system'() {
    return t('tplDesignSystem');
  },
  get 'api-spec'() {
    return t('tplApiSpec');
  },
};

export function isTemplate(v: unknown): v is TemplateName {
  return typeof v === 'string' && (TEMPLATES as readonly string[]).includes(v);
}

/** Batas tag per prototype dan panjang satu tag. */
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

/**
 * Rapikan daftar tag: buang spasi di tepi dan awalan "#", spasi di tengah jadi "-",
 * buang yang kosong/duplikat (tanpa membedakan huruf besar-kecil), potong ke MAX_TAG_LENGTH, maks MAX_TAGS.
 */
export function normalizeTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#+/, '').trim().replace(/\s+/g, '-').slice(0, MAX_TAG_LENGTH);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export interface NewPrototypeOptions {
  id: string;
  name?: string;
  description?: string;
  /** Tag untuk menyaring/mengelompokkan prototype; dirapikan dengan normalizeTags. */
  tags?: string[];
  template?: TemplateName;
  /** Folder tujuan persis. Default: `<workspace>/<id>` (desain sistem: `<dsWorkspace>/<id>`). */
  dir?: string;
  /** Folder induk bila `dir` tidak diisi. */
  workspace: string;
  /** Folder induk desain sistem bila `dir` tidak diisi; tanpa ini dipakai `workspace`. */
  dsWorkspace?: string;
  /** Folder induk API Spec bila `dir` tidak diisi; tanpa ini dipakai `workspace`. */
  apiWorkspace?: string;
  /** Isi HTML (mis. artifact Claude) untuk dijadikan index.html. Hanya template static. */
  html?: string;
  /** Id desain sistem yang langsung dipasang (lihat designsystem.ts). Bukan untuk template design-system. */
  designSystem?: string;
  /** Id API Spec yang langsung dipasang (lihat apispec.ts). Bukan untuk template api-spec. */
  apiSpec?: string;
}

export interface NewPrototypeResult {
  prototype: ResolvedPrototype;
  template: TemplateName;
  /** File yang dibuat, relatif ke folder prototype. */
  files: string[];
  /** Hasil pemasangan petunjuk agent (AGENTS.md / CLAUDE.md). */
  agentFiles: AgentFileResult[];
  /** Hasil pemasangan desain sistem, bila diminta. */
  designSystem: UseResult | null;
  /** Hasil pemasangan API Spec, bila diminta. */
  apiSpec: SpecUseResult | null;
}

type Files = Record<string, string>;

const VERSIONS = {
  vite: '^8.3.0',
  pluginReact: '^6.3.0',
  react: '^19.3.0',
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** AGENTS.md awal: tujuan + catatan template. Bagian Prototyper ditambahkan oleh syncAgentFiles. */
function agentsMd(name: string, template: TemplateName, imported: boolean): string {
  const notes =
    template === 'design-system'
      ? DS_TEMPLATE_NOTES
      : template === 'api-spec'
      ? SPEC_TEMPLATE_NOTES
      : template === 'static'
      ? imported
        ? ['- `index.html` diimpor dari HTML yang sudah ada (mis. artifact Claude). Boleh dipecah ke file CSS/JS terpisah.']
        : ['- Titik masuk: `index.html`, gaya di `style.css`, logika di `app.js`.']
      : [
          template === 'vite-react' ? '- Titik masuk: `src/main.jsx`, komponen utama `src/App.jsx`.' : '- Titik masuk: `src/main.js`.',
          '- Dependensi baru: `npm install <paket>` di folder ini.',
        ];
  return [
    `# ${name}`,
    '',
    '## Tujuan',
    '',
    template === 'design-system'
      ? '_(tuliskan produk/brand yang dilayani desain sistem ini dan prinsip visualnya)_'
      : template === 'api-spec'
      ? '_(tuliskan layanan/backend yang dijelaskan spec ini dan prototype yang memakainya)_'
      : '_(tuliskan apa yang ingin divalidasi dengan prototype ini)_',
    '',
    `## Catatan template (${template})`,
    '',
    ...notes,
    '',
  ].join('\n');
}

// .prototyper/comments.json sengaja tidak diabaikan: komentar boleh ikut di-commit.
const GITIGNORE = 'node_modules\ndist\n';

/** Atribut kelas tombol contoh: kelas komponen desain sistem bila dipakai. */
const btnClass = (ds: boolean, attr = 'class') => (ds ? ` ${attr}="btn btn-primary"` : '');

function staticFiles(name: string, ds: boolean): Files {
  return {
    'index.html': `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(name)}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>${esc(name)}</h1>
    <p>Prototype baru. Edit <code>index.html</code>, <code>style.css</code>, dan <code>app.js</code>, lalu refresh.</p>
    <button type="button" id="btn"${btnClass(ds)}>Klik</button>
    <p id="out"></p>
  </main>
  <script src="app.js" type="module"></script>
</body>
</html>
`,
    'style.css': `:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
main { max-width: 40rem; padding: 2rem 1rem; }
button { font: inherit; padding: .5rem 1rem; cursor: pointer; }
`,
    'app.js': `let n = 0;
document.querySelector('#btn').addEventListener('click', () => {
  n += 1;
  document.querySelector('#out').textContent = \`Diklik \${n} kali\`;
});
`,
  };
}

function viteIndex(name: string, entry: string): string {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(name)}</title>
</head>
<body>
  <div id="app"></div>
  <script type="module" src="${entry}"></script>
</body>
</html>
`;
}

function packageJson(id: string, deps: Record<string, string>, devDeps: Record<string, string>): string {
  const pkg = {
    name: id,
    private: true,
    version: '0.0.0',
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
    ...(Object.keys(deps).length ? { dependencies: deps } : {}),
    devDependencies: devDeps,
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

const BASE_CSS = `:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
#app { max-width: 40rem; padding: 2rem 1rem; }
button { font: inherit; padding: .5rem 1rem; cursor: pointer; }
`;

function viteVanillaFiles(id: string, name: string, ds: boolean): Files {
  return {
    'package.json': packageJson(id, {}, { vite: VERSIONS.vite }),
    'index.html': viteIndex(name, '/src/main.js'),
    'src/style.css': BASE_CSS,
    'src/main.js': `import './style.css';

const app = document.querySelector('#app');
app.innerHTML = \`
  <h1>${esc(name).replace(/[`$\\]/g, '\\$&')}</h1>
  <p>Prototype baru (Vite). Edit <code>src/main.js</code> — perubahan tampil otomatis.</p>
  <button type="button" id="btn"${btnClass(ds)}>Klik</button>
  <p id="out"></p>
\`;

let n = 0;
app.querySelector('#btn').addEventListener('click', () => {
  n += 1;
  app.querySelector('#out').textContent = \`Diklik \${n} kali\`;
});
`,
    '.gitignore': GITIGNORE,
  };
}

function viteReactFiles(id: string, name: string, ds: boolean): Files {
  return {
    'package.json': packageJson(
      id,
      { react: VERSIONS.react, 'react-dom': VERSIONS.react },
      { vite: VERSIONS.vite, '@vitejs/plugin-react': VERSIONS.pluginReact },
    ),
    'vite.config.js': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`,
    'index.html': viteIndex(name, '/src/main.jsx'),
    'src/index.css': BASE_CSS,
    'src/main.jsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('app')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
    'src/App.jsx': `import { useState } from 'react';

export default function App() {
  const [n, setN] = useState(0);
  return (
    <>
      <h1>{${JSON.stringify(name)}}</h1>
      <p>
        Prototype baru (Vite + React). Edit <code>src/App.jsx</code> — perubahan tampil otomatis.
      </p>
      <button type="button"${btnClass(ds, 'className')} onClick={() => setN((x) => x + 1)}>
        Klik
      </button>
      {n > 0 && <p>Diklik {n} kali</p>}
    </>
  );
}
`,
    '.gitignore': GITIGNORE,
  };
}

/** Isi prototyper.json dan file awal untuk sebuah template. */
export function renderTemplate(
  template: TemplateName,
  { id, name, description, tags = [], html, designSystem = false }: { id: string; name: string; description?: string; tags?: string[]; html?: string; designSystem?: boolean },
): { manifest: ManifestInput; files: Files } {
  const head = { $schema: SCHEMA_URL, id, name, ...(description ? { description } : {}), ...(tags.length ? { tags } : {}) };
  if (template === 'design-system') {
    return {
      manifest: { ...head, type: 'static', static: { root: '.', index: 'index.html' }, designSystem: { source: true } },
      files: { ...designSystemTemplateFiles(name), 'AGENTS.md': agentsMd(name, template, false) },
    };
  }
  if (template === 'api-spec') {
    return {
      manifest: { ...head, type: 'static', static: { root: '.', index: 'index.html' }, apiSpec: { source: true } },
      files: { ...apiSpecTemplateFiles(name), 'AGENTS.md': agentsMd(name, template, false) },
    };
  }
  if (template === 'static') {
    const files = html !== undefined ? { 'index.html': html } : staticFiles(name, designSystem);
    return {
      manifest: { ...head, type: 'static', static: { root: '.', index: 'index.html' } },
      files: { ...files, 'AGENTS.md': agentsMd(name, template, html !== undefined) },
    };
  }
  const files = template === 'vite-react' ? viteReactFiles(id, name, designSystem) : viteVanillaFiles(id, name, designSystem);
  return {
    manifest: { ...head, type: 'command', command: { run: devRunFor('vite'), install: 'npm install' } },
    files: { ...files, 'AGENTS.md': agentsMd(name, template, false) },
  };
}

/**
 * Buat folder prototype baru dari template, tulis prototyper.json + AGENTS.md, lalu daftarkan.
 * Folder tujuan harus belum ada atau kosong. Bila gagal, folder yang baru dibuat dihapus lagi.
 */
export async function createPrototype(registry: Registry, opts: NewPrototypeOptions): Promise<NewPrototypeResult> {
  const template = opts.template ?? 'static';
  if (!isTemplate(template)) {
    throw new AppError('BAD_REQUEST', t('unknownTemplate', { template: String(template), choices: TEMPLATES.join(', ') }));
  }
  if (opts.html !== undefined && template !== 'static') {
    throw new AppError('BAD_REQUEST', t('htmlStaticOnly'));
  }
  if (opts.html !== undefined && !opts.html.trim()) throw new AppError('BAD_REQUEST', t('htmlEmpty'));
  const dsId = opts.designSystem?.trim() || undefined;
  if (dsId && template === 'design-system') throw new AppError('BAD_REQUEST', t('dsCannotUseDs'));
  if (dsId) {
    // Cek sebelum menyentuh disk agar folder tidak dibuat untuk desain sistem yang salah.
    const ds = await registry.get(dsId);
    if (!ds) throw new AppError('NOT_FOUND', t('dsNotRegistered', { id: dsId }));
    if (ds.manifest?.designSystem?.source !== true) throw new AppError('BAD_REQUEST', t('notDs', { id: dsId }));
  }

  const specId = opts.apiSpec?.trim() || undefined;
  if (specId && template === 'api-spec') throw new AppError('BAD_REQUEST', t('specCannotUseSpec'));
  if (specId) {
    const s = await registry.get(specId);
    if (!s) throw new AppError('NOT_FOUND', t('specNotRegistered', { id: specId }));
    if (s.manifest?.apiSpec?.source !== true) throw new AppError('BAD_REQUEST', t('notSpec', { id: specId }));
  }

  const id = (opts.id ?? '').trim();
  const name = opts.name?.trim() || id;
  const { manifest, files } = renderTemplate(template, {
    id,
    name,
    ...(opts.description?.trim() ? { description: opts.description.trim() } : {}),
    tags: normalizeTags(opts.tags ?? []),
    ...(opts.html !== undefined ? { html: opts.html } : {}),
    designSystem: !!dsId,
  });
  parseManifest(manifest); // validasi id/nama sebelum menyentuh disk

  const parent =
    template === 'design-system' ? (opts.dsWorkspace ?? opts.workspace)
    : template === 'api-spec' ? (opts.apiWorkspace ?? opts.workspace)
    : opts.workspace;
  const dir = path.resolve(opts.dir?.trim() ? opts.dir.trim() : path.join(parent, id));
  await registry.assertCanAdd(dir, id);

  let created = false;
  if (await isDirectory(dir)) {
    if ((await fs.readdir(dir)).length > 0) {
      throw new AppError('CONFLICT', t('folderNotEmpty', { dir }));
    }
  } else {
    await fs.mkdir(dir, { recursive: true });
    created = true;
  }

  let registered = false;
  try {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(dir, ...rel.split('/'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, 'utf8');
    }
    await writeManifest(dir, manifest);
    let prototype = await registry.add(dir);
    registered = true;
    let designSystem: UseResult | null = null;
    let agentFiles: AgentFileResult[];
    if (dsId) {
      designSystem = await useDesignSystem(registry, prototype.id, dsId, { home: registry.home });
      prototype = await registry.require(prototype.id);
      agentFiles = designSystem.agentFiles;
    } else {
      agentFiles = prototype.manifest ? await syncAgentFiles(dir, prototype.manifest, { home: registry.home }) : [];
    }
    let apiSpec: SpecUseResult | null = null;
    if (specId) {
      apiSpec = await useApiSpec(registry, prototype.id, specId, { home: registry.home });
      prototype = await registry.require(prototype.id);
      agentFiles = apiSpec.agentFiles;
    }
    const extra = [
      ...agentFiles.filter((f) => f.action === 'created' && !(f.file in files)).map((f) => f.file),
      ...(designSystem?.files.filter((f) => f.action === 'created').map((f) => f.file) ?? []),
      ...(apiSpec?.action === 'created' ? [apiSpec.file] : []),
    ];
    return { prototype, template, files: [...new Set(['prototyper.json', ...Object.keys(files), ...extra])].sort(), agentFiles, designSystem, apiSpec };
  } catch (err) {
    if (created) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    if (registered) await registry.remove(id).catch(() => undefined);
    throw err;
  }
}
