// Halaman dokumentasi API Spec. Spec dibaca dari server Prototyper sebagai JSON
// (/__prototyper/api-spec.json); halaman dimuat ulang otomatis saat openapi.yaml berubah.
const ID = navigator.language?.toLowerCase().startsWith('id');
const L = ID
  ? { params: 'Parameter', body: 'Body permintaan', responses: 'Respons', example: 'Contoh', required: 'wajib', schemas: 'Skema', other: 'Lainnya',
      none: 'Belum ada endpoint. Tambahkan di openapi.yaml.', noServer: 'Spec tidak bisa dimuat. Buka halaman ini lewat Prototyper (prototyper start <id>).',
      name: 'Nama', in: 'Di', type: 'Tipe', desc: 'Keterangan', deprecated: 'usang' }
  : { params: 'Parameters', body: 'Request body', responses: 'Responses', example: 'Example', required: 'required', schemas: 'Schemas', other: 'Other',
      none: 'No endpoints yet. Add them to openapi.yaml.', noServer: 'The spec could not be loaded. Open this page through Prototyper (prototyper start <id>).',
      name: 'Name', in: 'In', type: 'Type', desc: 'Description', deprecated: 'deprecated' };
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let spec = {};

/** Ikuti $ref lokal (#/components/...). */
function deref(o) {
  let seen = 0;
  while (o && typeof o.$ref === 'string' && o.$ref.startsWith('#/') && seen++ < 20) {
    o = o.$ref.slice(2).split('/').reduce((x, k) => x?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
  }
  return o ?? {};
}
const refName = (o) => (o && typeof o.$ref === 'string' ? o.$ref.split('/').pop() : null);

function typeLabel(s) {
  const name = refName(s);
  if (name) return '<a class="type" href="#schema-' + esc(name) + '">' + esc(name) + '</a>';
  s = s ?? {};
  if (s.type === 'array') return 'array&lt;' + typeLabel(s.items) + '&gt;';
  for (const k of ['oneOf', 'anyOf']) if (Array.isArray(s[k])) return s[k].map(typeLabel).join(' | ');
  const t = Array.isArray(s.type) ? s.type.join(' | ') : s.type ?? (s.properties || s.allOf ? 'object' : 'any');
  return '<span class="type">' + esc(t) + (s.format ? ' <span class="muted">(' + esc(s.format) + ')</span>' : '') + '</span>';
}

/** Gabungkan allOf menjadi satu objek (properti + required). */
function flatten(s, depth = 0) {
  s = deref(s);
  if (!Array.isArray(s.allOf) || depth > 5) return s;
  const out = { type: 'object', properties: {}, required: [] };
  for (const part of s.allOf) {
    const p = flatten(part, depth + 1);
    Object.assign(out.properties, p.properties ?? {});
    out.required.push(...(p.required ?? []));
  }
  return out;
}

function schemaHtml(s, depth = 0) {
  const raw = s;
  s = flatten(s);
  if (s.type === 'array' && depth < 4) {
    const item = flatten(s.items);
    return '<div>' + typeLabel(raw) + '</div>' + (item.properties && !refName(s.items) ? '<div class="nested">' + schemaHtml(s.items, depth + 1) + '</div>' : '');
  }
  if (!s.properties) {
    return '<div>' + typeLabel(raw) + (s.enum ? ' <span class="enum">' + s.enum.map(esc).join(' · ') + '</span>' : '') + '</div>';
  }
  const req = new Set(s.required ?? []);
  const rows = Object.entries(s.properties).map(([k, v]) => {
    const d = flatten(v);
    const inner = !refName(v) && depth < 4 && (d.properties || (d.type === 'array' && flatten(d.items).properties && !refName(d.items)))
      ? '<div class="nested">' + schemaHtml(v, depth + 1) + '</div>' : '';
    const enumTxt = d.enum ? '<div class="enum">' + d.enum.map(esc).join(' · ') + '</div>' : '';
    return '<tr><td class="name">' + esc(k) + (req.has(k) ? ' <span class="req" title="' + L.required + '">*</span>' : '') + '</td><td>' + typeLabel(v) + enumTxt + inner + '</td><td>' + esc(d.description ?? '') + '</td></tr>';
  });
  return (refName(raw) && depth === 0 ? '<div>' + typeLabel(raw) + '</div>' : '') + '<table><tr><th>' + L.name + '</th><th>' + L.type + '</th><th>' + L.desc + '</th></tr>' + rows.join('') + '</table>';
}

function exampleOf(media) {
  if (!media) return undefined;
  if (media.example !== undefined) return media.example;
  const ex = media.examples && Object.values(media.examples)[0];
  if (ex) return deref(ex).value;
  return deref(media.schema).example;
}

function contentHtml(content) {
  const [type, media] = Object.entries(content ?? {})[0] ?? [];
  if (!media) return '';
  const ex = exampleOf(media);
  return '<div class="muted">' + esc(type) + '</div>' + (media.schema ? schemaHtml(media.schema) : '') +
    (ex !== undefined ? '<h4>' + L.example + '</h4><pre>' + esc(JSON.stringify(ex, null, 2)) + '</pre>' : '');
}

const opAnchor = (op, method, path) => 'op-' + (op.operationId ?? method + path.replace(/[^a-z0-9]+/gi, '-'));

function opHtml(path, method, op, shared) {
  const params = [...(shared ?? []), ...(op.parameters ?? [])].map(deref);
  const paramRows = params.map((p) => '<tr><td class="name">' + esc(p.name) + (p.required ? ' <span class="req">*</span>' : '') + '</td><td>' + esc(p.in) + '</td><td>' + typeLabel(p.schema) + '</td><td>' + esc(p.description ?? '') + '</td></tr>').join('');
  const body = op.requestBody ? deref(op.requestBody) : null;
  const responses = Object.entries(op.responses ?? {}).map(([code, r]) => {
    r = deref(r);
    return '<div class="resp"><span class="code">' + esc(code) + '</span> ' + esc(r.description ?? '') + contentHtml(r.content) + '</div>';
  }).join('');
  return '<section class="op' + (op.deprecated ? ' deprecated' : '') + '" id="' + esc(opAnchor(op, method, path)) + '">' +
    '<div class="op-head"><span class="m ' + method + '">' + method.toUpperCase() + '</span><code>' + esc(path) + '</code><strong>' + esc(op.summary ?? '') + '</strong>' +
    (op.deprecated ? '<span class="muted">(' + L.deprecated + ')</span>' : '') + (op.operationId ? '<code class="op-id muted">' + esc(op.operationId) + '</code>' : '') + '</div>' +
    (op.description ? '<p>' + esc(op.description) + '</p>' : '') +
    (paramRows ? '<h4>' + L.params + '</h4><table><tr><th>' + L.name + '</th><th>' + L.in + '</th><th>' + L.type + '</th><th>' + L.desc + '</th></tr>' + paramRows + '</table>' : '') +
    (body ? '<h4>' + L.body + (body.required ? ' <span class="req">*</span>' : '') + '</h4>' + contentHtml(body.content) : '') +
    (responses ? '<h4>' + L.responses + '</h4>' + responses : '') +
    '</section>';
}

function render() {
  const info = spec.info ?? {};
  document.title = (info.title ?? 'API') + ' — API';
  const groups = new Map((spec.tags ?? []).map((t) => [t.name, { tag: t, ops: [] }]));
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item?.[method];
      if (!op) continue;
      const tag = op.tags?.[0] ?? L.other;
      if (!groups.has(tag)) groups.set(tag, { tag: { name: tag }, ops: [] });
      groups.get(tag).ops.push({ path, method, op, shared: item.parameters });
    }
  }
  const used = [...groups.values()].filter((g) => g.ops.length);
  const schemas = Object.keys(spec.components?.schemas ?? {});
  document.querySelector('#nav').innerHTML = used.map((g) => '<h2>' + esc(g.tag.name) + '</h2>' +
    g.ops.map((o) => '<a href="#' + esc(opAnchor(o.op, o.method, o.path)) + '"><span class="m ' + o.method + '">' + o.method.toUpperCase() + '</span>' + esc(o.path) + '</a>').join('')).join('') +
    (schemas.length ? '<h2>' + L.schemas + '</h2>' + schemas.map((n) => '<a href="#schema-' + esc(n) + '">' + esc(n) + '</a>').join('') : '');
  document.querySelector('#doc').innerHTML =
    '<h1>' + esc(info.title ?? 'API') + '</h1><p class="muted">OpenAPI ' + esc(spec.openapi ?? '?') + (info.version ? ' · v' + esc(info.version) : '') +
    (spec.servers?.length ? ' · ' + spec.servers.map((s) => '<code>' + esc(s.url) + '</code>').join(', ') : '') + '</p>' +
    (info.description ? '<p>' + esc(info.description).replace(/\n/g, '<br>') + '</p>' : '') +
    (used.length ? '' : '<p class="muted">' + L.none + '</p>') +
    used.map((g) => '<h2 class="tag">' + esc(g.tag.name) + '</h2>' + (g.tag.description ? '<p class="muted">' + esc(g.tag.description) + '</p>' : '') +
      g.ops.map((o) => opHtml(o.path, o.method, o.op, o.shared)).join('')).join('') +
    (schemas.length ? '<h2 class="tag">' + L.schemas + '</h2>' + schemas.map((n) => '<section class="op" id="schema-' + esc(n) + '"><div class="op-head"><code>' + esc(n) + '</code></div>' + schemaHtml(spec.components.schemas[n]) + '</section>').join('') : '');
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
}

try {
  const res = await fetch('/__prototyper/api-spec.json', { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? L.noServer);
  spec = body;
  render();
} catch (err) {
  document.querySelector('#doc').innerHTML = '<div class="error">' + esc(err.message || L.noServer) + '</div>';
}
