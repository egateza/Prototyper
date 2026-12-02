// Renderer Markdown kecil untuk teks komentar & balasan (agent seperti Claude menulis GFM).
// Aman: seluruh teks di-escape dulu, HTML mentah tidak pernah dirender, dan tautan hanya http(s).
// Yang didukung: paragraf (baris baru = <br>), judul, daftar (- * + / 1.), kutipan, garis,
// blok kode ```, tabel GFM, `kode`, **tebal**, *miring*, ~~coret~~, [teks](https://…), dan mention
// project `@id` (hanya id yang dikenali resolver; lihat setMentionResolver).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Sama dengan MENTION_RE di src/core/mentions.ts: bukan email (a@b) / path (x/@y). */
const MENTION = /(^|[^\w@/.-])@([a-z0-9][a-z0-9-]{1,62})(?![\w-])/g;
/** id → { name, kind } | null. Diisi Web UI (daftar prototype); tanpa resolver, @id tetap teks biasa. */
let mentionResolver = null;
export function setMentionResolver(fn) { mentionResolver = typeof fn === 'function' ? fn : null; }

/** Format dalam satu baris. Kode inline diamankan dulu agar isinya tidak ikut diformat. */
export function renderInline(text) {
  const keep = [];
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`;
  let s = String(text).replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, code) => hold(`<code>${esc(code.trim())}</code>`));
  s = esc(s);
  // [teks](url): hanya http(s) dan path relatif/anchor; javascript: dll. dibiarkan sebagai teks.
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const raw = url.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|\/|#)/i.test(raw)) return m;
    return hold(`<a href="${esc(raw)}" target="_blank" rel="noopener">${label}</a>`);
  });
  if (mentionResolver) {
    s = s.replace(MENTION, (m, pre, id) => {
      const r = mentionResolver(id);
      if (!r) return m;
      const kind = r.kind ? ` data-kind="${esc(r.kind)}"` : '';
      return `${pre}${hold(`<a class="mention" href="#${esc(id)}" title="${esc(r.name ?? id)}"${kind}>@${esc(id)}</a>`)}`;
    });
  }
  s = s
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([\s\S]*?\S)__(?![\w])/g, '<strong>$1</strong>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?![\w])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}

/** Pecah baris tabel menjadi sel; `\|` adalah karakter | di dalam sel. */
function cells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

const isTableRow = (line) => line.includes('|') && line.trim() !== '';

/** Markdown → HTML. Tanpa baris baru di antara blok agar aman untuk `white-space: pre-wrap`. */
export function renderMarkdown(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(renderInline).join('<br>')}</p>`);
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      flush();
      const body = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : ''));
      const td = (tag, c, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${renderInline(c)}</${tag}>`;
      const rows = [];
      for (i += 2; i < lines.length && isTableRow(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      out.push(`<div class="md-table"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${head.map((_, k) => td('td', r[k] ?? '', k)).join('')}</tr>`)
        .join('')}</tbody></table></div>`);
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      flush();
      out.push(`<p class="md-h md-h${h[1].length}">${renderInline(h[2])}</p>`);
      continue;
    }
    if (HR.test(line)) {
      flush();
      out.push('<hr>');
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const body = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].match(QUOTE)[1]);
      i--;
      out.push(`<blockquote>${renderMarkdown(body.join('\n'))}</blockquote>`);
      continue;
    }
    const li = line.match(LIST);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const items = [];
      for (; i < lines.length; i++) {
        const m = lines[i].match(LIST);
        if (m && /\d/.test(m[2]) === ordered) {
          const depth = Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
          items.push({ depth, text: m[3] });
        } else if (items.length && /^\s{2,}\S/.test(lines[i]) && !LIST.test(lines[i])) {
          items[items.length - 1].text += `\n${lines[i].trim()}`; // lanjutan item
        } else break;
      }
      i--;
      const tag = ordered ? 'ol' : 'ul';
      const start = ordered ? Number.parseInt(li[2], 10) : 1;
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${items
        .map((x) => `<li${x.depth ? ` class="md-d${x.depth}"` : ''}>${x.text.split('\n').map(renderInline).join('<br>')}</li>`)
        .join('')}</${tag}>`);
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line.trim());
  }
  flush();
  return out.join('');
}

/** Ringkasan satu baris tanpa sintaks Markdown (pratinjau komentar yang dilipat). */
export function markdownToPlain(src) {
  return String(src ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/gm, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d{1,3}[.)])\s+/gm, '')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/^[ \t]*\||\|[ \t]*$/gm, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}
