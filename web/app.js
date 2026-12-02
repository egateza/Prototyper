// Web UI Prototyper — layout Workspace: sidebar daftar + detail, pratinjau, dan log live.
import { FALLBACK_LOCALE, LOCALES, LOCALE_INFO, SOURCE_LOCALE, applyDom, getLocale, intlTag, register, resolveLocale, setLocale, t } from './i18n.js';
import messages from './locales/app.js';
import { markdownToPlain, renderMarkdown, setMentionResolver } from './markdown.js';
import { addTags, tagSuggestions } from './tags.js';
import { LIST_PAGE, closeAllTabs, closeOtherTabs, closeTab, emptyTabs, isUnread, markSeen, openTab, pageOf, parseTabs, pruneTabs } from './cmtabs.js';
import { enhanceSelects } from './select.js';

// Kamus didaftarkan sebelum konstanta berteks di bawah dievaluasi. Bahasa berganti → halaman dimuat ulang,
// jadi konstanta seperti LABEL cukup dihitung sekali.
register(messages);
applyDom();
enhanceSelects(); // <select> di dialog → dropdown yang bisa diberi gaya (daftar bawaan OS tidak bisa)

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const ACTIVE = ['starting', 'running', 'stopping'];
const LABEL = {
  running: t('statusRunning'), starting: t('statusStarting'), stopping: t('statusStopping'), stopped: t('statusStopped'),
  crashed: t('statusCrashed'), failed: t('statusFailed'), invalid: t('statusInvalid'),
};
const svg = (d, extra = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"') =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path ${extra} d="${d}"/></svg>`;
const ICON = {
  play: svg('M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z', 'fill="currentColor"'),
  stop: svg('M7.5 5h9A2.5 2.5 0 0 1 19 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5v-9A2.5 2.5 0 0 1 7.5 5Z', 'fill="currentColor"'),
  restart: svg('M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  undo: svg('M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'),
  install: svg('M12 4v11M7 10l5 5 5-5M5 20h14'),
  trash: svg('M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3', 'fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"'),
  copy: svg('M9 9h10v11H9zM5 15V4h10', 'fill="none" stroke="currentColor" stroke-width="2"'),
  pencil: svg('M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  ext: svg('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'),
  eye: svg('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'fill="none" stroke="currentColor" stroke-width="2"'),
  eyeOff: svg('M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'),
  sun: svg('M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'),
  moon: svg('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'),
  auto: svg('M12 3a9 9 0 1 0 0 18V3Z', 'fill="currentColor"'),
  gear: svg('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z', 'fill="none" stroke="currentColor" stroke-width="1.8"'),
  spark: svg('M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z', 'fill="currentColor"'),
  pin: svg('M9 4h6l-1 6 4 4H6l4-4-1-6ZM12 14v7', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'),
  pinOff: svg('M9 4h6l-1 6 4 4H6l4-4-1-6ZM12 14v7M3 3l18 18', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'),
  desktop: svg('M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5ZM9 20h6M12 16v4', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  tablet: svg('M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM11 18h2', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  mobile: svg('M8 2.5h8a1 1 0 0 1 1 1v17a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1ZM11 18.5h2', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  home: svg('M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
  plus: svg('M12 5v14M5 12h14', 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"'),
  chev: svg('M6 9l6 6 6-6', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'),
  dots: svg('M12 5h.01M12 12h.01M12 19h.01', 'fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"'),
  list: svg('M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"'),
  pick: svg('M4 4l7 17 2.5-7.5L21 11 4 4Z', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'),
  panel: svg('M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM15 5v14', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'),
  globe: svg('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3.5 9h17M3.5 15h17M12 3c-2.5 2.6-3.5 5.6-3.5 9s1 6.4 3.5 9M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9', 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"'),
  download: svg('M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2', 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'),
  lang: svg('M4 5h8M8 3v2M10.5 5c-.8 3.6-3 6.4-6 8M6 8.5c1 1.8 2.6 3.3 4.5 4.3M13 21l4-10 4 10M14.4 17.5h5.2', 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"'),
  clip: svg('M20.5 11.5l-8.4 8.4a5 5 0 0 1-7.1-7.1l8.4-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7', 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'),
};

// Hak akses dari /api/health (lihat src/server/access.ts): `local` = komputer ini, semua operasi;
// `device` = HP terpasang pada mode LAN: komentar, agent, start/stop; `none` = perlu pairing.
// Sebelum health dimuat, ditebak dari hostname.
const LOCAL_HOST = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let ACCESS = LOCAL_HOST ? 'local' : 'device';
let LOCAL = LOCAL_HOST; // semua operasi
let EDIT = true; // alur komentar → agent → periksa hasil
document.documentElement.dataset.access = ACCESS;
const RO_TITLE = t('roTitle');
/** Aksi tombol prototype yang boleh dari HP terpasang (selaras DEVICE_WRITES di access.ts). */
const DEVICE_ACTS = new Set(['start', 'stop', 'restart', 'lan']);
function setAccess(a) {
  if (a === ACCESS) return false;
  ACCESS = a; LOCAL = a === 'local'; EDIT = a !== 'none';
  mainFor = null; // bangun ulang kerangka halaman (form komentar, panel agent)
  document.documentElement.dataset.access = a;
  return true;
}
/** Mode LAN daemon dari /api/health: `off`, `prototypes`, atau `all`. */
let daemonLan = 'off';

// ---------- API ----------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? `HTTP ${res.status}`);
    err.code = data?.error?.code;
    if (err.code === 'UNAUTHORIZED') showPairScreen(); // belum dipasangkan atau aksesnya dicabut
    err.details = data?.error?.details ?? [];
    throw err;
  }
  return data;
}
const enc = encodeURIComponent;

// ---------- State ----------
let list = [];
let loaded = false;
const ui = {
  query: '',
  filter: 'semua',
  selected: decodeURIComponent(location.hash.slice(1)) || null,
  busy: new Set(),
  shutdown: false,
  preview: readPref('prototyper:preview', 'on') === 'on',
  device: readPref('prototyper:device', 'desktop'),
  landscape: readPref('prototyper:orientation', 'portrait') === 'landscape',
  theme: readPref('prototyper:theme', 'auto'),
  style: readPref('prototyper:style', 'default') === 'carbon' ? 'carbon' : 'default',
  sidePinned: readPref('prototyper:sidebar', 'pinned') !== 'auto',
};
/** Ukuran jendela pratinjau (px CSS). Desktop = selebar panel. */
const DEVICES = {
  desktop: { label: 'Desktop' },
  tablet: { label: 'Tablet', w: 820, h: 1180 },
  mobile: { label: 'Mobile', w: 390, h: 844 },
};
if (!DEVICES[ui.device]) ui.device = 'desktop';
/** Mode Desktop pada kotak pratinjau yang lebih sempit dari DESKTOP_MIN dirender selebar DESKTOP_W lalu diperkecil. */
const DESKTOP_MIN = 1024;
const DESKTOP_W = 1280;
/** Klik ikon perangkat yang sudah aktif = putar portrait/landscape. */
function setDevice(d) {
  if (!DEVICES[d]) return;
  if (d === ui.device) {
    if (!DEVICES[d].w) return;
    setLandscape(!ui.landscape);
    // hanya ikon yang diklik yang memantul; kelas dipasang di DOM (bukan HTML) agar render ulang tidak memotongnya
    const btn = $(`#d-bar-btns [data-dev="${d}"]`);
    if (btn) {
      btn.classList.add(ui.landscape ? 'bounce-land' : 'bounce-port');
      btn.addEventListener('animationend', () => btn.classList.remove('bounce-land', 'bounce-port'), { once: true });
    }
    return;
  }
  ui.device = d; writePref('prototyper:device', d);
  setLandscape(false); // ganti perangkat selalu mulai dari portrait
}
/** Ukuran perangkat aktif sesuai orientasi; null untuk desktop. */
function deviceSize() {
  const d = DEVICES[ui.device];
  if (!d.w) return null;
  return ui.landscape ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}
function deviceBtn(k, d) {
  const on = ui.device === k;
  const land = on && d.w && ui.landscape;
  const size = d.w ? ` ${land ? `${d.h}×${d.w}` : `${d.w}×${d.h}`}` : '';
  const title = !d.w || !on ? d.label
    : t(land ? 'deviceTitleLandscape' : 'deviceTitlePortrait', { label: d.label, size });
  return `<button type="button" class="icon-btn${land ? ' land' : ''}" data-act="device" data-dev="${k}" aria-pressed="${on}" title="${title}">${ICON[k]}</button>`;
}
function setLandscape(on) {
  ui.landscape = on; writePref('prototyper:orientation', on ? 'landscape' : 'portrait'); render();
}
function readPref(k, def) { try { return localStorage.getItem(k) ?? def; } catch { return def; } }
function writePref(k, v) { try { localStorage.setItem(k, v); } catch { /* abaikan */ } }

const byId = (id) => list.find((p) => p.id === id);
/** Halaman "Yang baru" (`/#!whatsnew`); `!` tidak mungkin ada di id prototype. Tray membuka URL ini. */
const WHATSNEW = '!whatsnew';
const st = (p) => (p.valid ? p.status : 'invalid');
const isActive = (p) => p.valid && ACTIVE.includes(p.status);
const isProblem = (p) => ['crashed', 'failed', 'invalid'].includes(st(p));
/** Prototype ini adalah desain sistem (designSystem.source). */
const isDs = (p) => p.manifest?.designSystem?.source === true;
/** Prototype ini adalah API Spec (apiSpec.source). */
const isSpec = (p) => p.manifest?.apiSpec?.source === true;
/** Label jenis: desain sistem, API Spec, atau prototype biasa (sama dengan popup tray). */
const kindTag = (p) => (isDs(p) ? `<span class="kind-tag ds">${t('designSystem')}</span>`
  : isSpec(p) ? `<span class="kind-tag spec">${t('apiSpec')}</span>`
  : `<span class="kind-tag">${t('prototype')}</span>`);
/** URL yang dibuka dari browser ini: host sama dengan UI (penting di mode LAN). */
const openUrl = (p) => (p.url && p.port ? `${location.protocol}//${location.hostname}:${p.port}/` : null);
function hue(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initials(p) {
  const w = p.name.replace(/[^\p{L}\p{N} _-]/gu, '').split(/[\s_-]+/).filter(Boolean);
  return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase();
}
function uptime(p) {
  if (!p.startedAt || !isActive(p)) return null;
  const m = Math.max(0, Math.floor((Date.now() - new Date(p.startedAt).getTime()) / 60000));
  if (m < 1) return t('uptimeJustNow');
  if (m < 60) return t('uptimeMinutes', { m });
  return t('uptimeHours', { h: Math.floor(m / 60), m: m % 60 });
}
function visible() {
  const q = ui.query.trim().toLowerCase();
  return list.filter((p) => {
    if (ui.filter === 'aktif' && !isActive(p)) return false;
    if (ui.filter === 'masalah' && !isProblem(p)) return false;
    if (ui.filter === 'ds' && !isDs(p)) return false;
    if (ui.filter === 'spec' && !isSpec(p)) return false;
    return !q || [p.id, p.name, p.description, p.path, ...p.tags].join(' ').toLowerCase().includes(q);
  });
}

// ---------- Komponen ----------
const statusHtml = (p) => `<span class="status ${st(p)}" title="${LABEL[st(p)]}"><i class="dot"></i>${LABEL[st(p)]}</span>`;
const avatar = (p, cls = '') => `<span class="mono-av ${cls} ${isDs(p) ? 'ds' : isSpec(p) ? 'spec' : ''} ${isActive(p) ? '' : 'off'}" style="--h:${hue(p.id)}" ${isDs(p) ? `title="${t('designSystem')}"` : isSpec(p) ? `title="${t('apiSpec')}"` : ''}>${esc(initials(p))}</span>`;
function btn(act, p, { label, icon, cls = '', title = label, mutating = true, disabled = false, pressed }) {
  const ro = mutating && !(DEVICE_ACTS.has(act) ? EDIT : LOCAL);
  const dis = disabled || ro || ui.busy.has(p.id);
  const ap = pressed === undefined ? '' : ` aria-pressed="${pressed}"`;
  return `<button type="button" class="btn sm ${cls}" data-act="${act}" data-id="${esc(p.id)}" title="${esc(ro ? RO_TITLE : title)}"${ap} ${dis ? 'disabled' : ''}>${icon}${label ? esc(label) : ''}</button>`;
}
/** Tombol akses LAN satu prototype; pada mode LAN daemon semua prototype sudah terbuka. */
function lanBtn(p) {
  if (daemonLan !== 'off') {
    return btn('lan', p, { label: 'LAN', icon: ICON.globe, cls: 'ghost lan-btn', pressed: true, disabled: true, mutating: false,
      title: t('lanAllOpenTitle') });
  }
  const on = !!p.lanExposed;
  const restart = isActive(p) ? t('lanRestartNote') : '';
  return btn('lan', p, { label: 'LAN', icon: ICON.globe, cls: `ghost lan-btn${on ? ' on' : ''}`, pressed: on, disabled: !p.valid,
    title: on ? t('lanOpenTitle', { restart }) : t('lanClosedTitle', { restart }) });
}
function actionsHtml(p) {
  const b = ui.busy.has(p.id);
  const out = [];
  if (isActive(p)) {
    out.push(btn('restart', p, { label: t('restart'), icon: ICON.restart }));
    out.push(btn('stop', p, { label: t('stop'), icon: ICON.stop }));
  } else {
    out.push(btn('start', p, { label: b ? t('processing') : t('start'), icon: ICON.play, cls: 'primary', disabled: !p.valid }));
  }
  if (p.type === 'command' && p.manifest?.command?.install) {
    out.push(btn('install', p, { label: 'Install', icon: ICON.install, cls: 'ghost', title: t('installTitle', { cmd: p.manifest.command.install }), disabled: isActive(p) }));
  }
  out.push(lanBtn(p));
  out.push(btn('remove', p, { label: '', icon: ICON.trash, cls: 'ghost danger', title: t('removeFromList') }));
  return out.join('');
}
function jsonHtml(obj) {
  return esc(JSON.stringify(obj, null, 2))
    .replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)/g, '<span class="k">$1</span>$2')
    .replace(/(:\s*)(&quot;.*?&quot;)/g, '$1<span class="s">$2</span>')
    .replace(/(:\s*)(true|false|null|-?\d+(?:\.\d+)?)/g, '$1<span class="n">$2</span>');
}
function urlsHtml(p) {
  const u = openUrl(p);
  if (!u) return '<span class="muted">—</span>';
  const extra = p.lanUrls.filter((x) => !u.startsWith(x));
  return [u, ...extra].map((x) => `<span class="url"><a href="${esc(x)}" target="_blank" rel="noopener">${esc(x.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>
    <button type="button" class="icon-btn copy" data-act="copy" data-url="${esc(x)}" title="${t('copyUrl')}">${ICON.copy}</button></span>`).join('<br>');
}

// ---------- Sidebar ----------
let lastSide = '';
function renderSide() {
  const vis = visible();
  // Desain sistem dikelompokkan sendiri di atas (fondasi bersama), prototype per status di bawahnya.
  const protos = vis.filter((x) => !isDs(x) && !isSpec(x));
  const groups = [
    [t('groupDesignSystems'), vis.filter(isDs)],
    [t('groupApiSpecs'), vis.filter(isSpec)],
    [t('groupActive'), protos.filter(isActive)],
    [t('groupProblems'), protos.filter(isProblem)],
    [t('groupStopped'), protos.filter((x) => !isActive(x) && !isProblem(x))],
  ].filter(([, xs]) => xs.length);
  const empty = !loaded ? '' : list.length === 0
    ? `<div class="empty"><b>${t('sideEmptyTitle')}</b>${t('sideEmptyBody')}</div>`
    : vis.length === 0 ? `<div class="empty"><b>${t('sideNoMatchTitle')}</b>${t('sideNoMatchBody')}</div>` : '';
  const html = groups.map(([g, xs]) => `<div class="ws-group">${g} · ${xs.length}</div>${xs.map((x) => `
    <button type="button" class="ws-item" data-act="select" data-id="${esc(x.id)}" aria-current="${x.id === ui.selected}">
      ${avatar(x, 'sm')}<span class="t"><b>${esc(x.name)}</b><span>${kindTag(x)}${x.url ? `:${x.port}` : esc(x.id)}${sideDsHtml(x)}${sideSpecHtml(x)}</span></span>${x.comments?.open ? `<span class="cm-badge${x.comments.waitingUser ? ' wait' : ''}" title="${x.comments.waitingUser ? t('sideBadgeTitleWaiting', { open: x.comments.open, waiting: x.comments.waitingUser }) : t('sideBadgeTitle', { open: x.comments.open })}">${x.comments.open}</span>` : ''}${statusHtml(x)}
    </button>`).join('')}`).join('') + empty;
  const home = loaded && list.length ? `<button type="button" class="ws-item ws-home" data-act="select" data-id="" aria-current="${!ui.selected}">
      <span class="home-ic">${ICON.home}</span><span class="t"><b>${t('home')}</b><span>${t('homeSub')}</span></span>${totalWaitingUser() ? `<span class="cm-badge wait" title="${t('waitingYouTitle')}">${totalWaitingUser()}</span>` : ''}
    </button>` : '';
  const fullHtml = home + html;
  if (fullHtml !== lastSide) { $('#side-list').innerHTML = fullHtml; lastSide = fullHtml; }
  for (const b of $$('#filter button')) b.setAttribute('aria-pressed', String(b.dataset.f === ui.filter));
}

/** Penanda desain sistem di item sidebar: jumlah pemakai, desain sistem yang dipakai, atau milik sendiri. */
function sideDsHtml(p) {
  const d = p.manifest?.designSystem;
  if (!d) return '';
  if (d.source) {
    const info = ds.list?.find((x) => x.id === p.id);
    if (!info) return '';
    const stale = info.consumers.filter((c) => c.outdated).length;
    return ` · ${t('dsConsumers', { n: info.consumers.length })}${stale ? `<span class="ds-mark stale" title="${t('dsStaleTitle', { n: stale })}">●</span>` : ''}`;
  }
  if (d.use) {
    const c = ds.list?.find((x) => x.id === d.use)?.consumers.find((x) => x.id === p.id);
    return `<span class="ds-mark${c?.outdated || c?.changedHere ? ' stale' : ''}" title="${t(c?.changedHere ? 'copyChangedHereTitle' : c?.outdated ? 'dsUsesStale' : 'dsUses', { id: esc(d.use) })}">◇</span>`;
  }
  return `<span class="ds-mark" title="${t('dsOwnTitle', { paths: esc(d.local.join(', ')) })}">◆</span>`;
}

// ---------- Panel utama ----------
// Kerangka dibangun ulang hanya saat pilihan berganti, sehingga iframe pratinjau dan
// stream log tidak terputus oleh polling. Bagian lain diperbarui bila HTML-nya berubah.
let mainFor = undefined;
const last = {};
function patch(sel, html) {
  if (last[sel] === html) return;
  last[sel] = html;
  const el = $(sel);
  if (el) el.innerHTML = html;
}

function renderMain() {
  const p = byId(ui.selected);
  const key = ui.selected === WHATSNEW ? 'whatsnew' : p ? p.id : loaded ? (list.length ? 'none' : 'empty') : 'loading';
  if (key !== mainFor) {
    mainFor = key;
    for (const k of Object.keys(last)) delete last[k];
    $('#main').innerHTML = p ? skeleton(p) : placeholderMain(key);
    if (p) connectLog(p.id); else disconnectLog();
    disconnectMock(); mockv.rows = [];
    cm.id = p ? p.id : null; cm.data = null; cm.replyTo = null; cm.lastHtml = ''; cm.lastTabs = null; cm.limit = LIST_PAGE; cm.anchor = null; clearFiles();
    if (p) { applyPanel(); watchWsBody(); renderComments(); loadComments(); }
    disconnectAgentLog(); ag.state = null; ag.lastHtml = ''; ag.open = false;
    if (p && EDIT) loadAgent();
    if (key === 'none' && !ag.agents && !ag.loading) loadAgents();
  }
  if (key === 'none') return renderHome();
  if (key === 'whatsnew') return renderWhatsNew();
  if (!p) return;

  patch('#d-head', `${avatar(p)}
    <div class="grow"><h2>${esc(p.name)} ${kindTag(p)} ${p.type ? `<span class="type-tag">${p.type}</span>` : ''}</h2>
      <p class="meta">${statusHtml(p)}${uptime(p) ? `<span>· ${uptime(p)}</span>` : ''}</p>
      ${p.description ? `<p class="desc" title="${esc(p.description)}">${esc(p.description)}</p>` : ''}</div>
    <div class="actions">${actionsHtml(p)}</div>`);

  const u = openUrl(p);
  patch('#d-addr', u ? esc(u) : t('notRunning'));
  patch('#d-bar-btns', `
    ${ui.preview ? `<span class="dev-seg" role="group" aria-label="${t('windowSize')}">${Object.entries(DEVICES).map(([k, d]) =>
      deviceBtn(k, d)).join('')}</span>` : ''}
    ${u && ui.preview && EDIT && p.status === 'running' ? `<button type="button" class="pick-btn${embed.mode ? ' on' : ''}" data-act="cm-pick" title="${t('pickTitle')}" aria-pressed="${embed.mode}">${ICON.pick}<span>${embed.mode ? t('pickActive') : t('pickLabel')}</span></button>` : ''}
    ${u && p.status === 'running' ? `<button type="button" class="icon-btn" data-act="export" title="${t('exportTitle')}">${ICON.download}</button>` : ''}
    ${u && ui.preview ? `<button type="button" class="icon-btn" data-act="reload-preview" title="${t('reloadPreview')}">${ICON.restart}</button>` : ''}
    <button type="button" class="icon-btn" data-act="toggle-preview" title="${ui.preview ? t('hidePreview') : t('showPreview')}">${ui.preview ? ICON.eyeOff : ICON.eye}</button>
    ${u ? `<a class="icon-btn" href="${esc(u)}" target="_blank" rel="noopener" title="${t('openNewTab')}">${ICON.ext}</a>` : ''}`);
  patch('#d-view', viewHtml(p, u));
  const frame = $('#d-view iframe');
  if (frame !== embed.frame) { embed.frame = frame; embed.origin = null; embed.page = null; if (embed.mode) { embed.mode = false; patchBar(); } }
  const viewEl = $('#d-view');
  const live = p.status === 'running' && u && ui.preview;
  viewEl.className = `browser-view ${live ? 'live' : 'off'} ${ui.preview ? '' : 'collapsed'} dev-${ui.device}`;
  fitDevice();

  patch('#d-err', p.error ? `<div class="callout err">${esc(p.error)}</div>` : '');
  patch('#d-info', infoHtml(p));
  renderLogTabs(p);
  applySections();
}

function skeleton(p) {
  return `<div class="detail-head" id="d-head"></div>
    <div class="ws-body">
      <div class="col ws-left">
        <div class="browser">
          <div class="browser-bar"><span class="dots"><i></i><i></i><i></i></span>
            <span class="addr" id="d-addr"></span><span class="bar-btns" id="d-bar-btns"></span>
            <button type="button" class="icon-btn panel-btn" id="btn-panel-show" data-act="toggle-panel"></button></div>
          <div id="d-view"></div>
        </div>
        <div id="d-err"></div>
        <div class="ws-log sec" data-sec="log">
          <div class="log-tools sec-head">${secTitle('log', t('logTitle'))}
            <div class="seg cm-filter log-tabs" id="log-tabs" hidden><button type="button" data-logtab="log">${t('logTabProcess')}</button><button type="button" data-logtab="mock">${t('mockTab')}<span class="mock-count" id="mock-count"></span></button></div>
            <span class="live" id="log-live"><i></i>${t('live')}</span><span class="spacer"></span>
            <button type="button" class="btn sm ghost" data-act="clear-log">${t('clearView')}</button></div>
          <pre class="log" id="log" data-id="${esc(p.id)}"></pre>
          <div class="log mock-log" id="mock-log" hidden></div>
        </div>
      </div>
      <div class="col ws-right">
        <section class="cm-panel sec" data-sec="comments">
          <div class="log-tools sec-head">${secTitle('comments', t('comments'))}<span class="cm-count" id="cm-count"></span><span class="spacer"></span>
            <div class="seg cm-filter" id="cm-filter">
              <button type="button" data-f="open">${t('cmFilterOpen')}</button><button type="button" data-f="resolved">${t('cmFilterResolved')}</button><button type="button" data-f="all">${t('cmFilterAll')}</button>
            </div>
            <button type="button" class="icon-btn panel-btn" id="btn-panel-hide" data-act="toggle-panel"></button></div>
          ${EDIT ? '<div class="agent-bar" id="agent-bar" hidden></div><pre class="log agent-log" id="agent-log" hidden></pre>' : ''}
          <div class="cm-tabbar" id="cm-tabbar" hidden>
            <div class="cm-tabs" id="cm-tabs" role="tablist" aria-label="${t('cmTabsLabel')}"></div>
            <button type="button" class="cm-tab-more" id="cm-tab-more" data-act="cm-tab-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="cm-tab-menu" title="${t('cmTabMenu')}" hidden></button>
            <div class="cm-tab-menu" id="cm-tab-menu" role="menu" aria-label="${t('cmTabMenu')}" hidden></div>
          </div>
          <div class="cm-list-wrap">
            <div class="cm-list" id="cm-list" role="tabpanel"><p class="muted cm-empty">${t('loading')}</p></div>
            <div class="cm-tab-menu cm-card-menu" id="cm-card-menu" role="menu" hidden></div>
            <button type="button" class="cm-latest" id="cm-latest" data-act="cm-latest" title="${t('cmLatestTitle')}" hidden>↓ <span>${t('cmLatest')}</span></button>
          </div>
          ${EDIT ? `<form class="cm-form" id="cm-form">
            <div class="cm-anchor" id="cm-anchor" hidden><span class="cm-anchor-ic">${ICON.pick}</span><span class="cm-anchor-t"></span><button type="button" class="icon-btn" data-act="cm-clear-anchor" title="${t('cmClearAnchor')}">✕</button></div>
            <div class="cm-files" id="cm-files" hidden></div>
            <textarea id="cm-text" rows="2" placeholder="${t('cmPlaceholder')}"></textarea>
            <div class="cm-form-row">
              <button type="button" class="icon-btn" data-act="cm-attach" title="${t('cmAttachTitle')}">${ICON.clip}</button>
              <input type="file" id="cm-file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.svg" multiple hidden>
              <label class="cm-page-field" id="cm-page-field"><span>${t('page')}</span><input id="cm-page" value="${esc(cm.pages[p.id] ?? '/')}" spellcheck="false" autocomplete="off" title="${t('cmPageTitle')}"></label>
              <span class="spacer"></span>
              <button type="submit" class="btn primary sm" id="cm-send">${t('send')}</button>
            </div>
          </form>` : ''}
          <p class="muted hint">${t('cmCliHint', { cmd: `<code>prototyper comments ${esc(p.id)} --waiting agent --json</code>` })}</p>
        </section>
        <div class="col" id="d-info"></div>
      </div>
    </div>`;
}

function placeholderMain(key) {
  if (key === 'loading') return `<div class="ws-empty"><div class="empty">${t('loading')}</div></div>`;
  if (key === 'none') return homeSkeleton();
  if (key === 'whatsnew') return whatsNewSkeleton();
  return `<div class="ws-empty"><div class="empty welcome">
    <b>${t('welcomeTitle')}</b>
    <p>${t('welcomeBody')}</p>
    <pre class="json">prototyper new &lt;id&gt; [--template vite-react]\nprototyper add &lt;folder&gt;</pre>
    <div class="welcome-actions">
      <button type="button" class="btn primary" data-act="new" ${LOCAL ? '' : `disabled title="${RO_TITLE}"`}>${t('createNew')}</button>
      <button type="button" class="btn" data-act="add" ${LOCAL ? '' : `disabled title="${RO_TITLE}"`}>${t('registerFolder')}</button>
    </div>
  </div></div>`;
}

// Mode tablet/mobile: iframe diberi ukuran perangkat sebenarnya lalu diperkecil (transform)
// agar muat di panel, sehingga breakpoint CSS prototype tetap sesuai perangkat.
// Tinggi konten area kerja → --ws-h, dipakai CSS agar pratinjau mengisi tinggi layar.
let wsObs = null;
function watchWsBody() {
  const body = $('.ws-body');
  if (!body || !('ResizeObserver' in window)) return;
  wsObs?.disconnect();
  wsObs = new ResizeObserver(() => {
    const cs = getComputedStyle(body);
    const h = body.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    body.style.setProperty('--ws-h', `${Math.max(0, Math.floor(h))}px`);
  });
  wsObs.observe(body);
}

let fitObs = null;
function fitDevice() {
  const view = $('#d-view');
  if (!view) return;
  if (!fitObs && 'ResizeObserver' in window) fitObs = new ResizeObserver(() => fitDevice());
  if (fitObs && fitObs.el !== view) { fitObs.disconnect(); fitObs.observe(view); fitObs.el = view; }
  const f = view.querySelector('iframe');
  const d = DEVICES[ui.device];
  const sz = deviceSize();
  let lbl = view.querySelector('.dev-size');
  if (f && !sz && view.clientWidth && view.clientWidth < DESKTOP_MIN) {
    // Desktop di layar sempit (mis. HP): render selebar layar desktop lalu perkecil agar muat,
    // supaya prototype tetap memakai tata letak desktop, bukan media query mobile.
    const W = view.clientWidth, H = view.clientHeight;
    const s = W / DESKTOP_W;
    f.style.cssText = `inset:auto;left:0;top:0;width:${DESKTOP_W}px;height:${Math.round(H / s)}px;transform:scale(${s});transform-origin:0 0;`;
    lbl?.remove();
    return;
  }
  if (!f || !sz) {
    if (f) f.removeAttribute('style');
    lbl?.remove();
    return;
  }
  const pad = 24;
  const W = view.clientWidth, H = view.clientHeight;
  if (!W || !H) return; // tersembunyi (.collapsed): ukur ulang saat tampil lagi
  const s = Math.min(1, (W - pad * 2) / sz.w, (H - pad * 2 - 18) / sz.h);
  const left = Math.max(0, (W - sz.w * s) / 2), top = Math.max(0, (H - 18 - sz.h * s) / 2);
  f.style.cssText = `width:${sz.w}px;height:${sz.h}px;left:${left}px;top:${top}px;transform:scale(${s});`;
  if (!lbl) { lbl = document.createElement('span'); lbl.className = 'dev-size'; view.append(lbl); }
  lbl.textContent = `${d.label} ${ui.landscape ? 'landscape' : 'portrait'} · ${sz.w}×${sz.h}${s < 1 ? ` · ${Math.round(s * 100)}%` : ''}`;
}

let previewNonce = 0;
function togglePreview() {
  ui.preview = !ui.preview;
  writePref('prototyper:preview', ui.preview ? 'on' : 'off');
  if (!ui.preview && embed.mode) { embed.mode = false; sendEmbed('prototyper:mode', { on: false }); }
  render();
}
// Saat disembunyikan, iframe tetap di DOM (hanya .collapsed → display:none) supaya
// menampilkan lagi tidak memuat ulang halaman dan state prototype tidak hilang.
function viewHtml(p, u) {
  if (p.status === 'running' && u) {
    return `<iframe src="${esc(u)}" data-n="${previewNonce}" title="${t('previewFrameTitle', { name: esc(p.name) })}"></iframe>`;
  }
  const title = p.status === 'starting' ? t('viewStarting')
    : p.status === 'stopping' ? t('viewStopping')
    : isProblem(p) ? t('viewProblem') : t('viewUnavailable');
  const sub = p.valid && !isActive(p) ? (isProblem(p) ? t('viewProblemSub') : t('viewStoppedSub')) : !p.valid ? t('viewInvalidSub') : '';
  return `<div><b>${title}</b>${sub}</div>`;
}

function infoHtml(p) {
  const rows = [
    ['ID', `<code>${esc(p.id)}</code>`],
    [t('infoFolder'), `<span class="mono">${esc(p.path)}</span>
      <button type="button" class="icon-btn copy" data-act="copy" data-url="${esc(p.path)}" title="${t('copyPath')}">${ICON.copy}</button>`],
    [t('infoType'), p.type ? `<span class="type-tag">${p.type}</span>` : '—'],
    ['URL', urlsHtml(p)],
    ['Port / PID', `${p.port ?? '—'} / ${p.pid ?? '—'}`],
    [t('infoUptime'), uptime(p) ?? '—'],
    [t('infoExitCode'), p.exitCode ?? '—'],
    [t('infoInstructions'), `${p.instructions.exists
      ? `<span class="mono">${esc(p.instructions.path.split(/[\\/]/).pop())}</span> ✓`
      : `<span class="muted">${t('infoNoFile', { file: esc(p.instructions.path.split(/[\\/]/).pop()) })}</span>`}${LOCAL && p.valid
      ? ` <button type="button" class="btn sm ghost instr-sync" data-act="sync-instr" data-id="${esc(p.id)}" title="${t('syncInstrTitle')}" ${ui.busy.has(`sync:${p.id}`) ? 'disabled' : ''}>${ICON.restart}${t('syncInstr')}</button>`
      : ''}`],
    // API Spec tidak butuh desain sistem dan sebaliknya: baris disembunyikan kecuali sudah diisi (agar bisa dilepas).
    ...(!isSpec(p) || p.manifest?.designSystem ? [[t('designSystem'), dsRowHtml(p)]] : []),
    ...(!isDs(p) || p.manifest?.apiSpec ? [[t('apiSpec'), specRowHtml(p)]] : []),
    ...(p.manifest?.apiSpec ? [[t('specEndpoints'), specOpsHtml(p)]] : []),
    ...(p.manifest?.apiSpec?.use || p.manifest?.apiSpec?.source || p.manifest?.apiSpec?.local ? [[t('specProposalsRow'), specProposalsHtml(p)]] : []),
  ];
  const editBtn = LOCAL
    ? `<button type="button" class="btn sm ${p.valid ? 'ghost' : 'primary'}" data-act="edit-manifest" data-id="${esc(p.id)}">${p.valid ? t('edit') : t('fixManifest')}</button>`
    : '';
  return `<section class="sec" data-sec="detail">
      <div class="log-tools sec-head">${secTitle('detail', t('detail'))}</div>
      <dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      ${p.tags.length ? `<div class="chips">${p.tags.map((tag) => `<span class="tag">#${esc(tag)}</span>`).join('')}</div>` : ''}
      <div class="callout info">${t('forAgent', { cmd: `<code>prototyper info ${esc(p.id)} --json</code>` })}</div>
    </section>
    <section class="sec" data-sec="manifest">
      <div class="log-tools sec-head">${secTitle('manifest', 'prototyper.json')}<span class="spacer"></span>${editBtn}</div>
      ${p.manifest ? `<pre class="json">${jsonHtml(p.manifest)}</pre>` : `<p class="muted" style="margin:0">${t('manifestUnreadable')}</p>`}
    </section>`;
}

// ---------- Section panel kanan: ciutkan per section & sembunyikan seluruh panel ----------
// State disimpan global (bukan per prototype). Kelas diterapkan lewat DOM agar tidak
// mengganggu cache patch() dan form komentar yang sedang diketik.
const secTitle = (key, label) => `<h3 class="section-title"><button type="button" class="sec-toggle" data-act="sec-toggle" data-sec="${key}"><span class="sec-chev" aria-hidden="true">▾</span>${label}</button></h3>`;
function readSecs() { try { return new Set(JSON.parse(readPref('prototyper:sections', '[]'))); } catch { return new Set(); } }
ui.secCollapsed = readSecs();
ui.panelHidden = readPref('prototyper:panel', 'shown') === 'hidden';

function applySections() {
  for (const el of $$('.sec[data-sec]')) {
    const collapsed = ui.secCollapsed.has(el.dataset.sec);
    el.classList.toggle('sec-collapsed', collapsed);
    const b = el.querySelector('.sec-toggle');
    if (b) { b.setAttribute('aria-expanded', String(!collapsed)); b.title = collapsed ? t('secExpand') : t('secCollapse'); }
  }
}
function toggleSection(key) {
  if (ui.secCollapsed.has(key)) ui.secCollapsed.delete(key); else ui.secCollapsed.add(key);
  writePref('prototyper:sections', JSON.stringify([...ui.secCollapsed]));
  applySections();
  if (key === 'comments' && !ui.secCollapsed.has(key)) updateLatestBtn();
}

function setPanelHidden(hidden) {
  ui.panelHidden = hidden;
  writePref('prototyper:panel', hidden ? 'hidden' : 'shown');
  applyPanel();
}
function applyPanel() {
  const root = document.documentElement;
  if (ui.panelHidden) root.dataset.panel = 'hidden'; else delete root.dataset.panel;
  // Panel terbuka: tombol sembunyikan di kanan atas panel. Panel tersembunyi: tombol tampilkan
  // di kanan atas area kerja (ujung kanan bilah pratinjau), dengan badge jumlah komentar.
  const hide = $('#btn-panel-hide');
  if (hide && !hide.innerHTML) {
    hide.innerHTML = ICON.panel;
    hide.title = t('panelHide');
    hide.setAttribute('aria-label', hide.title);
  }
  const show = $('#btn-panel-show');
  if (!show) return;
  const label = t('panelShow');
  const c = cm.data?.counts;
  const n = c ? (c.waitingUser || c.open || 0) : 0;
  show.innerHTML = `${ICON.panel}${n ? `<span class="panel-badge${c.waitingUser ? ' wait' : ''}">${n}</span>` : ''}`;
  show.title = n ? `${label} — ${c.waitingUser ? t('cmWaitingYouCount', { n }) : t('cmOpenCount', { n })}` : label;
  show.setAttribute('aria-label', label);
}

function render() {
  if (ui.selected && ui.selected !== WHATSNEW && !byId(ui.selected) && loaded) ui.selected = null;
  const hash = ui.selected ? `#${enc(ui.selected)}` : '';
  if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname);
  renderSide();
  renderMain();
  updateFabs();
}

// ---------- Tampilan mobile (≤ 800px) ----------
// Sidebar dan panel komentar tidak ditumpuk di halaman, tetapi dibuka sebagai lembar (sheet)
// lewat tombol mengambang: ☰ = daftar prototype, 💬 = komentar & agent, ↖ = komentari elemen.
const MOBILE = matchMedia('(max-width: 800px)');
const isMobile = () => MOBILE.matches;
const sheet = () => document.documentElement.dataset.sheet ?? null;
function setSheet(name) {
  const root = document.documentElement;
  if (name === sheet()) return;
  if (name) root.dataset.sheet = name; else delete root.dataset.sheet;
  if (name === 'side' && embed.mode) togglePick();
  if (name === 'cm') requestAnimationFrame(() => { const l = $('#cm-list'); if (l) l.scrollTop = l.scrollHeight; });
  if (!name && $('.ws-side').contains(document.activeElement)) document.activeElement.blur();
  updateFabs();
}
function updateFabs() {
  const p = byId(ui.selected);
  const fcm = $('#fab-cm');
  const fpick = $('#fab-pick');
  if (!fcm) return;
  fcm.hidden = !p;
  const c = p && cm.id === p.id ? cm.data?.counts : null;
  const n = c ? (c.waitingUser || c.open || 0) : 0;
  const badge = $('#fab-cm-badge');
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('wait', !!c?.waitingUser);
  fcm.setAttribute('aria-expanded', String(sheet() === 'cm'));
  fcm.title = n ? `${t('comments')} — ${c.waitingUser ? t('waitingYouShort', { n }) : t('openShort', { n })}` : t('comments');
  fpick.hidden = !(p && EDIT && ui.preview && p.status === 'running' && embed.origin);
  fpick.setAttribute('aria-pressed', String(embed.mode));
  $('#fab-menu').setAttribute('aria-expanded', String(sheet() === 'side'));
}
$('#fab-menu').addEventListener('click', () => setSheet(sheet() === 'side' ? null : 'side'));
$('#fab-cm').addEventListener('click', () => setSheet(sheet() === 'cm' ? null : 'cm'));
$('#fab-pick').addEventListener('click', () => {
  setSheet(null);
  togglePick();
  updateFabs();
});
$('#m-backdrop').addEventListener('click', () => setSheet(null));
MOBILE.addEventListener('change', () => setSheet(null));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheet() && !$('dialog[open]')) setSheet(null);
});

// ---------- Log (SSE) ----------
let es = null;
function disconnectLog() { es?.close(); es = null; }
function connectLog(id) {
  disconnectLog();
  const pre = $('#log');
  const src = new EventSource(`/api/prototypes/${enc(id)}/logs/stream?tail=300`);
  es = src;
  // EventSource menyambung ulang sendiri; server mengirim ulang tail, jadi kosongkan dulu.
  src.onopen = () => { pre.textContent = ''; $('#log-live')?.classList.remove('off'); };
  src.onerror = () => $('#log-live')?.classList.add('off');
  src.onmessage = (ev) => {
    const l = JSON.parse(ev.data);
    const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
    const d = new Date(l.ts);
    const ts = Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 8);
    const span = document.createElement('span');
    span.className = `ln ${l.stream}`;
    span.innerHTML = `<span class="ts">${ts}</span>`;
    span.append(l.line);
    pre.appendChild(span);
    while (pre.childNodes.length > 2000) pre.removeChild(pre.firstChild);
    if (atBottom) pre.scrollTop = pre.scrollHeight;
  };
}

// ---------- Log request mock API (SSE) ----------
// Prototype static yang punya spec melayani mock di <basePath>/… (src/core/apimock.ts); daemon
// mencatat setiap request. Tab "Mock API" di samping log proses menampilkannya.
const mockv = { es: null, esFor: null, tab: readPref('prototyper:log-tab', 'log') === 'mock' ? 'mock' : 'log', rows: [] };
function mockBase(p) {
  const a = p?.manifest?.apiSpec;
  if (!a || p.type !== 'static' || a.mock === false) return null;
  return ((typeof a.mock === 'object' && a.mock.basePath) || '/__api').replace(/\/+$/, '');
}
function disconnectMock() { mockv.es?.close(); mockv.es = null; mockv.esFor = null; }
function connectMock(id) {
  disconnectMock();
  const src = new EventSource(`/api/prototypes/${enc(id)}/mock/stream?tail=200`);
  mockv.es = src; mockv.esFor = id;
  src.onopen = () => { mockv.rows = []; renderMockLog(); };
  src.onmessage = (ev) => {
    const e = JSON.parse(ev.data);
    if (e.clear) mockv.rows = [];
    else { mockv.rows.push(e); if (mockv.rows.length > 500) mockv.rows.splice(0, mockv.rows.length - 500); }
    renderMockLog();
  };
}
function setLogTab(tab) {
  mockv.tab = tab;
  writePref('prototyper:log-tab', tab);
  renderLogTabs(byId(ui.selected));
}
/** Tampilkan tab Log | Mock API bila prototype punya mock; sambungkan aliran request mock. */
function renderLogTabs(p) {
  const base = mockBase(p);
  const tabs = $('#log-tabs');
  if (!tabs) return;
  if (!base && mockv.tab === 'mock') mockv.tab = 'log';
  tabs.hidden = !base;
  for (const b of $$('#log-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.logtab === mockv.tab));
  if (base && mockv.esFor !== p.id) connectMock(p.id);
  if (!base && mockv.es) { disconnectMock(); mockv.rows = []; }
  const showMock = mockv.tab === 'mock';
  $('#log').hidden = showMock;
  $('#mock-log').hidden = !showMock;
  $('#log-live').hidden = showMock;
  renderMockLog();
}
function renderMockLog() {
  const p = byId(ui.selected);
  const base = mockBase(p);
  const bad = mockv.rows.filter((e) => e.match !== 'ok' || e.unknown).length;
  const count = $('#mock-count');
  if (count) {
    count.textContent = mockv.rows.length ? String(mockv.rows.length) : '';
    count.classList.toggle('warn', bad > 0);
    count.title = bad ? t('mockGapsTitle', { n: bad }) : '';
  }
  const box = $('#mock-log');
  if (!box || box.hidden || !base) return;
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  const note = (e) => e.match === 'no-route' ? t('mockNoRoute') : e.match === 'no-method' ? t('mockNoMethod') : e.match === 'no-spec' ? t('mockNoSpec')
    : [e.operationId, e.example && e.example !== 'example' ? (e.example === 'schema' ? t('mockFromSchema') : `example=${e.example}`) : '', e.proposal ? t('mockFromProposal', { comment: e.proposal }) : ''].filter(Boolean).join(' · ');
  const rows = mockv.rows.map((e) => {
    const d = new Date(e.ts);
    const ts = Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 8);
    const cls = e.match !== 'ok' || e.unknown ? 'gap' : e.status >= 400 ? 'err' : '';
    const unk = e.unknown ? ` — ⚠ ${esc(t('mockUnknown', { list: [...e.unknown.params.map((x) => `?${x}`), ...e.unknown.fields].join(', ') }))}` : '';
    return `<div class="mrow ${cls}" title="${esc(e.route ?? '')}"><span class="ts">${ts}</span><b class="m">${esc(e.method)}</b><span class="st">${e.status}</span><span class="u">${esc(e.url)}</span><span class="n">${e.match !== 'ok' ? '⚠ ' : ''}${esc(note(e))}${unk}${e.warning ? ` — ⚠ ${esc(e.warning)}` : ''}</span><span class="ms">${e.ms} ms</span></div>`;
  }).join('');
  box.innerHTML = `<div class="mock-hint">${t('mockHint', { base: `<code>${esc(base)}/…</code>` })}</div>${rows || `<div class="mock-empty">${t('mockEmpty', { base: esc(base) })}</div>`}`;
  if (atBottom) box.scrollTop = box.scrollHeight;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#log-tabs button[data-logtab]');
  if (b) setLogTab(b.dataset.logtab);
});

// ---------- Polling ----------
let lastKey = '';
async function refresh(force = false) {
  try {
    const next = await api('GET', '/api/prototypes');
    if (!upd.installing) $('#offline').hidden = true;
    if (ui.shutdown) { ui.shutdown = false; $('#offline').textContent = t('offline'); }
    const key = JSON.stringify(next);
    loaded = true;
    if (force || key !== lastKey) { lastKey = key; list = next; }
    render();
    if (list.some((x) => x.manifest?.designSystem) && (force || !ds.list || ++ds.tick % 3 === 0)) loadDesignSystems().then(render);
    if (list.some((x) => x.manifest?.apiSpec) && (force || !spec.list || ++spec.tick % 3 === 0)) loadApiSpecs().then(render);
    if (cm.id && (force || ++cm.tick % 2 === 0)) loadComments();
    if (cm.id && EDIT && (force || ag.state?.running || cm.tick % 2 === 0)) loadAgent();
  } catch (err) {
    if (err?.code === 'UNAUTHORIZED') return;
    $('#offline').hidden = false;
  }
}

// ---------- Aksi ----------
async function run(act, p) {
  if (!p || ui.busy.has(p.id)) return;
  ui.busy.add(p.id);
  render();
  try {
    if (act === 'install') {
      toast(t('installRunning', { name: p.name }));
      const r = await api('POST', `/api/prototypes/${enc(p.id)}/install`);
      toast(r.ok ? t('installDone', { name: p.name }) : t('installFailed', { name: p.name, code: r.exitCode }), !r.ok);
    } else if (act === 'lan') {
      const on = !p.lanExposed;
      const v = await api('PUT', `/api/prototypes/${enc(p.id)}/lan`, { exposed: on });
      if (!on) toast(t('lanClosedToast', { name: p.name }));
      else if (v.lanUrls.length) toast(t('lanOpenToast', { name: p.name, url: v.lanUrls[0] }));
      else if (isActive(v)) toast(t('lanNoNetworkToast', { name: p.name }), true);
      else toast(t('lanOnStartToast', { name: p.name }));
    } else {
      const v = await api('POST', `/api/prototypes/${enc(p.id)}/${act}`);
      if (act === 'stop') toast(t('stoppedToast', { name: p.name }));
      else if (v.url) toast(t('runningAtToast', { name: p.name, url: openUrl(v) ?? v.url }));
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    ui.busy.delete(p.id);
    await refresh(true);
  }
}

// ---------- Sinkron petunjuk agent (AGENTS.md / CLAUDE.md) ----------
const SYNC_LABEL = {
  created: t('syncCreated'), updated: t('syncUpdated'), unchanged: t('syncUnchanged'),
  skipped: t('syncSkipped'), missing: t('syncMissing'), error: t('syncError'),
};
const describeSync = (files) => files.map((f) => `${f.file} ${SYNC_LABEL[f.action] ?? f.action}${f.error ? `: ${f.error}` : ''}`).join(', ');

async function syncInstructions(p) {
  const key = `sync:${p.id}`;
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  render();
  try {
    const r = await api('POST', `/api/prototypes/${enc(p.id)}/instructions/sync`);
    toast(`${p.name}: ${describeSync(r.agentFiles)}`, r.agentFiles.some((f) => f.action === 'error'));
  } catch (err) {
    toast(err.message, true);
  } finally {
    ui.busy.delete(key);
    await refresh(true);
  }
}

async function syncAllInstructions() {
  try {
    const { results } = await api('POST', '/api/instructions/sync');
    const changed = results.filter((r) => r.agentFiles.some((f) => f.action === 'created' || f.action === 'updated'));
    const failed = results.filter((r) => r.error || r.agentFiles.some((f) => f.action === 'error'));
    const parts = [changed.length ? t('syncAllUpdated', { ids: changed.map((r) => r.id).join(', ') }) : t('syncAllUpToDate')];
    if (failed.length) parts.push(t('syncAllFailed', { ids: failed.map((r) => r.id).join(', ') }));
    toast(t('syncAllToast', { parts: parts.join('; ') }), failed.length > 0);
  } catch (err) {
    toast(err.message, true);
  } finally {
    await refresh(true);
  }
}

/** Dialog konfirmasi; resolve true bila tombol OK ditekan. */
function confirmDialog({ title, body, ok, list, tone = 'danger' }) {
  const d = $('#dlg-confirm');
  $('#cf-title').textContent = title;
  $('#cf-body').textContent = body;
  $('#cf-ok').textContent = ok;
  $('#cf-ok').className = `btn ${tone === 'primary' ? 'primary' : 'danger-solid'}`;
  const ul = $('#cf-list');
  ul.hidden = !list?.length;
  ul.innerHTML = (list ?? []).map((x) => `<li>${esc(x)}</li>`).join('');
  d.returnValue = '';
  d.showModal();
  return new Promise((resolve) => d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }));
}

async function confirmRemove(p) {
  const yes = await confirmDialog({
    title: t('removeConfirmTitle', { name: p.name }),
    body: t('removeConfirmBody', { path: p.path }) + (isActive(p) ? t('removeConfirmRunning') : ''),
    ok: t('remove'),
  });
  if (!yes) return;
  ui.busy.add(p.id);
  try {
    await api('DELETE', `/api/prototypes/${enc(p.id)}`);
    toast(t('removedToast', { id: p.id }));
    if (ui.selected === p.id) ui.selected = null;
  } catch (err) {
    toast(err.message, true);
  } finally {
    ui.busy.delete(p.id);
    await refresh(true);
  }
}

async function confirmShutdown() {
  if (!LOCAL) return toast(RO_TITLE, true);
  const n = list.filter(isActive).length;
  const yes = await confirmDialog({
    title: t('shutdownConfirmTitle'),
    body: n ? t('shutdownConfirmBodyRunning', { n }) : t('shutdownConfirmBody'),
    ok: t('shutdownOk'),
  });
  if (!yes) return;
  try {
    await api('POST', '/api/shutdown');
    ui.shutdown = true;
    disconnectLog();
    $('#offline').textContent = t('shutdownDone');
    $('#offline').hidden = false;
  } catch (err) {
    toast(err.message, true);
  }
}

function select(id) {
  if (sheet() === 'side') setSheet(null);
  const next = id || null; // '' / null = beranda
  if (next === ui.selected) return;
  ui.selected = next;
  render();
}

document.addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  const el = e.target.closest('[data-act]');
  if (!el || !$('#ws').contains(el)) return;
  const { act, id } = el.dataset;
  const p = id ? byId(id) : null;
  switch (act) {
    case 'start': case 'stop': case 'restart': case 'install': case 'lan': return run(act, p);
    case 'remove': return p && confirmRemove(p);
    case 'select': return select(id);
    case 'copy':
      navigator.clipboard?.writeText(el.dataset.url).then(() => toast(t('copied')), () => toast(t('copyFailed'), true));
      return;
    case 'clear-log': {
      if (mockv.tab === 'mock') { mockv.rows = []; renderMockLog(); return; }
      const pre = $('#log'); if (pre) pre.textContent = ''; return;
    }
    case 'toggle-preview': return togglePreview();
    case 'reload-preview': previewNonce++; return render();
    case 'device': return setDevice(el.dataset.dev);
    case 'export': return openExport(byId(ui.selected));
    case 'edit-manifest': return p && openManifestEditor(p);
    case 'sync-instr': return p && syncInstructions(p);
    case 'ds-sync': return p && dsSync(p);
    case 'ds-use': return p && openDsDialog(p);
    case 'ds-detach': return p && dsDetach(p);
    case 'spec-sync': return p && specSync(p);
    case 'spec-sync-force': return p && syncForce(p, 'spec');
    case 'ds-sync-force': return p && syncForce(p, 'ds');
    case 'spec-use': return p && openSpecDialog(p);
    case 'spec-detach': return p && specDetach(p);
    case 'spec-docs': return p && specDocs(p);
    case 'spec-propose': return p && openProposeDialog(p, el.dataset.gap);
    case 'spec-propose-copy': return p && openProposeDialog(p, '', true);
    case 'gap-ignore': return p && ignoreGap(p, el.dataset.gap);
    case 'add': return openAdd();
    case 'new': return openNew();
    case 'agent-run': return runAgent();
    case 'agent-run-one': closeCardMenu(); return runAgent([el.dataset.cid]);
    case 'agent-stop': return stopAgent();
    case 'agent-undo': return undoAgent();
    case 'agent-list': return openAgentsDialog();
    case 'agent-log-toggle': ag.open = !ag.open; return renderAgent();
    case 'agent-resume': if (ag.fresh.has(cm.id)) ag.fresh.delete(cm.id); else ag.fresh.add(cm.id); return renderAgent();
    case 'cm-pick': return togglePick();
    case 'cm-attach': return $('#cm-file')?.click();
    case 'cm-rm-file': return removeFile(el.dataset.k);
    case 'cm-clear-anchor': return setAnchor(null);
    case 'cm-focus': return focusAnchor(el.dataset.cid);
    case 'cm-latest': return scrollToLatest();
    case 'cm-open': closeCardMenu(); return selectTab(el.dataset.cid);
    case 'cm-more': return showMoreComments();
    case 'cm-tab': if (el.closest('#cm-tab-menu')) toggleTabMenu(false); return selectTab(el.dataset.cid || null);
    case 'cm-tab-close': return closeCommentTab(el.dataset.cid);
    case 'cm-tab-menu': return toggleTabMenu();
    case 'cm-card-menu': return toggleCardMenu(el.dataset.cid);
    case 'cm-card-edit': closeCardMenu(); selectTab(el.dataset.cid); return startEdit(el.dataset.cid);
    case 'cm-tab-close-others': toggleTabMenu(false); return applyTabs(closeOtherTabs(tabsState()));
    case 'cm-tab-close-all': toggleTabMenu(false); return applyTabs(closeAllTabs(tabsState()));
    case 'sec-toggle': return toggleSection(el.dataset.sec);
    case 'toggle-panel': return isMobile() ? setSheet(null) : setPanelHidden(!ui.panelHidden);
    case 'cm-resolve': closeCardMenu(); return commentAction('resolve', el.dataset.cid);
    case 'cm-reopen': closeCardMenu(); return commentAction('reopen', el.dataset.cid);
    case 'cm-delete': closeCardMenu(); return commentAction('delete', el.dataset.cid);
    case 'cm-edit': return startEdit(el.dataset.rid ?? el.dataset.cid);
    case 'cm-delete-reply': return deleteReply(el.dataset.cid, el.dataset.rid);
    case 'cm-edit-cancel': return startEdit(null);
  }
});
$('#q').addEventListener('input', (e) => { ui.query = e.target.value; render(); });
$('#filter').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (b) { ui.filter = b.dataset.f; render(); }
});
$('#btn-add').addEventListener('click', () => openAdd());
$('#btn-new').addEventListener('click', () => openNew());
$('#btn-shutdown').addEventListener('click', () => confirmShutdown());
$('#btn-palette').addEventListener('click', () => openPalette());
$('#meta').addEventListener('click', () => select(WHATSNEW));
$('#btn-theme').addEventListener('click', () => openThemeDialog());
window.addEventListener('hashchange', () => select(decodeURIComponent(location.hash.slice(1))));

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return openPalette(); }
  if ($('dialog[open]')) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
  if (e.key === 'Escape' && typing) return document.activeElement.blur();
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); return $('#q').focus(); }
  if (e.key === '[') { e.preventDefault(); return setSidePinned(!ui.sidePinned); }
  if (e.key === ']') { e.preventDefault(); return setPanelHidden(!ui.panelHidden); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'j' || e.key === 'k') {
    // Urutan sama dengan sidebar (dikelompokkan).
    const order = $$('#side-list .ws-item').map((b) => b.dataset.id);
    if (!order.length) return;
    const i = order.indexOf(ui.selected ?? '');
    const step = e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1;
    const next = order[Math.max(0, Math.min(order.length - 1, i < 0 ? 0 : i + step))];
    e.preventDefault();
    select(next);
    $(`#side-list .ws-item[data-id="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
});

// ---------- Tema ----------
const mql = matchMedia('(prefers-color-scheme: dark)');
function setTheme(theme) {
  ui.theme = theme;
  writePref('prototyper:theme', theme);
  applyTheme();
}
/** Gaya Web UI: 'default' (bawaan) atau 'carbon' (IBM Carbon, web/carbon.css). Terpisah dari mode terang/gelap. */
function setStyle(style) {
  ui.style = style === 'carbon' ? 'carbon' : 'default';
  writePref('prototyper:style', ui.style);
  applyTheme();
}
const STYLES = ['default', 'carbon'];
const MODES = ['auto', 'light', 'dark'];
function openThemeDialog() {
  renderThemeDialog();
  const d = $('#dlg-theme');
  if (!d.open) d.showModal();
  // Fokus ke gaya terpilih (bukan tombol tutup) agar panah kiri/kanan langsung bisa mengganti gaya.
  $('#style-list input:checked')?.focus();
}
/** Kartu gaya: pratinjau mini (sidebar, kartu, tombol) dengan warna gaya itu sendiri, mengikuti mode terang/gelap yang aktif. */
function renderThemeDialog() {
  const scheme = uiScheme();
  $('#style-list').innerHTML = STYLES.map((v) => {
    const name = t(v === 'carbon' ? 'styleCarbon' : 'styleDefault');
    const sub = t(v === 'carbon' ? 'styleCarbonSub' : 'styleDefaultSub');
    return `<label class="appear-card">
      <input type="radio" name="style" value="${v}"${v === ui.style ? ' checked' : ''}>
      <span class="appear-thumb th-${v} th-${scheme}" aria-hidden="true">
        <span class="th-side"><span class="th-dot"></span><span class="th-ln"></span><span class="th-ln on"></span><span class="th-ln"></span><span class="th-btn"></span></span>
        <span class="th-main"><span class="th-ln w"></span><span class="th-card"><span class="th-ln"></span><span class="th-ln s"></span></span><span class="th-btn"></span></span>
      </span>
      <span class="appear-name"><b>${esc(name)}</b><small>${esc(sub)}</small></span>
    </label>`;
  }).join('');
  const icon = { auto: ICON.auto, light: ICON.sun, dark: ICON.moon };
  const label = { auto: t('modeAuto'), light: t('modeLight'), dark: t('modeDark') };
  $('#mode-list').innerHTML = MODES.map((v) => `<button type="button" data-mode="${v}" aria-pressed="${v === ui.theme}"${v === 'auto' ? ` title="${esc(t('modeAutoSub'))}"` : ''}>${icon[v]}<span>${esc(label[v])}</span></button>`).join('');
}
$('#style-list').addEventListener('change', (e) => {
  const i = e.target.closest('input[name="style"]');
  if (i) setStyle(i.value);
});
$('#mode-list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b || !MODES.includes(b.dataset.mode)) return;
  setTheme(b.dataset.mode);
  renderThemeDialog();
  $(`#mode-list button[data-mode="${b.dataset.mode}"]`)?.focus();
});
$$('#dlg-theme [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-theme').close()));
function applyTheme() {
  const root = document.documentElement;
  if (ui.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = ui.theme;
  if (ui.style === 'carbon') root.dataset.style = 'carbon'; else delete root.dataset.style;
  // Pratinjau di dialog Tampilan ikut mode yang berlaku (mis. sistem berganti gelap saat dialog terbuka).
  const dark = $$('#style-list .appear-thumb').length && uiScheme() === 'dark';
  $$('#style-list .appear-thumb').forEach((el) => { el.classList.toggle('th-dark', !!dark); el.classList.toggle('th-light', !dark); });
  const label = { auto: t('themeAuto'), light: t('themeLight'), dark: t('themeDark') }[ui.theme];
  const b = $('#btn-theme');
  b.innerHTML = { auto: ICON.auto, light: ICON.sun, dark: ICON.moon }[ui.theme];
  const full = ui.style === 'carbon' ? `${label} · ${t('styleCarbon')}` : label;
  b.title = full;
  b.setAttribute('aria-label', full);
}
mql.addEventListener('change', applyTheme);

// ---------- Sidebar: sematkan / sembunyi otomatis ----------
// Bila tidak disematkan, sidebar melayang di kiri: muncul saat kursor menyentuh tepi kiri
// (atau tombol tepi diklik / fokus masuk), dan tersembunyi lagi saat kursor keluar.
const side = { timer: 0 };
function setSidePinned(pinned) {
  ui.sidePinned = pinned;
  writePref('prototyper:sidebar', pinned ? 'pinned' : 'auto');
  applySide();
  if (!pinned) openSide(false);
}
function applySide() {
  const root = document.documentElement;
  if (ui.sidePinned) delete root.dataset.side; else root.dataset.side = 'auto';
  if (ui.sidePinned) $('#ws').classList.remove('side-open');
  const b = $('#btn-pin');
  const label = ui.sidePinned ? t('sidePinnedTitle') : t('sideAutoTitle');
  b.innerHTML = ui.sidePinned ? ICON.pin : ICON.pinOff;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-pressed', String(ui.sidePinned));
}
function openSide(open) {
  clearTimeout(side.timer);
  if (ui.sidePinned) return;
  const ws = $('#ws');
  if (open) return ws.classList.add('side-open');
  if (!ws.classList.contains('side-open')) return;
  ws.classList.remove('side-open');
  if ($('.ws-side').contains(document.activeElement)) document.activeElement.blur();
}
function closeSideSoon(delay = 280) {
  clearTimeout(side.timer);
  side.timer = setTimeout(() => {
    // Jangan tutup saat pengguna sedang mengetik di kotak cari.
    if (document.activeElement === $('#q')) return;
    openSide(false);
  }, delay);
}
$('#btn-pin').addEventListener('click', () => setSidePinned(!ui.sidePinned));
$('#side-edge').addEventListener('mouseenter', () => openSide(true));
$('#side-edge').addEventListener('click', () => openSide(true));
$('.ws-side').addEventListener('mouseenter', () => clearTimeout(side.timer));
$('.ws-side').addEventListener('mouseleave', () => closeSideSoon());
$('.ws-side').addEventListener('focusin', () => openSide(true));
$('.ws-side').addEventListener('focusout', (e) => { if (!$('.ws-side').contains(e.relatedTarget) && !$('.ws-side').matches(':hover')) closeSideSoon(); });
// Sentuh/klik di luar sidebar menutupnya (penting di layar sentuh, tanpa mouseleave).
document.addEventListener('pointerdown', (e) => {
  if (!ui.sidePinned && !e.target.closest('.ws-side, #side-edge, dialog')) openSide(false);
});

// ---------- Pembaruan Prototyper ----------
// GET /api/update di-cache daemon (6 jam); `refresh` memaksa memeriksa GitHub lagi.
const upd = { info: null, checking: false, installing: null };

async function loadUpdate(refresh = false) {
  if (upd.checking || upd.installing) return;
  upd.checking = true;
  if (refresh) renderUpdateDialog();
  try {
    upd.info = await api('GET', `/api/update${refresh ? '?refresh=1' : ''}`);
  } catch (err) {
    if (refresh) toast(err.message, true);
  } finally {
    upd.checking = false;
  }
  renderUpdateBar();
  renderUpdateDialog();
}

function renderUpdateBar() {
  const i = upd.info;
  const bar = $('#upd-bar');
  bar.hidden = !(i?.available || upd.installing);
  if (bar.hidden) return;
  bar.innerHTML = upd.installing
    ? `<span class="upd-dot spin"></span><span><b>${t('updInstalling', { v: esc(upd.installing) })}</b><small>${t('updRestarting')}</small></span>`
    : `<span class="upd-dot"></span><span><b>${t('updAvailable', { v: esc(i.latest) })}</b><small>${i.autoInstall && LOCAL ? t('updClickInstall') : t('updSeeHow')}</small></span>`;
}

function openUpdateDialog() {
  if (!$('#dlg-update').open) $('#dlg-update').showModal();
  renderUpdateDialog();
}

function renderUpdateDialog() {
  const dlg = $('#dlg-update');
  if (!dlg.open && !upd.checking) return;
  const i = upd.info;
  const checked = i?.checkedAt ? new Date(i.checkedAt).toLocaleString(intlTag(), { dateStyle: 'medium', timeStyle: 'short' }) : null;
  let body;
  if (upd.checking) body = `<p class="muted">${t('updChecking')}</p>`;
  else if (!i) body = `<p class="muted">${t('updNotChecked')}</p>`;
  else if (i.available) {
    body = `<p>${t('updReleased', { latest: `<b>${esc(i.latest)}</b>`, current: `<b>${esc(i.current)}</b>` })}</p>
      ${i.autoInstall
        ? `<p class="muted">${t(i.kind === 'msi' ? 'updAutoNoteMsi' : 'updAutoNote')}</p>`
        : `<div class="callout info">${esc(i.hint ?? t('updNoAuto'))}</div>`}
      ${LOCAL ? '' : `<div class="callout warn">${RO_TITLE}.</div>`}`;
  } else body = `<p>${t(i.latest ? 'updUpToDate' : 'updUpToDateNever', { current: `<b>${esc(i.current)}</b>` })}</p>`;
  const err = i?.error ? `<div class="callout err">${t('updCheckFailed', { error: esc(i.error) })}</div>` : '';
  const canInstall = i?.available && i.autoInstall && LOCAL && !upd.checking;
  $('#upd-form').innerHTML = `<h2>${t('updTitle')}</h2>${body}${err}
    ${checked ? `<p class="muted upd-checked">${t('updLastChecked', { when: esc(checked) })}${i.enabled ? '' : t('updAutoOff')}</p>` : ''}
    <div class="dlg-foot">
      ${i?.pageUrl ? `<a class="btn ghost" href="${esc(i.pageUrl)}" target="_blank" rel="noopener">${t('updReleaseNotes')}</a>` : ''}
      <span class="spacer"></span>
      <button type="button" class="btn" data-upd="check"${upd.checking ? ' disabled' : ''}>${t('updCheckAgain')}</button>
      ${canInstall ? `<button type="button" class="btn primary" data-upd="install">${t('updNow')}</button>` : `<button value="close" class="btn">${t('close')}</button>`}
    </div>`;
}

async function installUpdate() {
  if (!LOCAL) return toast(RO_TITLE, true);
  let r;
  try {
    r = await api('POST', '/api/update/install');
  } catch (err) {
    return toast(err.message, true);
  }
  $('#dlg-update').close();
  upd.installing = r.version;
  renderUpdateBar();
  disconnectLog();
  const offline = $('#offline');
  offline.textContent = t('updInstallingOffline', { v: r.version, log: r.log });
  // Tunggu daemon versi baru menyala (MSI bisa makan waktu beberapa menit).
  const deadline = Date.now() + 10 * 60_000;
  const poll = async () => {
    const h = await fetch('/api/health', { cache: 'no-store' }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (h?.version === r.version) return location.reload();
    if (Date.now() > deadline) {
      upd.installing = null;
      renderUpdateBar();
      offline.textContent = t('updTimeout', { log: r.log });
      offline.hidden = false;
      return;
    }
    if (!h) offline.hidden = false;
    setTimeout(poll, 1500);
  };
  setTimeout(poll, 2000);
}

$('#upd-bar').addEventListener('click', () => { if (!upd.installing) openUpdateDialog(); });
$('#upd-form').addEventListener('click', (e) => {
  const b = e.target.closest('[data-upd]');
  if (!b) return;
  if (b.dataset.upd === 'check') loadUpdate(true);
  else if (b.dataset.upd === 'install') installUpdate();
});

// ---------- Toast ----------
function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = `toast${err ? ' err' : ''}`;
  el.innerHTML = '<i></i>';
  el.append(msg);
  $('#toasts').appendChild(el);
  raiseToasts();
  setTimeout(() => el.remove(), err ? 7000 : 3000);
}
/**
 * Dialog modal (<dialog>.showModal) berada di top layer, di atas elemen biasa. Wadah toast adalah
 * popover; tampilkan (ulang) agar ia menjadi lapisan teratas, di atas dialog yang sedang terbuka.
 */
function raiseToasts() {
  const box = $('#toasts');
  if (typeof box.showPopover !== 'function') return; // browser lama: z-index biasa
  try {
    const open = box.matches(':popover-open');
    if (open && !document.querySelector('dialog[open]')) return;
    if (open) box.hidePopover(); // urutan top layer = urutan tampil: tampilkan ulang di atas dialog
    box.showPopover();
  } catch { /* abaikan */ }
}

// ---------- Dialog daftarkan / edit manifest ----------
// mode: 'add' (folder baru) atau 'edit' (prototype terdaftar → PUT manifest)
const add = { step: 1, mode: 'add', d: null, id: null, type: '' };

function resetAdd(mode) {
  add.mode = mode; add.d = null; add.id = null; add.type = '';
  $('#add-err').hidden = true;
}
function openAdd() {
  if (!LOCAL) return toast(RO_TITLE, true);
  resetAdd('add');
  add.step = 1;
  $('#add-title').textContent = t('addTitle');
  $('#add-sub').innerHTML = t('addSub');
  $('#add-path').value = '';
  $('#add-step1').hidden = false; $('#add-step2').hidden = true;
  $('#add-next').textContent = t('next');
  $('#dlg-add').showModal();
  $('#add-path').focus();
}
function openManifestEditor(p) {
  resetAdd('edit');
  add.id = p.id;
  add.step = 2;
  $('#add-title').textContent = p.valid ? t('editManifestTitle', { name: p.name }) : t('fixManifestTitle');
  $('#add-sub').textContent = t('editManifestSub');
  $('#add-folder').textContent = p.path;
  $('#add-type-row').hidden = true;
  $('#add-notes').innerHTML = '';
  $('#add-json').value = p.manifest ? JSON.stringify(p.manifest, null, 2) : '';
  $('#add-step1').hidden = true; $('#add-step2').hidden = false;
  $('#add-next').textContent = t('save');
  $('#dlg-add').showModal();
  if (!p.manifest) {
    // Ambil isi mentah file agar bisa diperbaiki.
    api('POST', '/api/manifest/detect', { path: p.path })
      .then((d) => {
        $('#add-json').value = d.raw ?? JSON.stringify(d.manifest, null, 2);
        if (d.error) showAddErr(d.error);
      })
      .catch((err) => showAddErr(err.message, err.details));
  }
  $('#add-json').focus();
}
function showDetect(d) {
  add.d = d;
  add.step = 2;
  $('#add-folder').textContent = d.path;
  $('#add-type-row').hidden = d.exists;
  for (const b of $$('#add-type button')) b.setAttribute('aria-pressed', String(b.dataset.val === add.type));
  $('#add-notes').innerHTML = d.notes.map((n) => `<li>${esc(n)}</li>`).join('');
  $('#add-json').value = d.raw ?? JSON.stringify(d.manifest, null, 2);
  $('#add-sub').textContent = d.exists
    ? t('detectInvalid')
    : t('detectNew');
  $('#add-step1').hidden = true; $('#add-step2').hidden = false;
  $('#add-next').textContent = t('saveAndRegister');
  $('#add-err').hidden = true;
  if (d.error) showAddErr(d.error);
  $('#add-json').focus();
}
function showAddErr(message, details = []) {
  const el = $('#add-err');
  // Bila ada daftar detail, judul ringkas saja agar pesan tidak tampil dua kali.
  el.innerHTML = esc(details.length ? t('manifestNotValid') : message)
    + (details.length ? `<ul>${details.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  el.hidden = false;
}
function done(p, msg) {
  $('#dlg-add').close();
  ui.selected = p.id;
  toast(msg);
  refresh(true);
}

$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = $('#add-next');
  next.disabled = true;
  try {
    if (add.step === 1) {
      const path = $('#add-path').value.trim();
      if (!path) { $('#add-path').focus(); return; }
      const d = await api('POST', '/api/manifest/detect', { path });
      if (d.exists && d.valid) done(await api('POST', '/api/prototypes', { path: d.path }), t('registeredToast', { id: d.manifest.id }));
      else showDetect(d);
      return;
    }
    let manifest;
    try { manifest = JSON.parse($('#add-json').value); } catch (err) { return showAddErr(t('jsonInvalid', { error: err.message })); }
    if (add.mode === 'edit') {
      done(await api('PUT', `/api/prototypes/${enc(add.id)}/manifest`, { manifest }), t('manifestSaved'));
    } else {
      done(await api('POST', '/api/prototypes', { path: add.d.path, manifest, overwrite: add.d.exists }), t('registeredToast', { id: manifest.id }));
    }
  } catch (err) {
    showAddErr(err.message, err.details);
  } finally {
    next.disabled = false;
  }
});
$('#add-type').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-val]');
  if (!b || !add.d) return;
  add.type = b.dataset.val;
  let current = {};
  try { current = JSON.parse($('#add-json').value); } catch { /* pakai default */ }
  try {
    showDetect(await api('POST', '/api/manifest/detect', {
      path: add.d.path, type: add.type || undefined, id: current.id, name: current.name,
    }));
  } catch (err) {
    showAddErr(err.message, err.details);
  }
});
$$('#dlg-add [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-add').close()));
$('#dlg-add').addEventListener('close', () => { $('#add-type-row').hidden = false; });

// ---------- Yang baru ----------
// Isi dari web/whatsnew.json (ikut terkirim bersama web/, jadi selalu cocok dengan versi daemon).
const wn = { version: null, data: null, loading: false, error: null };
const SEEN_KEY = 'prototyper:seen-version';
const wnUnseen = () => !!wn.version && readPref(SEEN_KEY, '') !== wn.version;
/** Titik di samping versi (satu-satunya pintu ke halaman ini di Web UI) sampai halaman dibuka untuk versi itu. */
const wnMark = () => $('#meta').classList.toggle('new', wnUnseen());
function wnInline(text) {
  return esc(text).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
}
function wnDate(d) {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? esc(d) : x.toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', year: 'numeric' });
}
function whatsNewSkeleton() {
  return `<div class="home whatsnew">
    <header class="home-head">
      <div><h1>${t('whatsNew')}</h1><p class="muted">${t('whatsNewSub')}</p></div>
    </header>
    <section id="wn-body"></section>
  </div>`;
}
async function loadWhatsNew() {
  wn.loading = true; wn.error = null;
  try {
    const res = await fetch('/whatsnew.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    wn.data = await res.json();
  } catch (err) {
    wn.error = err.message;
  } finally {
    wn.loading = false;
    render();
  }
}
function renderWhatsNew() {
  if (wnUnseen()) { writePref(SEEN_KEY, wn.version); wnMark(); }
  if (!wn.data && !wn.error) {
    if (!wn.loading) loadWhatsNew();
    return patch('#wn-body', `<p class="muted">${t('loading')}</p>`);
  }
  if (!wn.data) return patch('#wn-body', `<div class="callout err">${t('wnLoadFailed', { error: esc(wn.error) })}</div>`);
  const rel = Array.isArray(wn.data.releases) ? wn.data.releases : [];
  patch('#wn-body', `<div class="wn-list">${rel.map((r) => {
    const { title, items } = wnLocalized(r);
    return `<article class="wn-rel${r.version === wn.version ? ' current' : ''}">
      <div class="wn-head"><span class="wn-ver">v${esc(r.version)}</span>${r.version === wn.version ? `<span class="h-chip accent">${t('wnYourVersion')}</span>` : ''}<span class="spacer"></span><span class="muted">${r.date ? wnDate(r.date) : ''}</span></div>
      ${title ? `<h2>${esc(title)}</h2>` : ''}
      <ul>${(items ?? []).map((i) => `<li>${wnInline(i)}</li>`).join('')}</ul>
    </article>`;
  }).join('')}</div>
    ${wn.data.releasesUrl ? `<p class="muted wn-foot">${t('wnAllReleases')} <a href="${esc(wn.data.releasesUrl)}" target="_blank" rel="noopener">GitHub Releases ${ICON.ext}</a></p>` : ''}`);
}
/** Judul & isi rilis dalam bahasa aktif: `translations[bahasa]` (atau FALLBACK_LOCALE), selain itu versi sumber. */
function wnLocalized(r) {
  const loc = getLocale();
  const tr = loc === SOURCE_LOCALE ? null : (r.translations?.[loc] ?? r.translations?.[FALLBACK_LOCALE]);
  return { title: tr?.title ?? r.title, items: Array.isArray(tr?.items) ? tr.items : r.items };
}

// ---------- Beranda ----------
/** Chip desain sistem pada kartu prototype di Beranda. */
function dsChipHtml(p) {
  const d = p.manifest?.designSystem;
  if (d?.use) {
    const c = ds.list?.find((x) => x.id === d.use)?.consumers.find((x) => x.id === p.id);
    return `<span class="h-chip ${c?.outdated ? 'warn' : 'ds'}" title="${t(c?.outdated ? 'dsUsesStale' : 'dsUses', { id: esc(d.use) })}">◇ ${esc(d.use)}</span>`;
  }
  if (d?.local) return `<span class="h-chip ds" title="${t('dsOwnTitle', { paths: esc(d.local.join(', ')) })}">◆ ${t('dsOwnChip')}</span>`;
  return '';
}
/** Kartu desain sistem di Beranda: pemakai (klik untuk membuka), status sinkron, dan aksi. */
function dsCardHtml(p) {
  const info = ds.list?.find((x) => x.id === p.id);
  const users = info?.consumers ?? [];
  const stale = users.filter((c) => c.outdated);
  const u = openUrl(p);
  const act = isActive(p)
    ? btn('stop', p, { label: t('stop'), icon: ICON.stop })
    : btn('start', p, { label: ui.busy.has(p.id) ? t('processing') : t('openCatalog'), icon: ICON.play, cls: 'primary', disabled: !p.valid });
  const sync = stale.length && LOCAL
    ? `<button type="button" class="btn sm" data-act="ds-sync" data-id="${esc(p.id)}" title="${t('dsSyncCardTitle', { n: stale.length })}" ${ui.busy.has(`ds:${p.id}`) ? 'disabled' : ''}>${ICON.restart}${t('dsSyncCard', { n: stale.length })}</button>` : '';
  return `<article class="h-card ds ${isActive(p) ? 'on' : ''}" data-act="select" data-id="${esc(p.id)}" tabindex="0">
      <div class="h-card-top">${avatar(p)}<div class="t"><b>${esc(p.name)}</b><span>${kindTag(p)}${esc(p.id)}</span></div>${statusHtml(p)}</div>
      ${p.description ? `<p class="h-desc">${esc(p.description)}</p>` : ''}
      <div class="h-meta">
        ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="h-url">${esc(u.replace(/^https?:\/\//, '').replace(/\/$/, ''))} ${ICON.ext}</a>` : `<span class="muted">${info ? (users.length ? t('dsUsedBy', { n: users.length }) : t('dsUnused')) : ''}</span>`}
      </div>
      ${users.length ? `<div class="h-ds-users">${users.map((c) => `<span class="h-chip ${c.outdated ? 'warn' : 'ds'}" data-act="select" data-id="${esc(c.id)}" title="${t(c.outdated ? 'dsConsumerStale' : 'dsConsumerFresh', { name: esc(c.name) })}">${esc(c.id)}${c.outdated ? ' ●' : ''}</span>`).join('')}</div>` : ''}
      <div class="h-card-actions">${act}${sync}<span class="spacer"></span><span class="h-open">${t('openDetail')}</span></div>
    </article>`;
}

/** Chip API Spec pada kartu prototype di Beranda. */
function specChipHtml(p) {
  const a = p.manifest?.apiSpec;
  if (a?.use) {
    const c = specConsumer(p);
    return `<span class="h-chip ${c?.outdated ? 'warn' : 'spec'}" title="${t(c?.outdated ? 'specUsesStale' : 'specUses', { id: esc(a.use) })}">⇄ ${esc(a.use)}</span>`;
  }
  if (a?.local) return `<span class="h-chip spec" title="${t('specOwnTitle', { file: esc(a.local) })}">⇄ ${t('specOwnChip')}</span>`;
  return '';
}
/** Kartu API Spec di Beranda: jumlah endpoint, pemakai (klik untuk membuka), status sinkron, dan aksi. */
function specCardHtml(p) {
  const info = spec.list?.find((x) => x.id === p.id);
  const users = info?.consumers ?? [];
  const stale = users.filter((c) => c.outdated);
  const u = openUrl(p);
  const act = isActive(p)
    ? btn('stop', p, { label: t('stop'), icon: ICON.stop })
    : btn('start', p, { label: ui.busy.has(p.id) ? t('processing') : t('openDocs'), icon: ICON.play, cls: 'primary', disabled: !p.valid });
  const sync = stale.length && LOCAL
    ? `<button type="button" class="btn sm" data-act="spec-sync" data-id="${esc(p.id)}" title="${t('specSyncCardTitle', { n: stale.length })}" ${ui.busy.has(`spec:${p.id}`) ? 'disabled' : ''}>${ICON.restart}${t('dsSyncCard', { n: stale.length })}</button>` : '';
  const meta = info?.error ? `<span class="ds-stale">${esc(info.error)}</span>`
    : info ? `${t('specOpsCount', { n: info.operations })} · ${users.length ? t('dsUsedBy', { n: users.length }) : t('specUnused')}` : '';
  return `<article class="h-card spec ${isActive(p) ? 'on' : ''}" data-act="select" data-id="${esc(p.id)}" tabindex="0">
      <div class="h-card-top">${avatar(p)}<div class="t"><b>${esc(p.name)}</b><span>${kindTag(p)}${esc(p.id)}</span></div>${statusHtml(p)}</div>
      ${p.description ? `<p class="h-desc">${esc(p.description)}</p>` : ''}
      <div class="h-meta">
        ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="h-url">${esc(u.replace(/^https?:\/\//, '').replace(/\/$/, ''))} ${ICON.ext}</a>` : ''}<span class="muted">${meta}</span>
      </div>
      ${users.length ? `<div class="h-ds-users">${users.map((c) => `<span class="h-chip ${c.outdated ? 'warn' : 'spec'}" data-act="select" data-id="${esc(c.id)}" title="${t(c.outdated ? 'dsConsumerStale' : 'dsConsumerFresh', { name: esc(c.name) })}">${esc(c.id)}${c.outdated ? ' ●' : ''}</span>`).join('')}</div>` : ''}
      <div class="h-card-actions">${act}${sync}<span class="spacer"></span><span class="h-open">${t('openDetail')}</span></div>
    </article>`;
}

const sum = (f) => list.reduce((n, p) => n + (f(p) || 0), 0);
const totalWaitingUser = () => sum((p) => p.comments?.waitingUser);

function homeSkeleton() {
  return `<div class="home">
    <header class="home-head">
      <div><h1>${t('home')}</h1><p class="muted">${t('homeTitleSub')}</p></div>
      <div class="home-actions">
        <button type="button" class="btn primary" data-act="new" ${LOCAL ? '' : `disabled title="${RO_TITLE}"`}>${ICON.plus}${t('createNew')}</button>
        <button type="button" class="btn" data-act="add" ${LOCAL ? '' : `disabled title="${RO_TITLE}"`}>${t('registerFolder')}</button>
      </div>
    </header>
    <section class="home-stats" id="h-stats"></section>
    <section id="h-attn"></section>
    <section id="h-ds"></section>
    <section id="h-spec"></section>
    <section>
      <div class="log-tools"><h3 class="section-title">${t('homePrototypes')}</h3><span class="spacer"></span><span class="muted" id="h-count"></span></div>
      <div class="home-cards" id="h-cards"></div>
    </section>
    <section id="h-agents"></section>
  </div>`;
}

function renderHome() {
  const running = list.filter(isActive).length;
  const open = sum((p) => p.comments?.open);
  const waitUser = totalWaitingUser();
  const waitAgent = open - waitUser;
  const problems = list.filter(isProblem).length;
  const dss = list.filter(isDs);
  const specs = list.filter(isSpec);
  const protos = list.filter((p) => !isDs(p) && !isSpec(p));
  const stat = (n, label, cls = '', sub = '') => `<div class="h-stat ${cls}"><b>${n}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  patch('#h-stats', [
    stat(protos.length, t('statPrototypes'), '', [problems ? t('statProblems', { n: problems }) : '', dss.length ? t('statDesignSystems', { n: dss.length }) : '', specs.length ? t('statApiSpecs', { n: specs.length }) : ''].filter(Boolean).join(' · ')),
    stat(running, t('statusRunning'), running ? 'ok' : ''),
    stat(waitUser, t('waitingYou'), waitUser ? 'warn' : '', t('statWaitingYouSub')),
    stat(waitAgent, t('waitingAgent'), waitAgent ? 'accent' : '', t('statWaitingAgentSub')),
  ].join(''));

  const attn = [];
  for (const p of list) {
    const c = p.comments ?? { open: 0, waitingUser: 0 };
    if (c.waitingUser) attn.push({ p, cls: 'warn', text: t('attnWaitingYou', { n: c.waitingUser }) });
    if (c.open - c.waitingUser > 0) attn.push({ p, cls: 'accent', text: t('attnWaitingAgent', { n: c.open - c.waitingUser }) });
    if (isProblem(p)) attn.push({ p, cls: 'err', text: p.valid ? `${LABEL[st(p)]}${p.error ? ` — ${p.error}` : ''}` : t('manifestInvalid') });
    const stale = isDs(p) ? (ds.list?.find((x) => x.id === p.id)?.consumers ?? []).filter((c) => c.outdated) : [];
    if (stale.length) attn.push({ p, cls: 'accent', text: t('attnDsStale', { n: stale.length, ids: stale.map((c) => c.id).join(', ') }) });
    const specStale = isSpec(p) ? (spec.list?.find((x) => x.id === p.id)?.consumers ?? []).filter((c) => c.outdated) : [];
    if (specStale.length) attn.push({ p, cls: 'accent', text: t('attnSpecStale', { n: specStale.length, ids: specStale.map((c) => c.id).join(', ') }) });
  }
  patch('#h-attn', attn.length ? `<div class="log-tools"><h3 class="section-title">${t('attnTitle')}</h3></div>
    <div class="h-attn">${attn.map((a) => `<button type="button" class="h-attn-item ${a.cls}" data-act="select" data-id="${esc(a.p.id)}">
      ${avatar(a.p, 'sm')}<span class="t"><b>${esc(a.p.name)}</b><span>${esc(a.text)}</span></span><span class="h-go">${t('openArrow')}</span></button>`).join('')}</div>` : '');

  patch('#h-ds', dss.length ? `<div class="log-tools"><h3 class="section-title">${t('groupDesignSystems')}</h3><span class="spacer"></span>
      <span class="muted">${t('homeDsSub')}</span></div>
    <div class="home-cards">${dss.map(dsCardHtml).join('')}</div>` : '');
  patch('#h-spec', specs.length ? `<div class="log-tools"><h3 class="section-title">${t('groupApiSpecs')}</h3><span class="spacer"></span>
      <span class="muted">${t('homeSpecSub')}</span></div>
    <div class="home-cards">${specs.map(specCardHtml).join('')}</div>` : '');
  $('#h-count').textContent = t('registeredCount', { n: protos.length });
  const order = [...protos].sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || Number(isProblem(b)) - Number(isProblem(a)));
  patch('#h-cards', order.map((p) => {
    const u = openUrl(p);
    const c = p.comments ?? { open: 0, waitingUser: 0 };
    const act = isActive(p)
      ? btn('stop', p, { label: t('stop'), icon: ICON.stop })
      : btn('start', p, { label: ui.busy.has(p.id) ? t('processing') : t('start'), icon: ICON.play, cls: 'primary', disabled: !p.valid });
    return `<article class="h-card ${isActive(p) ? 'on' : ''}" data-act="select" data-id="${esc(p.id)}" tabindex="0">
      <div class="h-card-top">${avatar(p)}<div class="t"><b>${esc(p.name)}</b><span>${kindTag(p)}${esc(p.id)}${p.type ? ` · ${p.type}` : ''}</span></div>${statusHtml(p)}</div>
      ${p.description ? `<p class="h-desc">${esc(p.description)}</p>` : ''}
      <div class="h-meta">
        ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" class="h-url">${esc(u.replace(/^https?:\/\//, '').replace(/\/$/, ''))} ${ICON.ext}</a>` : `<span class="muted">${p.valid ? t('notRunning') : t('invalidLower')}</span>`}
        <span class="spacer"></span>
        ${dsChipHtml(p)}${specChipHtml(p)}
        ${c.waitingUser ? `<span class="h-chip warn" title="${t('waitingYourAnswer')}">${t('waitingYouShort', { n: c.waitingUser })}</span>` : ''}
        ${c.open - c.waitingUser > 0 ? `<span class="h-chip accent" title="${t('waitingAgent')}">${t('forAgentShort', { n: c.open - c.waitingUser })}</span>` : ''}
      </div>
      <div class="h-card-actions">${act}<span class="spacer"></span><span class="h-open">${t('openDetail')}</span></div>
    </article>`;
  }).join(''));

  const av = (ag.agents ?? []).filter((a) => a.available);
  patch('#h-agents', `<div class="log-tools"><h3 class="section-title">${t('localAgents')}</h3><span class="spacer"></span>
      <button type="button" class="btn sm ghost" data-act="agent-list">${ICON.gear}${t('manage')}</button></div>
    <div class="h-agents">${!ag.agents ? `<span class="muted">${t('agentsChecking')}</span>`
      : av.length ? av.map((a) => `<span class="h-agent">${agentLogo(a.id)}<b>${esc(a.name)}</b><small>${esc(a.version ?? '')}</small>${a.support === 'tested' ? '' : `<span class="agent-exp">${t('experimental')}</span>`}</span>`).join('')
      : `<span class="muted">${t('agentsNoneDetected')}</span>`}</div>`);
}

// ---------- Komentar ----------
// Dimuat terpisah dari polling daftar; daftar komentar di-render ulang hanya bila isinya berubah,
// sedangkan form tulis berada di luar daftar sehingga teks yang sedang diketik tidak hilang.
const cm = { id: null, data: null, filter: readPref('prototyper:cm-filter', 'open'), replyTo: null, editing: null, tabs: null, tabsFor: null, scroll: {}, lastTabs: null, cardMenu: null, limit: LIST_PAGE, tick: 0, lastHtml: '', pages: {}, files: [] };

async function loadComments() {
  const id = cm.id;
  if (!id) return;
  try {
    const d = await api('GET', `/api/prototypes/${enc(id)}/comments?status=all`);
    if (cm.id !== id) return;
    cm.data = d;
  } catch (err) {
    if (cm.id !== id) return;
    cm.data = { error: err.message, comments: [], counts: { open: 0, resolved: 0 } };
  }
  renderComments();
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const same = d.toDateString() === new Date().toDateString();
  return same ? d.toLocaleTimeString(intlTag(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(intlTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const WAIT = { user: ['user', t('waitingYou')], agent: ['agent', t('waitingAgent')] };

function questionHtml(c, r) {
  const type = r.multi ? 'checkbox' : 'radio';
  const head = `<div class="cm-q-head"><b>${esc(r.author)}</b><span class="cm-q-tag">${r.multi ? t('qPickMany') : t('qPickOne')}</span><span class="cm-meta">${fmtTime(r.createdAt)}</span></div>
    ${mdHtml(r.text)}`;
  if (r.answer || c.status !== 'open' || !EDIT) {
    const chosen = r.answer?.choices ?? [];
    return `<div class="cm-question answered" data-rid="${esc(r.id)}">${head}
      <ul class="cm-opts-done">${r.options.map((o) => `<li class="${chosen.includes(o) ? 'on' : ''}">${chosen.includes(o) ? '✓' : '○'} ${esc(o)}</li>`).join('')}</ul>
      ${r.answer ? '' : `<p class="muted cm-q-none">${c.status === 'open' ? t('qNotAnswered') : t('qUnanswered')}</p>`}
    </div>`;
  }
  const name = `q-${r.id}`;
  return `<form class="cm-question cm-q" data-cid="${esc(c.id)}" data-qid="${esc(r.id)}" data-rid="${esc(r.id)}">${head}
    <div class="cm-opts" role="${r.multi ? 'group' : 'radiogroup'}">
      ${r.options.map((o) => `<label class="cm-opt"><input type="${type}" name="${esc(name)}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}
    </div>
    <textarea rows="2" placeholder="${t('qNotePlaceholder')}"></textarea>
    <div class="cm-q-row"><span class="muted cm-q-hint"></span><span class="spacer"></span><button type="submit" class="btn primary sm" disabled>${t('send')}</button></div>
  </form>`;
}

/** URL lampiran (path relatif ".prototyper/attachments/<nama>") lewat API daemon. */
const attachmentUrl = (rel) => `/api/prototypes/${enc(cm.id)}/attachments/${enc(rel.split('/').pop())}`;
function attachmentsHtml(list) {
  if (!list?.length) return '';
  return `<div class="cm-atts">${list.map((a) => `<a href="${esc(attachmentUrl(a))}" target="_blank" rel="noopener" title="${esc(a)}"><img src="${esc(attachmentUrl(a))}" alt="${t('attachmentAlt')}" loading="lazy"></a>`).join('')}</div>`;
}
/** Teks komentar/balasan: Markdown (agent menulis GFM) dirender aman, lihat web/markdown.js. */
const mdHtml = (text) => `<div class="cm-text md">${renderMarkdown(text)}</div>`;
const textHtml = (text) => (text ? mdHtml(text) : '');

function replyHtml(c, r) {
  if (r.options) return questionHtml(c, r);
  if (r.answerTo) {
    return `<div class="cm-reply cm-answer ${r.role === 'agent' ? 'agent' : 'user'}" data-rid="${esc(r.id)}"><b>${esc(r.author)}</b><span>${t('chose')}</span>${(r.choices ?? []).map((x) => `<span class="cm-chip">${esc(x)}</span>`).join('')}<span class="cm-meta">${fmtTime(r.createdAt)}</span>${r.text ? `${mdHtml(r.text)}` : ''}</div>`;
  }
  // Balasan pengguna yang belum ditanggapi agent boleh diedit/dihapus (server juga memeriksanya).
  const changeable = EDIT && r.editable && !isWorking(c);
  const editing = changeable && cm.editing === r.id;
  const tools = changeable && !editing ? `<span class="cm-reply-tools">
      <button type="button" class="icon-btn cm-edit-btn" data-act="cm-edit" data-cid="${esc(c.id)}" data-rid="${esc(r.id)}" title="${t('editReply')}">${ICON.pencil}</button>
      <button type="button" class="icon-btn" data-act="cm-delete-reply" data-cid="${esc(c.id)}" data-rid="${esc(r.id)}" title="${t('deleteReply')}">${ICON.trash}</button>
    </span>` : '';
  const body = editing ? editFormHtml(c.id, r.id, r.text) : `${textHtml(r.text)}${editedHtml(r)}`;
  return `<div class="cm-reply ${r.role === 'agent' ? 'agent' : 'user'}" data-rid="${esc(r.id)}"><b>${r.role === 'agent' ? '<span class="cm-role-ic" aria-hidden="true">✦</span>' : ''}${esc(r.author)}</b><span class="cm-meta">${fmtTime(r.createdAt)}</span>${tools}${body}${attachmentsHtml(r.attachments)}</div>`;
}

const editedHtml = (m) => (m.editedAt ? `<span class="cm-edited" title="${t('editedAt', { when: esc(fmtTime(m.editedAt)) })}">${t('edited')}</span>` : '');
function editFormHtml(cid, rid, text) {
  return `<form class="cm-edit" data-cid="${esc(cid)}"${rid ? ` data-rid="${esc(rid)}"` : ''}>
      <textarea rows="3" aria-label="${rid ? t('replyTextLabel', { id: esc(rid) }) : t('commentTextLabel', { id: esc(cid) })}">${esc(text)}</textarea>
      <div class="cm-q-row"><span class="muted cm-q-hint">${t('editHint')}</span><span class="spacer"></span>
        <button type="button" class="btn sm ghost" data-act="cm-edit-cancel">${t('cancel')}</button>
        <button type="submit" class="btn primary sm">${t('save')}</button></div>
    </form>`;
}

// ---------- Tab percakapan komentar ----------
// Tab "Daftar" berisi ringkasan satu baris tiap komentar; membuka komentar menambah tab berisi
// percakapan lengkapnya saja, dan kotak tulis membalas komentar di tab aktif. Tab yang terbuka
// disimpan per prototype (lihat web/cmtabs.js).
const tabsKey = (id) => `prototyper:cm-tabs:${id}`;
function tabsState() {
  if (cm.tabsFor !== cm.id) {
    cm.tabsFor = cm.id;
    cm.tabs = cm.id ? parseTabs(readPref(tabsKey(cm.id), '{}')) : emptyTabs();
    cm.scroll = {};
  }
  return cm.tabs;
}
function setTabs(st) {
  if (st === cm.tabs) return;
  cm.tabs = st;
  if (cm.id) writePref(tabsKey(cm.id), JSON.stringify(st));
}
const activeTab = () => tabsState().active;
const activeComment = () => {
  const a = activeTab();
  return a ? cm.data?.comments?.find((c) => c.id === a) ?? null : null;
};
function rememberScroll() {
  const listEl = $('#cm-list');
  if (listEl) cm.scroll[activeTab() ?? ''] = listEl.scrollTop;
}

/** Pindah tab: cid = buka/aktifkan percakapan itu, null = tab Daftar. Posisi gulir tiap tab diingat. */
function selectTab(cid) {
  rememberScroll();
  setTabs(openTab(tabsState(), cid));
  cm.editing = null;
  cm.lastHtml = ''; renderComments();
  restoreTabScroll();
  if (cid && isMobile()) setSheet('cm');
  if (cid && !isMobile()) $('#cm-text')?.focus({ preventScroll: true }); // di HP jangan memunculkan keyboard
}
function closeCommentTab(cid) {
  delete cm.scroll[cid];
  applyTabs(closeTab(tabsState(), cid));
}
/** Terapkan keadaan tab hasil menutup tab (satu/lain/semua) lalu render ulang. */
function applyTabs(st) {
  rememberScroll();
  for (const k of Object.keys(cm.scroll)) if (k && !st.tabs.includes(k)) delete cm.scroll[k];
  setTabs(st);
  cm.lastHtml = ''; renderComments();
  restoreTabScroll();
}
/** Tab yang pernah dilihat kembali ke posisinya; percakapan yang baru dibuka langsung ke pesan terakhir. */
function restoreTabScroll() {
  const listEl = $('#cm-list');
  if (!listEl) return;
  const key = activeTab() ?? '';
  const y = cm.scroll[key];
  listEl.scrollTop = typeof y === 'number' ? y : key ? listEl.scrollHeight : 0;
  updateLatestBtn();
}

/** Kotak tulis mengikuti tab: di tab percakapan = balas komentar itu, di Daftar = komentar baru. */
function applyReplyTarget() {
  const cid = EDIT ? activeTab() : null;
  if (cm.replyTo === cid) return;
  cm.replyTo = cid;
  if (!$('#cm-text')) return;
  $('#cm-page-field').hidden = !!cid;
  $('#cm-send').textContent = cid ? t('reply') : t('send');
  $('#cm-text').placeholder = cid ? t('replyPlaceholder', { id: cid }) : t('cmPlaceholder');
}

function tabTitle(c) {
  const state = c.waitingFor ? WAIT[c.waitingFor][1] : c.status === 'resolved' ? t('resolved') : '';
  return `${c.id} · ${snippet(markdownToPlain(c.text || ''), 120)}${state ? ` (${state})` : ''}`;
}
function tabMark(st, c) {
  return isWorking(c) ? `<i class="cm-tab-dot working" title="${t('working')}"></i>`
    : isUnread(st, c) ? `<i class="cm-tab-dot new" title="${t('cmNewMessage')}"></i>`
    : c.waitingFor === 'user' ? `<i class="cm-tab-dot user" title="${t('waitingYou')}"></i>`
    : c.status === 'resolved' ? '<span class="cm-tab-ok" aria-hidden="true">✓</span>' : '';
}

// ---------- Dropdown tab: muncul bila tab terbuka banyak / bar tab meluber ----------
const TAB_MENU_MIN = 4; // jumlah tab percakapan mulai tombol dropdown selalu tampil
function tabMenuHtml(st, comments) {
  const byCid = new Map(comments.map((c) => [c.id, c]));
  const unread = st.tabs.filter((cid) => byCid.get(cid) && isUnread(st, byCid.get(cid))).length;
  const items = st.tabs.map((cid) => {
    const c = byCid.get(cid);
    if (!c) return '';
    const on = st.active === cid;
    return `<div class="cm-menu-row${on ? ' on' : ''}${c.status === 'resolved' ? ' resolved' : ''}"><button type="button" role="menuitemradio" aria-checked="${on}" class="cm-menu-item" data-act="cm-tab" data-cid="${esc(cid)}" title="${esc(tabTitle(c))}">${tabMark(st, c) || '<i class="cm-tab-dot none"></i>'}<code>${esc(cid)}</code><span class="cm-tab-t">${esc(snippet(markdownToPlain(c.text || ''), 60) || t('imageOnly'))}</span><span class="cm-page">${esc(c.page)}</span></button><button type="button" class="cm-tab-x" data-act="cm-tab-close" data-cid="${esc(cid)}" title="${t('closeTab')}" aria-label="${t('closeTabNamed', { id: esc(cid) })}">✕</button></div>`;
  }).join('');
  return {
    unread,
    html: `<div class="cm-menu-head">${t('cmTabsOpen', { n: st.tabs.length })}</div>
      <button type="button" role="menuitemradio" aria-checked="${!st.active}" class="cm-menu-item cm-menu-list${st.active ? '' : ' on'}" data-act="cm-tab" data-cid="">${ICON.list}<span>${t('cmTabList')}</span></button>
      ${items}
      <div class="cm-menu-sep" role="separator"></div>
      ${st.active ? `<button type="button" role="menuitem" class="cm-menu-item cm-menu-cmd" data-act="cm-tab-close-others">${t('cmCloseOtherTabs')}</button>` : ''}
      <button type="button" role="menuitem" class="cm-menu-item cm-menu-cmd" data-act="cm-tab-close-all">${t('cmCloseAllTabs')}</button>`,
  };
}
/** Tombol dropdown & isi menu mengikuti tab; dipanggil tiap render dan saat ukuran berubah. */
function updateTabMenu() {
  const bar = $('#cm-tabbar');
  const more = $('#cm-tab-more');
  const menu = $('#cm-tab-menu');
  if (!bar || !more || !menu) return;
  const st = tabsState();
  const d = cm.data;
  const tabsEl = $('#cm-tabs');
  const overflow = tabsEl.scrollWidth > tabsEl.clientWidth + 1;
  const show = !bar.hidden && !!d?.comments && (st.tabs.length >= TAB_MENU_MIN || overflow);
  more.hidden = !show;
  if (!show) { toggleTabMenu(false); return; }
  const { html, unread } = tabMenuHtml(st, d.comments);
  const btn = `<span>${st.tabs.length}</span>${ICON.chev}${unread ? '<i class="cm-tab-dot new"></i>' : ''}`;
  if (more.innerHTML !== btn) more.innerHTML = btn;
  more.title = unread ? `${t('cmTabMenu')} · ${t('cmNewMessage')}` : t('cmTabMenu');
  if (!menu.hidden && menu.dataset.html !== html) {
    const focused = document.activeElement?.closest?.('#cm-tab-menu') ? document.activeElement.dataset.cid ?? document.activeElement.dataset.act : null;
    menu.innerHTML = html; menu.dataset.html = html;
    if (focused != null) menu.querySelector(`[data-cid="${CSS.escape(focused)}"], [data-act="${CSS.escape(focused)}"]`)?.focus();
  }
}
function toggleTabMenu(open) {
  const menu = $('#cm-tab-menu');
  const more = $('#cm-tab-more');
  if (!menu || !more) return;
  const next = open ?? menu.hidden;
  if (next === !menu.hidden) return;
  menu.hidden = !next;
  more.setAttribute('aria-expanded', String(next));
  if (next) {
    menu.dataset.html = '';
    updateTabMenu();
    (menu.querySelector('.cm-menu-item.on') ?? menu.querySelector('.cm-menu-item'))?.focus();
  }
}
// ---------- Menu ⋮ di kartu komentar (tab Daftar): kerjakan, buka, edit, selesai, hapus ----------
/** Isi menu mengikuti aturan tombol di percakapan: edit/hapus hanya sebelum dikerjakan agent. */
function cardMenuHtml(c) {
  const working = isWorking(c);
  const changeable = c.editable && !working;
  const agent = c.status === 'open' && c.waitingFor === 'agent' ? pickedAgent() : null;
  const item = (act, label, icon = '', extra = '') => `<button type="button" role="menuitem" class="cm-menu-item${extra}" data-act="${act}" data-cid="${esc(c.id)}">${icon ? `<span class="cm-menu-ic">${icon}</span>` : '<span class="cm-menu-ic"></span>'}<span>${label}</span></button>`;
  return [
    agent ? `<button type="button" role="menuitem" class="cm-menu-item" data-act="agent-run-one" data-cid="${esc(c.id)}" title="${t('workOnOneTitle', { agent: esc(agent.name) })}" ${ag.state?.running ? 'disabled' : ''}><span class="cm-menu-ic">${ICON.spark}</span><span>${t('workOnIt')}</span><small>${esc(agent.name)}</small></button>` : '',
    item('cm-open', t('cmOpenInTab'), ICON.ext),
    changeable ? item('cm-card-edit', t('editComment'), ICON.pencil) : '',
    c.status === 'open' ? item('cm-resolve', t('resolve'), '✓') : item('cm-reopen', t('reopen'), ICON.undo),
    changeable ? `<div class="cm-menu-sep" role="separator"></div>${item('cm-delete', t('deleteComment'), ICON.trash, ' danger')}` : '',
  ].join('');
}
function closeCardMenu() {
  const menu = $('#cm-card-menu');
  if (!cm.cardMenu) return;
  const cid = cm.cardMenu;
  cm.cardMenu = null;
  if (menu) { menu.hidden = true; menu.innerHTML = ''; }
  $(`#cm-list .cm-kebab[data-cid="${CSS.escape(cid)}"]`)?.setAttribute('aria-expanded', 'false');
}
function toggleCardMenu(cid) {
  if (cm.cardMenu === cid) return closeCardMenu();
  closeCardMenu();
  toggleTabMenu(false);
  const c = cm.data?.comments?.find((x) => x.id === cid);
  const menu = $('#cm-card-menu');
  const btn = $(`#cm-list .cm-kebab[data-cid="${CSS.escape(cid)}"]`);
  if (!c || !menu || !btn) return;
  cm.cardMenu = cid;
  menu.innerHTML = cardMenuHtml(c);
  menu.setAttribute('aria-label', t('cmActionsFor', { id: cid }));
  menu.hidden = false;
  placeCardMenu(btn);
  menu.querySelector('.cm-menu-item:not([disabled])')?.focus();
}
/** Setelah daftar dirender ulang: menu tetap terbuka bila komentarnya masih tampil (isi diperbarui). */
function refreshCardMenu() {
  const cid = cm.cardMenu;
  if (!cid) return;
  const c = cm.data?.comments?.find((x) => x.id === cid);
  const btn = $(`#cm-list .cm-kebab[data-cid="${CSS.escape(cid)}"]`);
  const menu = $('#cm-card-menu');
  if (!c || !btn || !menu) return closeCardMenu();
  const html = cardMenuHtml(c);
  if (menu.innerHTML !== html) {
    const act = document.activeElement?.closest?.('#cm-card-menu') ? document.activeElement.dataset.act : null;
    menu.innerHTML = html;
    if (act) menu.querySelector(`[data-act="${CSS.escape(act)}"]`)?.focus();
  }
  placeCardMenu(btn);
}
function placeCardMenu(btn) {
  const menu = $('#cm-card-menu');
  btn.setAttribute('aria-expanded', 'true');
  // Rapat kanan dengan tombol ⋮, di bawahnya; naik ke atas bila tidak muat di area daftar.
  const wrap = menu.parentElement.getBoundingClientRect();
  const b = btn.getBoundingClientRect();
  const below = b.bottom - wrap.top + 4;
  const up = below + menu.offsetHeight > wrap.height && b.top - wrap.top - 4 >= menu.offsetHeight;
  menu.style.top = `${up ? b.top - wrap.top - 4 - menu.offsetHeight : below}px`;
  menu.style.right = `${Math.max(0, wrap.right - b.right)}px`;
}
// Daftar digulir: menu ikut tombolnya; ditutup bila tombolnya keluar dari area daftar.
document.addEventListener('scroll', (e) => {
  if (e.target.id !== 'cm-list' || !cm.cardMenu) return;
  const btn = $(`#cm-list .cm-kebab[data-cid="${CSS.escape(cm.cardMenu)}"]`);
  const a = btn?.getBoundingClientRect();
  const b = e.target.getBoundingClientRect();
  if (!btn || a.bottom < b.top || a.top > b.bottom) closeCardMenu(); else placeCardMenu(btn);
}, true);

// Tutup menu: klik di luar, Esc; panah atas/bawah berpindah item.
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest?.('#cm-tab-menu, #cm-tab-more')) toggleTabMenu(false);
  if (!e.target.closest?.('#cm-card-menu, .cm-kebab')) closeCardMenu();
}, true);
document.addEventListener('keydown', (e) => {
  const menu = e.target.closest?.('#cm-tab-menu, #cm-card-menu');
  if (!menu || menu.hidden) return;
  if (e.key === 'Escape' || e.key === 'Tab') {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    if (menu.id === 'cm-tab-menu') { toggleTabMenu(false); $('#cm-tab-more')?.focus(); return; }
    const cid = cm.cardMenu;
    closeCardMenu();
    $(`#cm-list .cm-kebab[data-cid="${CSS.escape(cid ?? '')}"]`)?.focus();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const all = $$('.cm-menu-item:not([disabled])', menu);
  const i = all.indexOf(e.target);
  const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
  all[j]?.focus();
});
window.addEventListener('resize', () => updateTabMenu());

function tabsHtml(st, comments) {
  if (!st.tabs.length) return '';
  const byCid = new Map(comments.map((c) => [c.id, c]));
  const listTab = `<button type="button" role="tab" class="cm-tab cm-tab-list" data-act="cm-tab" data-cid="" aria-selected="${!st.active}" tabindex="${st.active ? -1 : 0}">${ICON.list}<span>${t('cmTabList')}</span></button>`;
  return listTab + st.tabs.map((cid) => {
    const c = byCid.get(cid);
    if (!c) return '';
    const on = st.active === cid;
    const mark = tabMark(st, c);
    return `<span class="cm-tab-wrap${on ? ' on' : ''}${c.status === 'resolved' ? ' resolved' : ''}"><button type="button" role="tab" class="cm-tab" data-act="cm-tab" data-cid="${esc(cid)}" aria-selected="${on}" tabindex="${on ? 0 : -1}" title="${esc(tabTitle(c))}">${mark}<code>${esc(cid)}</code><span class="cm-tab-t">${esc(snippet(markdownToPlain(c.text || ''), 24) || t('imageOnly'))}</span></button><button type="button" class="cm-tab-x" data-act="cm-tab-close" data-cid="${esc(cid)}" title="${t('closeTab')}" aria-label="${t('closeTabNamed', { id: esc(cid) })}">✕</button></span>`;
  }).join('');
}
// Roda mouse menggulir bar tab ke samping (scrollbar-nya disembunyikan).
document.addEventListener('wheel', (e) => {
  const bar = e.target.closest?.('#cm-tabs');
  if (!bar || bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  bar.scrollLeft += e.deltaY;
}, { passive: false });
// Klik tengah / Delete menutup tab; panah kiri/kanan, Home/End berpindah tab (pola tablist).
document.addEventListener('auxclick', (e) => {
  const b = e.button === 1 && e.target.closest?.('#cm-tabs .cm-tab[data-cid]');
  if (b?.dataset.cid) { e.preventDefault(); closeCommentTab(b.dataset.cid); }
});
document.addEventListener('keydown', (e) => {
  const b = e.target.closest?.('#cm-tabs .cm-tab');
  if (!b || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Delete'].includes(e.key)) return;
  e.preventDefault();
  if (e.key === 'Delete') {
    if (b.dataset.cid) closeCommentTab(b.dataset.cid);
  } else {
    const all = $$('#cm-tabs .cm-tab');
    const i = all.indexOf(b);
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
    selectTab(all[j].dataset.cid || null);
  }
  $('#cm-tabs .cm-tab[aria-selected="true"]')?.focus();
});

const visibleComments = () => (cm.data?.comments ?? []).filter((c) => cm.filter === 'all' || c.status === cm.filter);

/** Komentar yang sedang dikerjakan agent: id-nya, atau semua yang menunggu agent bila run tanpa commentIds. */
function isWorking(c) {
  const st = ag.state;
  if (!st?.running) return false;
  const ids = st.run?.commentIds;
  return ids?.length ? ids.includes(c.id) : c.status === 'open' && c.waitingFor === 'agent';
}

const snippet = (t, n = 90) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

function collapsedSummary(c) {
  const n = c.replies.length;
  const last = c.replies[n - 1];
  const lastText = last ? (last.options ? `❓ ${last.text}` : last.answerTo ? `${t('chose')} ${(last.choices ?? []).join(', ')}` : last.text || t('imageOnly')) : '';
  return `<button type="button" class="cm-summary" data-act="cm-open" data-cid="${esc(c.id)}" title="${t('showThread')}">
      <span class="cm-sum-n">${n ? t('replyCount', { n }) : t('noReplies')}</span>
      ${last ? `<span class="cm-sum-last"><b>${esc(last.author)}:</b> ${esc(snippet(lastText))}</span>` : ''}
      <span class="cm-sum-more">${t('show')}</span>
    </button>`;
}

/** Penanda komentar usulan API (di API Spec) atau hasil usulan (di prototype peminta); klik = buka prototype lawannya. */
function proposalChipHtml(c) {
  if (c.proposal) {
    const ep = proposalEndpoint(c.proposal);
    return `<button type="button" class="cm-anchor-chip cm-prop-chip" data-act="select" data-id="${esc(c.proposal.from)}" title="${t('cmProposalFromTitle', { from: esc(c.proposal.from) })}">⇄<span>${t('cmProposalFrom', { from: esc(c.proposal.from) })}${ep ? ` · ${esc(ep)}` : ''}</span></button>`;
  }
  if (c.proposalResult) {
    const r = c.proposalResult;
    return `<button type="button" class="cm-anchor-chip cm-prop-chip" data-act="select" data-id="${esc(r.spec)}" title="${t('cmProposalResultTitle', { spec: esc(r.spec) })}">⇄<span>${t('cmProposalResult', { comment: esc(r.comment), spec: esc(r.spec) })}</span></button>`;
  }
  if (c.specChange) {
    const v = c.specChange;
    const ver = v.fromVersion || v.toVersion ? ` ${esc(v.fromVersion ?? '?')} → ${esc(v.toVersion ?? '?')}` : '';
    return `<button type="button" class="cm-anchor-chip cm-prop-chip" data-act="select" data-id="${esc(v.spec)}" title="${t('cmSpecChangeTitle', { spec: esc(v.spec), endpoints: esc(v.operations.join(', ')) })}">⇄<span>${t('cmSpecChange', { spec: esc(v.spec) })}${ver}</span></button>`;
  }
  return '';
}

/** Komentar sebagai kartu ringkas (tab Daftar, collapsed = true) atau percakapan lengkap (tab komentar). */
function commentHtml(c, collapsed) {
  const working = isWorking(c);
  const wait = c.waitingFor ? WAIT[c.waitingFor] : null;
  const opened = collapsed && tabsState().tabs.includes(c.id);
  const head = `<header${collapsed ? ` data-act="cm-open" data-cid="${esc(c.id)}" title="${t('showThread')}"` : ''}>
      ${collapsed ? '<span class="cm-chev" aria-hidden="true">▸</span>' : ''}<code>${esc(c.id)}</code><span class="cm-page">${esc(c.page)}</span>
      ${working ? `<span class="cm-working"><i></i>${t('working')}</span>` : ''}
      ${wait ? `<span class="cm-wait ${wait[0]}">${wait[1]}</span>` : ''}
      <span class="cm-meta">${esc(c.author)} · ${fmtTime(c.createdAt)}</span>${collapsed && EDIT ? `<button type="button" class="icon-btn cm-kebab" data-act="cm-card-menu" data-cid="${esc(c.id)}" aria-haspopup="menu" aria-expanded="false" title="${t('cmActions')}" aria-label="${t('cmActionsFor', { id: esc(c.id) })}">${ICON.dots}</button>` : ''}</header>`;
  const cls = `cm ${c.status}${collapsed ? ' collapsed' : ' thread'}${opened ? ' opened' : ''}${working ? ' working' : ''}${c.waitingFor === 'user' ? ' needs-you' : ''}`;
  if (collapsed) {
    return `<article class="${cls}" data-cid="${esc(c.id)}">${head}
      ${c.text ? `<p class="cm-text cm-clamp">${esc(markdownToPlain(c.text))}</p>` : ''}
      ${collapsedSummary(c)}
    </article>`;
  }
  // Edit/hapus hanya untuk komentar yang belum dikerjakan agent (server juga memeriksanya).
  const changeable = c.editable && !working;
  const editing = changeable && cm.editing === c.id;
  const actions = EDIT && !editing ? `<div class="cm-actions">
      ${c.waitingFor === 'agent' && pickedAgent() ? `<button type="button" class="btn sm ghost agent-one" data-act="agent-run-one" data-cid="${esc(c.id)}" title="${t('workOnOneTitle', { agent: esc(pickedAgent().name) })}" ${ag.state?.running ? 'disabled' : ''}>${ICON.spark}${t('workOnIt')}</button>` : ''}
      ${c.status === 'open'
        ? `<button type="button" class="btn sm ghost" data-act="cm-resolve" data-cid="${esc(c.id)}">✓ ${t('resolve')}</button>`
        : `<button type="button" class="btn sm ghost" data-act="cm-reopen" data-cid="${esc(c.id)}">${t('reopen')}</button>`}
      <span class="spacer"></span>
      ${changeable ? `<button type="button" class="icon-btn cm-edit-btn" data-act="cm-edit" data-cid="${esc(c.id)}" title="${t('editComment')}">${ICON.pencil}</button>
      <button type="button" class="icon-btn" data-act="cm-delete" data-cid="${esc(c.id)}" title="${t('deleteComment')}">${ICON.trash}</button>` : ''}
    </div>` : '';
  const body = editing ? editFormHtml(c.id, null, c.text) : `${textHtml(c.text)}${editedHtml(c)}`;
  return `<article class="${cls}" data-cid="${esc(c.id)}">${head}
    ${c.anchor ? `<button type="button" class="cm-anchor-chip" data-act="cm-focus" data-cid="${esc(c.id)}" title="${esc(c.anchor.selector)}">${ICON.pick}<span>${esc(anchorLabel(c.anchor))}</span></button>` : ''}
    ${proposalChipHtml(c)}
    ${body}
    ${attachmentsHtml(c.attachments)}
    ${c.replies.map((r) => replyHtml(c, r)).join('')}
    ${c.status === 'resolved' ? `<div class="cm-res">✓ ${c.resolvedBy ? t('resolvedBy', { who: esc(c.resolvedBy) }) : t('resolved')}${c.resolvedAt ? ` · ${fmtTime(c.resolvedAt)}` : ''}${c.resolution ? mdHtml(c.resolution) : ''}</div>` : ''}
    ${actions}
  </article>`;
}

// Simpan isian form pertanyaan (pilihan + teks + fokus) agar tidak hilang saat daftar di-render ulang.
function saveQForms() {
  const st = {};
  for (const f of $$('#cm-list form.cm-q')) {
    const ta = f.querySelector('textarea');
    st[f.dataset.qid] = {
      checked: $$('input:checked', f).map((i) => i.value),
      text: ta.value,
      focus: document.activeElement === ta,
      sel: [ta.selectionStart, ta.selectionEnd],
    };
  }
  const ed = $('#cm-list form.cm-edit textarea');
  if (ed) st['edit:' + (ed.form.dataset.rid ?? ed.form.dataset.cid)] = { text: ed.value, focus: document.activeElement === ed, sel: [ed.selectionStart, ed.selectionEnd] };
  return st;
}
function restoreQForms(st) {
  const ed = $('#cm-list form.cm-edit textarea');
  const es = ed && st['edit:' + (ed.form.dataset.rid ?? ed.form.dataset.cid)];
  if (ed && es) {
    ed.value = es.text;
    if (es.focus) { ed.focus(); ed.setSelectionRange(es.sel[0], es.sel[1]); }
  }
  for (const f of $$('#cm-list form.cm-q')) {
    const s = st[f.dataset.qid];
    if (s) {
      for (const i of $$('input', f)) i.checked = s.checked.includes(i.value);
      const ta = f.querySelector('textarea');
      ta.value = s.text;
      if (s.focus) { ta.focus(); ta.setSelectionRange(s.sel[0], s.sel[1]); }
    }
    updateQForm(f);
  }
}
function updateQForm(f) {
  const picked = $$('input:checked', f).length > 0;
  const text = f.querySelector('textarea').value.trim();
  const b = f.querySelector('button[type="submit"]');
  b.disabled = !picked && !text;
  b.textContent = picked ? t('qSendAnswer') : text ? t('qSendQuestion') : t('send');
  f.querySelector('.cm-q-hint').textContent = picked ? (text ? t('qHintChoiceNote') : '') : text ? t('qHintStillWaiting') : t('qHintPick');
}

function renderComments() {
  const listEl = $('#cm-list');
  if (!listEl) return;
  for (const b of $$('#cm-filter button')) b.setAttribute('aria-pressed', String(b.dataset.f === cm.filter));
  const d = cm.data;
  const ok = d && !d.error;
  let st = tabsState();
  if (ok) {
    st = pruneTabs(st, new Set(d.comments.map((c) => c.id))); // komentar yang dihapus: tabnya ikut tertutup
    st = markSeen(st, d.comments);
    setTabs(st);
  }
  applyReplyTarget();
  const tabsEl = $('#cm-tabs');
  const tabBar = $('#cm-tabbar');
  if (tabsEl && tabBar) {
    const th = ok ? tabsHtml(st, d.comments) : '';
    if (th !== cm.lastTabs) {
      tabsEl.innerHTML = th; cm.lastTabs = th;
      // tab aktif selalu terlihat bila bar tab perlu digulir ke samping
      const on = tabsEl.querySelector('.cm-tab-wrap.on, .cm-tab-list[aria-selected="true"]');
      if (on && (on.offsetLeft < tabsEl.scrollLeft || on.offsetLeft + on.offsetWidth > tabsEl.scrollLeft + tabsEl.clientWidth)) tabsEl.scrollLeft = on.offsetLeft - 8;
    }
    tabBar.hidden = !th;
    updateTabMenu();
  }
  const thread = ok ? activeComment() : null;
  listEl.classList.toggle('in-thread', !!thread);
  let html;
  let listed = [];
  if (!d) html = `<p class="muted cm-empty">${t('loading')}</p>`;
  else if (d.error) html = `<div class="callout err">${esc(d.error)}</div>`;
  else if (thread) html = commentHtml(thread, false);
  else {
    // Yang menunggu Anda di atas, lalu terbaru lebih dulu.
    const rank = (c) => (c.waitingFor === 'user' ? 0 : c.status === 'open' ? 1 : 2);
    const items = visibleComments()
      .map((c, i) => [c, i])
      .sort(([a, ia], [b, ib]) => rank(a) - rank(b) || ib - ia)
      .map(([c]) => c);
    // Tidak semua ditampilkan sekaligus: LIST_PAGE kartu pertama, sisanya lewat "Tampilkan lagi".
    const { shown, more, next } = pageOf(items, cm.limit);
    listed = shown;
    html = items.length ? shown.map((c) => commentHtml(c, true)).join('') + (more ? `<div class="cm-more-row">
        <span class="muted">${t('cmShownOf', { shown: shown.length, total: items.length })}</span>
        <button type="button" class="btn sm" data-act="cm-more" id="cm-more">${t('cmShowMore', { n: next })}</button>
      </div>` : '')
      : `<p class="muted cm-empty">${cm.filter === 'open' ? (d.counts.resolved ? t('cmAllResolved') : t('cmNone')) : t('cmNoComments')}</p>`;
  }
  $('#cm-count').innerHTML = d && !d.error
    ? `${t('openShort', { n: d.counts.open })}${d.counts.waitingUser ? ` · <b class="cm-count-wait">${t('waitingYouShort', { n: d.counts.waitingUser })}</b>` : ''} · ${t('resolvedShort', { n: d.counts.resolved })}`
    : '';
  sendPins();
  if (html !== cm.lastHtml) {
    const st = saveQForms();
    listEl.innerHTML = html;
    cm.lastHtml = html;
    restoreQForms(st);
    refreshCardMenu(); // tombol ⋮-nya ikut dirender ulang
  }
  trackLatest(!ok ? [] : thread ? [thread] : listed);
  if (ui.panelHidden) applyPanel(); // perbarui badge jumlah komentar di tombol panel
  updateFabs(); // badge tombol komentar mengambang (mobile)
}

/** Tambah LIST_PAGE kartu; fokus pindah ke kartu pertama yang baru tampil (keyboard/pembaca layar). */
function showMoreComments() {
  const before = $$('#cm-list article.cm').length;
  cm.limit = Math.max(cm.limit, before) + LIST_PAGE;
  renderComments();
  const first = $$('#cm-list article.cm')[before];
  const head = first?.querySelector('header[data-act]');
  if (head) { head.setAttribute('tabindex', '-1'); head.focus({ preventScroll: true }); }
  first?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- Tombol "Terbaru": gulir daftar komentar ke pesan (komentar/balasan) paling baru ----------
/** Pesan paling baru di antara komentar yang tampil. createdAt berformat ISO, jadi bisa dibandingkan sebagai string. */
function trackLatest(items) {
  let best = null;
  for (const c of items) {
    for (const m of [c, ...c.replies]) {
      const at = String(m.createdAt ?? '');
      if (!best || at > best.at) best = { at, cid: c.id, rid: m === c ? null : m.id };
    }
  }
  const key = best ? `${best.cid}/${best.rid ?? ''}` : null;
  // Pesan baru masuk (bukan muat awal / ganti prototype / ganti filter) → tandai tombol.
  const view = `${cm.filter}|${activeTab() ?? ''}`; // filter tab Daftar, atau tab percakapan
  if (key && cm.latest?.key && key !== cm.latest.key && cm.latest.for === cm.id && cm.latest.view === view && best.at > cm.latest.at) cm.latestNew = true;
  if (!key || cm.latest?.for !== cm.id || cm.latest?.view !== view) cm.latestNew = false;
  cm.latest = best ? { ...best, key, for: cm.id, view } : null;
  updateLatestBtn();
}

function latestEl() {
  const l = cm.latest;
  if (!l) return null;
  const art = $(`#cm-list article[data-cid="${CSS.escape(l.cid)}"]`);
  return (l.rid && art?.querySelector(`[data-rid="${CSS.escape(l.rid)}"]`)) || art;
}

/** Tampilkan tombol bila pesan terbaru tidak terlihat di area gulir daftar. */
function updateLatestBtn() {
  const btn = $('#cm-latest');
  const list = $('#cm-list');
  if (!btn || !list) return;
  const el = latestEl();
  let hidden = true;
  if (el) {
    const a = el.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    hidden = a.bottom <= b.bottom + 4 && a.bottom >= b.top + 24;
  }
  if (hidden) cm.latestNew = false;
  btn.hidden = hidden;
  btn.classList.toggle('new', !!cm.latestNew);
  btn.querySelector('span').textContent = cm.latestNew ? t('cmNewMessage') : t('cmLatest');
}

function scrollToLatest(smooth = true) {
  const l = cm.latest;
  const el = latestEl();
  const list = $('#cm-list');
  if (!el || !list) return;
  const a = el.getBoundingClientRect();
  const b = list.getBoundingClientRect();
  // Pesan pendek: sejajarkan bagian bawahnya dengan bawah daftar; pesan lebih tinggi dari daftar: tampilkan awalnya.
  const delta = a.height > b.height - 16 ? a.top - b.top - 8 : a.bottom - b.bottom + 8;
  list.scrollTo({ top: list.scrollTop + delta, behavior: smooth ? 'smooth' : 'auto' });
  cm.latestNew = false;
  el.classList.remove('cm-flash');
  void el.offsetWidth; // mulai ulang animasi
  el.classList.add('cm-flash');
  setTimeout(() => el.classList.remove('cm-flash'), 1400);
}

document.addEventListener('scroll', (e) => { if (e.target.id === 'cm-list') updateLatestBtn(); }, true);
window.addEventListener('resize', () => updateLatestBtn());

async function commentAction(kind, cid) {
  const id = cm.id;
  if (!id || !cid) return;
  const base = `/api/prototypes/${enc(id)}/comments/${enc(cid)}`;
  try {
    if (kind === 'delete') {
      const yes = await confirmDialog({ title: t('deleteCommentTitle', { id: cid }), body: t('deleteCommentBody'), ok: t('delete') });
      if (!yes) return;
      await api('DELETE', base);
      if (cm.editing === cid) cm.editing = null;
      toast(t('deletedToast', { id: cid }));
    } else {
      const r = await api('POST', `${base}/${kind}`);
      toast(kind === 'resolve' ? t('resolvedToast', { id: cid }) : t('reopenedToast', { id: cid }));
      // Usulan API yang ditutup: prototype peminta diberi komentar (lihat src/core/apiproposals.ts).
      if (r?.proposalNotice) toast(t('proposalNotified', { id: r.proposalNotice.prototype, comment: r.proposalNotice.comment }));
    }
  } catch (err) {
    toast(err.message, true);
  }
  await loadComments();
  refresh(true);
}

// ---------- Edit/hapus komentar & balasan (hanya yang belum dikerjakan agent) ----------
/** key = id komentar, atau id balasan (mis. "c3-r2"); null = tutup form edit. */
function startEdit(key) {
  cm.editing = key;
  cm.lastHtml = ''; renderComments();
  const ta = key && $('#cm-list form.cm-edit textarea');
  if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
async function deleteReply(cid, rid) {
  const id = cm.id;
  if (!id || !cid || !rid) return;
  const yes = await confirmDialog({ title: t('deleteReplyTitle', { id: rid }), body: t('deleteReplyBody', { id: cid }), ok: t('delete') });
  if (!yes) return;
  try {
    await api('DELETE', `/api/prototypes/${enc(id)}/comments/${enc(cid)}/replies/${enc(rid)}`);
    if (cm.editing === rid) cm.editing = null;
    toast(t('replyDeletedToast', { id: rid }));
  } catch (err) {
    toast(err.message, true);
  }
  await loadComments();
  refresh(true);
}
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!f.classList?.contains('cm-edit')) return;
  e.preventDefault();
  const id = cm.id;
  const { cid, rid } = f.dataset;
  const c = cm.data?.comments?.find((x) => x.id === cid);
  const m = rid ? c?.replies.find((x) => x.id === rid) : c;
  const text = f.querySelector('textarea').value.trim();
  if (!id || !m) return;
  if (!text && !m.attachments?.length) return toast(rid ? t('replyEmpty') : t('commentEmpty'), true);
  if (text === m.text) return startEdit(null);
  const b = f.querySelector('button[type="submit"]');
  b.disabled = true;
  try {
    await api('PATCH', `/api/prototypes/${enc(id)}/comments/${enc(cid)}${rid ? `/replies/${enc(rid)}` : ''}`, { text });
    toast(t('updatedToast', { id: rid ?? cid }));
    cm.editing = null;
    cm.lastHtml = '';
    await loadComments();
    refresh(true);
  } catch (err) {
    toast(err.message, true);
    b.disabled = false;
    await loadComments(); // mis. agent baru saja membalas: tombol edit hilang
  }
});
document.addEventListener('keydown', (e) => {
  const f = e.target.closest?.('form.cm-edit');
  if (!f || e.target.tagName !== 'TEXTAREA') return;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); f.requestSubmit(); }
  if (e.key === 'Escape') { e.preventDefault(); startEdit(null); }
});

document.addEventListener('input', (e) => { const f = e.target.closest?.('form.cm-q'); if (f) updateQForm(f); });
document.addEventListener('change', (e) => { const f = e.target.closest?.('form.cm-q'); if (f) updateQForm(f); });
document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!f.classList?.contains('cm-q')) return;
  e.preventDefault();
  const id = cm.id;
  const { cid, qid } = f.dataset;
  const choices = $$('input:checked', f).map((i) => i.value);
  const text = f.querySelector('textarea').value.trim();
  if (!id || (!choices.length && !text)) return;
  const b = f.querySelector('button[type="submit"]');
  b.disabled = true;
  try {
    const body = choices.length ? { answerTo: qid, choices, ...(text ? { text } : {}) } : { text };
    await api('POST', `/api/prototypes/${enc(id)}/comments/${enc(cid)}/replies`, body);
    toast(choices.length ? t('answerSentToast', { id: cid }) : t('questionSentToast', { id: cid }));
    cm.lastHtml = ''; // paksa render ulang tanpa memulihkan isian form ini
    for (const i of $$('input', f)) i.checked = false;
    f.querySelector('textarea').value = '';
    await loadComments();
    scrollToLatest();
    refresh(true);
  } catch (err) {
    toast(err.message, true);
    b.disabled = false;
  }
});
document.addEventListener('keydown', (e) => {
  const f = e.target.closest?.('form.cm-q');
  if (f && e.target.tagName === 'TEXTAREA' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); f.requestSubmit(); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'cm-form') return;
  e.preventDefault();
  const id = cm.id;
  const text = $('#cm-text').value.trim();
  if (cm.files.some((f) => !f.path)) return toast(t('waitUpload'), true);
  const attachments = cm.files.map((f) => f.path);
  if (!id || (!text && !attachments.length)) return $('#cm-text').focus();
  const extra = attachments.length ? { attachments } : {};
  const send = $('#cm-send');
  send.disabled = true;
  try {
    if (cm.replyTo) {
      await api('POST', `/api/prototypes/${enc(id)}/comments/${enc(cm.replyTo)}/replies`, { text, ...extra });
    } else {
      const page = $('#cm-page').value.trim() || '/';
      cm.pages[id] = page;
      const c = await api('POST', `/api/prototypes/${enc(id)}/comments`, { text, page, ...(cm.anchor ? { anchor: cm.anchor } : {}), ...extra });
      setAnchor(null);
      if (cm.filter === 'resolved') { cm.filter = 'open'; writePref('prototyper:cm-filter', 'open'); }
      // Komentar baru langsung dibuka di tabnya sendiri.
      if (c?.id && cm.id === id) { rememberScroll(); setTabs(openTab(tabsState(), c.id)); }
    }
    $('#cm-text').value = '';
    clearFiles();
    await loadComments();
    scrollToLatest(); // tampilkan pesan yang baru dikirim
    refresh(true);
  } catch (err) {
    toast(err.message, true);
  } finally {
    send.disabled = false;
  }
});

// ---------- Lampiran gambar komentar (tempel / seret / tombol) ----------
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
/** Tipe file; sebagian OS/browser tidak memberi tipe untuk .svg. */
const fileType = (f) => f.type || (/\.svg$/i.test(f.name ?? '') ? 'image/svg+xml' : '');
const MAX_FILE_MB = 5;
const MAX_FILES = 6;
let fileSeq = 0;

function renderFiles() {
  const box = $('#cm-files');
  if (!box) return;
  box.hidden = !cm.files.length;
  box.innerHTML = cm.files.map((f) => `<span class="cm-file${f.path ? '' : ' uploading'}">
      <img src="${esc(f.preview)}" alt="">
      <button type="button" class="cm-file-x" data-act="cm-rm-file" data-k="${f.key}" title="${t('removeAttachment')}">✕</button>
    </span>`).join('');
}

function clearFiles() {
  for (const f of cm.files) URL.revokeObjectURL(f.preview);
  cm.files = [];
  renderFiles();
}

function removeFile(key) {
  const f = cm.files.find((x) => String(x.key) === String(key));
  if (!f) return;
  URL.revokeObjectURL(f.preview);
  cm.files = cm.files.filter((x) => x !== f);
  renderFiles();
}

const readDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error ?? new Error(t('readFileFailed')));
  r.readAsDataURL(file);
});

async function addFiles(files) {
  const id = cm.id;
  if (!id || !EDIT) return;
  for (const file of files) {
    if (!IMAGE_TYPES.includes(fileType(file))) { toast(t('fileNotImage', { name: file.name || t('fileGeneric') }), true); continue; }
    if (file.size > MAX_FILE_MB * 1024 * 1024) { toast(t('fileTooLarge', { name: file.name || t('imageGeneric'), mb: MAX_FILE_MB }), true); continue; }
    if (cm.files.length >= MAX_FILES) { toast(t('tooManyFiles', { n: MAX_FILES }), true); break; }
    const f = { key: ++fileSeq, preview: URL.createObjectURL(file), path: null };
    cm.files.push(f);
    renderFiles();
    try {
      const a = await api('POST', `/api/prototypes/${enc(id)}/attachments`, { data: await readDataUrl(file) });
      if (!cm.files.includes(f)) continue; // dihapus / pindah prototype selama mengunggah
      f.path = a.path;
      renderFiles();
    } catch (err) {
      toast(t('uploadFailed', { error: err.message }), true);
      removeFile(f.key);
    }
  }
}

const imagesOf = (list) => [...(list ?? [])].filter((f) => f && fileType(f).startsWith('image/'));
document.addEventListener('paste', (e) => {
  if (e.target.id !== 'cm-text') return;
  const files = imagesOf([...(e.clipboardData?.items ?? [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()));
  if (!files.length) return; // teks biasa: tempel seperti biasa
  e.preventDefault();
  addFiles(files);
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'cm-file') return;
  addFiles([...e.target.files]);
  e.target.value = '';
});
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
document.addEventListener('dragover', (e) => {
  const form = e.target.closest?.('#cm-form');
  if (!form || !hasFiles(e)) return;
  e.preventDefault();
  form.classList.add('drop');
});
document.addEventListener('dragleave', (e) => {
  const form = e.target.closest?.('#cm-form');
  if (form && !form.contains(e.relatedTarget)) form.classList.remove('drop');
});
document.addEventListener('drop', (e) => {
  const form = e.target.closest?.('#cm-form');
  if (!form || !hasFiles(e)) return;
  e.preventDefault();
  form.classList.remove('drop');
  const files = imagesOf(e.dataTransfer.files);
  if (files.length) addFiles(files); else toast(t('onlyImages'), true);
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'cm-text' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    $('#cm-form').requestSubmit();
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('#cm-filter button[data-f]');
  if (!b) return;
  cm.filter = b.dataset.f;
  cm.limit = LIST_PAGE; // filter lain = mulai lagi dari halaman pertama
  writePref('prototyper:cm-filter', cm.filter);
  if (activeTab()) return selectTab(null); // filter berlaku di tab Daftar
  renderComments();
});

// ---------- Agent (Claude Code, Codex, … dijalankan oleh Prototyper) ----------
const ag = { agents: null, defaultId: 'claude', pick: readPref('prototyper:agent', ''), state: null, lastHtml: '', open: false, es: null, esFor: null, loading: null, fresh: new Set() };

const agentById = (id) => ag.agents?.find((a) => a.id === id) ?? null;
const availableAgents = () => (ag.agents ?? []).filter((a) => a.available);
const agentName = (id) => agentById(id)?.name ?? id;
/** Agent terpilih: pilihan tersimpan bila masih tersedia, lalu default, lalu yang pertama tersedia. */
function pickedAgent() {
  const av = availableAgents();
  return av.find((a) => a.id === ag.pick) ?? av.find((a) => a.id === ag.defaultId) ?? av[0] ?? null;
}

function disconnectAgentLog() { ag.es?.close(); ag.es = null; ag.esFor = null; }
function connectAgentLog(id) {
  if (ag.esFor === id) return;
  disconnectAgentLog();
  const pre = $('#agent-log');
  if (!pre) return;
  const src = new EventSource(`/api/prototypes/${enc(id)}/agent/logs/stream?tail=200`);
  ag.es = src; ag.esFor = id;
  src.onopen = () => { pre.textContent = ''; };
  src.onmessage = (ev) => {
    const l = JSON.parse(ev.data);
    const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
    const d = new Date(l.ts);
    const span = document.createElement('span');
    span.className = `ln ${l.stream}`;
    span.innerHTML = `<span class="ts">${Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 8)}</span>`;
    span.append(l.line);
    pre.appendChild(span);
    while (pre.childNodes.length > 1000) pre.removeChild(pre.firstChild);
    if (atBottom) pre.scrollTop = pre.scrollHeight;
  };
}

/** Daftar agent lokal (dicek di daemon). force = cek ulang (mis. setelah install agent baru). */
function loadAgents(force = false) {
  if (ag.loading && !force) return ag.loading;
  ag.loading = api('GET', `/api/agents${force ? '?refresh=1' : ''}`)
    .then((d) => { ag.agents = d.agents; ag.defaultId = d.default; })
    .catch(() => {})
    .finally(() => { ag.loading = null; ag.lastHtml = ''; renderAgent(); cm.lastHtml = ''; renderComments(); if ($('#dlg-agents').open) renderAgentsDialog(); if (!ui.selected) renderMain(); });
  return ag.loading;
}

async function loadAgent() {
  const id = cm.id;
  if (!id) return;
  if (!ag.agents && !ag.loading) loadAgents();
  try {
    const cur = pickedAgent();
    const st = await api('GET', `/api/prototypes/${enc(id)}/agent${cur ? `?agent=${enc(cur.id)}` : ''}`);
    if (cm.id !== id) return;
    const wasRunning = ag.state?.running;
    ag.state = st;
    if (wasRunning && !st.running) agentFinished(st.run);
    else if (!!wasRunning !== !!st.running) { cm.lastHtml = ''; renderComments(); }
  } catch { /* abaikan; dicoba lagi saat polling */ }
  renderAgent();
}

function agentFinished(run) {
  const p = byId(cm.id);
  const name = agentName(run?.agent ?? 'claude');
  if (run?.status === 'done') toast(run.summary ? t('agentDoneSummary', { name, summary: `${run.summary.slice(0, 140)}${run.summary.length > 140 ? '…' : ''}` }) : t('agentDone', { name }));
  else if (run?.status === 'stopped') toast(t('stoppedToast', { name }));
  else toast(t('agentFailed', { name, error: run?.error ?? t('seeAgentLog') }), true);
  if (p && isDs(p) && run?.checkpoint?.changes?.length) {
    // Perubahan di desain sistem: perbarui status pemakai, lalu ingatkan untuk meninjau & menyebarkan.
    loadDesignSystems().then(() => {
      const stale = (ds.list?.find((x) => x.id === p.id)?.consumers ?? []).filter((c) => c.outdated);
      if (stale.length) toast(t('dsChangedToast', { n: stale.length, ids: stale.map((c) => c.id).join(', ') }));
      ag.lastHtml = ''; renderAgent(); render();
    });
  }
  if (p && p.manifest?.apiSpec && run?.checkpoint?.changes?.length) {
    // Spec bisa berubah: muat ulang endpoint; untuk API Spec ingatkan untuk menyebarkan ke pemakai.
    spec.ops = {};
    loadApiSpecs().then(() => {
      const stale = isSpec(p) ? (spec.list?.find((x) => x.id === p.id)?.consumers ?? []).filter((c) => c.outdated) : [];
      if (stale.length) toast(t('specChangedToast', { n: stale.length, ids: stale.map((c) => c.id).join(', ') }));
      render();
    });
  }
  cm.lastHtml = '';
  loadComments();
  refresh(true);
  // Static tanpa live-reload tidak memuat ulang sendiri: muat ulang pratinjau agar perubahan langsung terlihat.
  const live = p?.manifest?.static?.inject !== false && p?.manifest?.static?.liveReload !== false;
  if (p?.type === 'static' && p.status === 'running' && !live) { previewNonce++; render(); }
}

function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? t('agoSeconds', { n: s }) : s < 3600 ? t('agoMinutes', { n: Math.round(s / 60) }) : t('agoHours', { n: Math.round(s / 3600) });
}

function renderAgent() {
  const bar = $('#agent-bar');
  const pre = $('#agent-log');
  if (!bar) return;
  const st = ag.state;
  const cur = pickedAgent();
  const gear = `<button type="button" class="icon-btn" data-act="agent-list" title="${t('agentGearTitle')}">${ICON.gear}</button>`;
  let html = '';
  if (st?.running) {
    const r = st.run;
    html = `<span class="agent-dot"></span><b>${t('agentWorking', { name: esc(agentName(r?.agent)) })}</b><span class="muted">${r?.commentIds?.length ? r.commentIds.join(', ') : t('allComments')}${r?.resumed ? ` · ${t('continuedSession')}` : ''} · ${ago(r.startedAt)}</span>${agentDsHtml(false)}
      <span class="spacer"></span>
      <button type="button" class="btn sm ghost" data-act="agent-log-toggle">${ag.open ? t('closeLog') : t('logTitle')}</button>
      <button type="button" class="btn sm" data-act="agent-stop">${t('stop')}</button>`;
  } else if (ag.agents && !cur) {
    html = `<span class="muted agent-na">${ICON.spark} ${t('agentsNoneDetected')}</span>
      <span class="spacer"></span><button type="button" class="btn sm" data-act="agent-list">${t('checkAgents')}</button>`;
  } else if (cur) {
    const waiting = cm.data?.counts ? cm.data.counts.open - cm.data.counts.waitingUser : 0;
    const r = st?.run;
    const av = availableAgents();
    const lastTxt = r ? `${r.status === 'done' ? `✓ ${t('runDone')}` : r.status === 'stopped' ? t('runStopped') : `✗ ${t('runFailed')}`} (${esc(agentName(r.agent))}) ${ago(r.endedAt ?? r.startedAt)}` : '';
    const menu = `<div class="agent-menu" id="agent-menu" role="listbox" aria-label="${t('pickAgent')}" ${ag.menuOpen ? '' : 'hidden'}>
        <div class="agent-menu-title">${t('workWith')}</div>
        ${av.map((a) => `<button type="button" role="option" class="agent-opt" data-pick="${esc(a.id)}" aria-selected="${a.id === cur.id}">
          ${agentLogo(a.id)}
          <span class="agent-opt-t"><b>${esc(a.name)}</b><small>${esc(a.version ?? '')}</small></span>
          ${a.support === 'tested' ? `<span class="agent-tested">${t('tested')}</span>` : `<span class="agent-exp">${t('experimental')}</span>`}
          <span class="agent-opt-check">${a.id === cur.id ? '✓' : ''}</span>
        </button>`).join('')}
        <button type="button" class="agent-menu-foot" data-act="agent-list">${ICON.gear}${t('manageAgents')}</button>
      </div>`;
    html = `<div class="agent-split ${waiting ? '' : 'idle'}" style="--ac:${AGENT_COLOR[cur.id] ?? 'var(--accent)'}">
        <button type="button" class="agent-split-main" data-act="agent-run" ${waiting ? '' : 'disabled'} title="${waiting ? t('runAgentTitle', { name: esc(cur.name), n: waiting }) : t('noneWaitingAgentTitle')}">${ICON.spark}<span>${t('workOnIt')}</span></button>
        <button type="button" class="agent-split-pick" data-act="agent-menu" aria-haspopup="listbox" aria-expanded="${!!ag.menuOpen}" title="${t('pickAgent')}">
          ${agentLogo(cur.id)}<span class="agent-split-name">${esc(cur.name)}</span>${ICON.chev}
        </button>
        ${menu}
      </div>
      ${resumeHtml(st, cur)}
      <span class="muted">${waiting ? t('waitingAgentCount', { n: waiting }) : t('noneWaitingAgent')}${lastTxt ? ` · ${t('lastRun', { last: lastTxt })}` : ''}</span>${agentDsHtml(true)}
      <span class="spacer"></span>
      ${undoHtml(r)}
      ${r ? `<button type="button" class="btn sm ghost" data-act="agent-log-toggle">${ag.open ? t('closeLog') : t('logTitle')}</button>` : ''}${gear}`;
  }
  bar.hidden = !html;
  // Jangan render ulang saat menu terbuka (teks "x dtk lalu" berubah tiap polling) agar menu & fokus tidak hilang.
  if (html !== ag.lastHtml && !(ag.menuOpen && bar.contains(document.activeElement))) { bar.innerHTML = html; ag.lastHtml = html; }
  const showLog = ag.open && !!st;
  pre.hidden = !showLog;
  if (showLog) connectAgentLog(cm.id); else disconnectAgentLog();
}

/**
 * Di desain sistem: tunjukkan dampaknya (jumlah pemakai) dan, bila ada salinan yang tertinggal,
 * tombol Sebarkan — alur "agent mengubah token → tinjau katalog → sebarkan".
 */
function agentDsHtml(withSync) {
  const p = byId(cm.id);
  if (!p || !isDs(p)) return '';
  const users = ds.list?.find((x) => x.id === p.id)?.consumers ?? [];
  if (!users.length) return '';
  const stale = users.filter((c) => c.outdated);
  const note = `<span class="agent-ds" title="${t('agentDsNoteTitle', { ids: esc(users.map((c) => c.id).join(', ')) })}">◇ ${t('dsUsedBy', { n: users.length })}</span>`;
  const sync = withSync && stale.length && LOCAL
    ? ` <button type="button" class="btn sm" data-act="ds-sync" data-id="${esc(p.id)}" title="${t('agentDsSyncTitle', { ids: esc(stale.map((c) => c.id).join(', ')) })}" ${ui.busy.has(`ds:${p.id}`) ? 'disabled' : ''}>${ICON.restart}${t('dsSyncTo', { n: stale.length })}</button>` : '';
  return ` ${note}${sync}`;
}

/** Tombol lanjut sesi: tampil bila agent terpilih bisa melanjutkan sesi run sebelumnya. Klik = sesi baru untuk run berikutnya. */
function resumeHtml(st, cur) {
  const rs = st?.resume;
  if (!rs?.resumable || rs.agent !== cur?.id || !rs.session) return '';
  const fresh = ag.fresh.has(cm.id);
  const s = rs.session;
  const title = fresh
    ? t('resumeFreshTitle')
    : t('resumeTitle', { runs: s.runs, ago: ago(s.endedAt) });
  return `<button type="button" class="agent-resume${fresh ? ' fresh' : ''}" data-act="agent-resume" aria-pressed="${!fresh}" title="${esc(title)}">${fresh ? `✦ ${t('newSession')}` : `↻ ${t('continueSession')} · ${t('runCount', { n: s.runs })}`}</button>`;
}

async function runAgent(commentIds) {
  const id = cm.id;
  const cur = pickedAgent();
  if (!id || !cur) return;
  const p = byId(id);
  const users = p && isDs(p) ? (ds.list?.find((x) => x.id === id)?.consumers ?? []) : [];
  if (users.length && !ds.warned.has(id)) {
    const yes = await confirmDialog({
      title: t('dsRunConfirmTitle', { name: p.name }),
      body: t('dsRunConfirmBody', { n: users.length }),
      list: users.map((c) => `${c.name} (${c.id})`),
      ok: t('workOnIt'),
      tone: 'primary',
    });
    if (!yes) return;
    ds.warned.add(id);
  }
  try {
    const fresh = ag.fresh.has(id);
    const st = await api('POST', `/api/prototypes/${enc(id)}/agent/run`, { agent: cur.id, ...(commentIds ? { commentIds } : {}), ...(fresh ? { resume: false } : {}) });
    ag.fresh.delete(id);
    ag.state = { ...(ag.state ?? {}), running: true, run: st.run };
    ag.open = true;
    toast(commentIds ? t('agentStartedIds', { name: cur.name, ids: commentIds.join(', ') }) : t('agentStarted', { name: cur.name }));
    cm.lastHtml = ''; renderComments();
  } catch (err) {
    toast(err.message, true);
  }
  renderAgent();
}

const CHANGE_LABEL = { added: t('changeAdded'), modified: t('changeModified'), deleted: t('changeDeleted') };
const changeList = (changes) => changes.map((c) => `${c.path}  (${CHANGE_LABEL[c.status] ?? c.status})`);

/** Tombol Batalkan untuk run terakhir yang mengubah file (checkpoint). */
function undoHtml(r) {
  const cp = r?.checkpoint;
  if (!cp?.changes?.length) return '';
  const n = cp.changes.length;
  if (cp.undoneAt) return `<span class="muted agent-undone">${t('undoneNote', { n })}</span>`;
  if (!EDIT) return '';
  const tip = changeList(cp.changes.slice(0, 15)).join('\n') + (n > 15 ? `\n… +${n - 15}` : '');
  return `<button type="button" class="btn sm ghost" data-act="agent-undo" title="${esc(`${t('undoTitle', { n })}\n${tip}`)}">${ICON.undo}${t('undoBtn', { n })}</button>`;
}

async function undoAgent() {
  const id = cm.id;
  const r = ag.state?.run;
  const changes = r?.checkpoint?.changes ?? [];
  if (!id || !changes.length) return;
  const yes = await confirmDialog({
    title: t('undoConfirmTitle', { name: agentName(r.agent) }),
    body: t('undoConfirmBody', { n: changes.length }),
    list: changeList(changes),
    ok: t('undoChanges'),
  });
  if (!yes) return;
  const send = (force) => api('POST', `/api/prototypes/${enc(id)}/agent/undo`, force ? { force: true } : undefined);
  try {
    let res;
    try {
      res = await send(false);
    } catch (err) {
      if (err.code !== 'CONFLICT' || !err.details?.length) throw err;
      const again = await confirmDialog({
        title: t('undoConflictTitle'),
        body: t('undoConflictBody'),
        list: err.details,
        ok: t('undoConflictOk'),
      });
      if (!again) return;
      res = await send(true);
    }
    toast(t('undoneToast', { n: res.restored.length }) + (res.removed.length ? t('undoneRemoved', { n: res.removed.length }) : '') + (res.comments?.length ? t('undoneNoted', { ids: res.comments.join(', ') }) : ''));
    cm.lastHtml = '';
    loadComments();
    const p = byId(id);
    const live = p?.manifest?.static?.inject !== false && p?.manifest?.static?.liveReload !== false;
    if (p?.type === 'static' && p.status === 'running' && !live) { previewNonce++; render(); }
  } catch (err) {
    toast(err.message, true);
  }
  loadAgent();
}

async function stopAgent() {
  const id = cm.id;
  if (!id) return;
  try { await api('POST', `/api/prototypes/${enc(id)}/agent/stop`); } catch (err) { toast(err.message, true); }
  loadAgent();
}

// Dialog "Agent lokal"
function openAgentsDialog() {
  const d = $('#dlg-agents');
  renderAgentsDialog();
  if (!d.open) d.showModal();
  if (!ag.agents) loadAgents();
}
function renderAgentsDialog() {
  const list = $('#agents-list');
  if (!ag.agents) { list.innerHTML = `<p class="muted">${t('checking')}</p>`; return; }
  const cur = pickedAgent();
  list.innerHTML = ag.agents.map((a) => `
    <div class="agent-row ${a.available ? 'ok' : 'na'}">
      <div class="agent-row-head">
        ${agentLogo(a.id)}
        <b>${esc(a.name)}</b>
        <span class="agent-st">${a.available ? '✓' : ''}</span>
        ${a.support === 'tested' ? `<span class="agent-tested">${t('tested')}</span>` : `<span class="agent-exp">${t('experimental')}</span>`}
        ${cur?.id === a.id ? `<span class="agent-cur">${t('inUse')}</span>` : ''}
        <span class="spacer"></span>
        ${a.available && EDIT && cur?.id !== a.id ? `<button type="button" class="btn sm ghost" data-pick-agent="${esc(a.id)}">${t('use')}</button>` : ''}
      </div>
      <div class="agent-row-body">
        ${a.available ? `<span>${esc(a.version ?? '')}</span>` : `<span>${esc(a.error ?? t('unavailable'))}</span>`}
        ${a.path ? `<code>${esc(a.path)}</code>` : ''}
        ${a.available ? `<span class="muted">${t('permissions', { p: esc(a.permissions) })}</span>` : `<span class="muted">${t('howToInstall', { how: esc(a.install) })}</span>`}
      </div>
    </div>`).join('');
}
$('#agents-refresh').addEventListener('click', async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  $('#agents-list').innerHTML = `<p class="muted">${t('rechecking')}</p>`;
  ag.agents = null;
  await loadAgents(true);
  b.disabled = false;
});
$('#agents-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick-agent]');
  if (!b) return;
  setAgentPick(b.dataset.pickAgent);
  renderAgentsDialog();
});
$$('#dlg-agents [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-agents').close()));
function setAgentPick(id) {
  ag.pick = id;
  writePref('prototyper:agent', id);
  ag.lastHtml = '';
  renderAgent();
  cm.lastHtml = ''; renderComments();
}
// Menu pilih agent (split button)
const AGENT_COLOR = { claude: '#d97757', codex: '#10a37f', gemini: '#4285f4', copilot: '#8957e5' };
const AGENT_INITIAL = { claude: 'C', codex: 'X', gemini: 'G', copilot: 'P' };
function agentLogo(id) {
  return `<span class="agent-logo" style="--lc:${AGENT_COLOR[id] ?? 'var(--accent)'}" aria-hidden="true">${AGENT_INITIAL[id] ?? '?'}</span>`;
}
function setMenu(open, focusSel = true) {
  ag.menuOpen = open;
  const m = $('#agent-menu');
  const btn = $('.agent-split-pick');
  if (!m || !btn) return;
  m.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open && focusSel) (m.querySelector('[aria-selected="true"]') ?? m.querySelector('.agent-opt'))?.focus();
  if (!open) { ag.lastHtml = ''; renderAgent(); }
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-act="agent-menu"]')) { setMenu(!ag.menuOpen); return; }
  const opt = e.target.closest('#agent-menu [data-pick]');
  if (opt) { setAgentPick(opt.dataset.pick); setMenu(false); $('.agent-split-pick')?.focus(); return; }
  if (ag.menuOpen && !e.target.closest('#agent-menu')) setMenu(false, false);
});
document.addEventListener('keydown', (e) => {
  if (!ag.menuOpen) return;
  const m = $('#agent-menu');
  if (!m) return;
  const items = $$('.agent-opt, .agent-menu-foot', m);
  const i = items.indexOf(document.activeElement);
  // Hentikan propagasi: ↑/↓ juga shortcut global untuk pindah prototype di sidebar.
  if (['Escape', 'ArrowDown', 'ArrowUp', 'Enter', ' ', 'j', 'k'].includes(e.key)) e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); setMenu(false); $('.agent-split-pick')?.focus(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  else if (e.key === 'Tab') setMenu(false, false);
}, true);

// ---------- Komentar pada elemen (pratinjau) ----------
// Halaman prototype static memuat /__prototyper/embed.js (disisipkan server static). Skrip itu
// berbicara dengan UI lewat postMessage; origin selalu dicek terhadap URL pratinjau.
const embed = { frame: null, origin: null, page: null, mode: false };

function previewOrigin() {
  const p = byId(ui.selected);
  const u = p && openUrl(p);
  try { return u ? new URL(u).origin : null; } catch { return null; }
}
function sendEmbed(type, data = {}) {
  const f = $('#d-view iframe');
  if (f && embed.origin) f.contentWindow.postMessage({ type, ...data }, embed.origin);
}
function patchBar() { delete last['#d-bar-btns']; renderMain(); updateFabs(); }

function anchorLabel(a) {
  if (a.quote) return `“${a.quote.length > 60 ? `${a.quote.slice(0, 60)}…` : a.quote}”`;
  const txt = a.text ? ` · ${a.text.length > 40 ? `${a.text.slice(0, 40)}…` : a.text}` : '';
  return `${a.tag || t('element')}${txt}`;
}

function setAnchor(anchor, page) {
  cm.anchor = anchor;
  const box = $('#cm-anchor');
  if (!box) return;
  box.hidden = !anchor;
  box.querySelector('.cm-anchor-t').textContent = anchor ? anchorLabel(anchor) : '';
  box.title = anchor ? anchor.selector : '';
  if (!anchor) { sendEmbed('prototyper:clear'); return; }
  if (activeTab()) selectTab(null); // elemen terpilih = komentar baru, ditulis dari tab Daftar
  if (page) { $('#cm-page').value = page; }
  if (isMobile()) setSheet('cm');
  $('#cm-text').focus();
}

function togglePick() {
  if (!embed.origin) {
    const p = byId(ui.selected);
    return toast(p?.type === 'static'
      ? t('pickNotReady')
      : t('pickStaticOnly'), true);
  }
  embed.mode = !embed.mode;
  sendEmbed('prototyper:mode', { on: embed.mode });
  patchBar();
}

function sendPins() {
  if (!embed.origin || !cm.data?.comments) return;
  const pins = cm.data.comments
    .filter((c) => c.status === 'open' && c.anchor && c.page === (embed.page ?? '/'))
    .map((c) => ({ id: c.id, label: c.id.replace(/^c/, ''), selector: c.anchor.selector, waiting: c.waitingFor, title: `${c.id}: ${c.text.slice(0, 80)}` }));
  sendEmbed('prototyper:pins', { pins });
}

function focusAnchor(cid) {
  const c = cm.data?.comments?.find((x) => x.id === cid);
  if (!c?.anchor) return;
  if (!embed.origin) return toast(t('focusNeedPreview'), true);
  if (embed.page !== null && c.page !== embed.page) return toast(t('focusOtherPage', { page: c.page, current: embed.page }), true);
  sendEmbed('prototyper:focus', { selector: c.anchor.selector });
}

/** Pin di pratinjau diklik: buka percakapannya di tab. */
function focusComment(cid) {
  if (!cm.data?.comments?.some((x) => x.id === cid)) return;
  selectTab(cid);
  const el = $(`#cm-list article[data-cid="${CSS.escape(cid)}"]`);
  if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || typeof d !== 'object' || typeof d.type !== 'string' || !d.type.startsWith('prototyper:')) return;
  const f = $('#d-view iframe');
  if (!f || e.source !== f.contentWindow || e.origin !== previewOrigin()) return;
  switch (d.type) {
    case 'prototyper:snapshot': {
      const w = snapWaits.get(d.req);
      if (w) { snapWaits.delete(d.req); w(d); }
      return;
    }
    case 'prototyper:ready':
      embed.origin = e.origin;
      embed.page = typeof d.page === 'string' ? d.page : '/';
      sendEmbed('prototyper:hello', { lang: getLocale() });
      if (embed.mode) sendEmbed('prototyper:mode', { on: true });
      updateFabs();
      patchBar();
      sendPins();
      break;
    case 'prototyper:page':
      embed.page = typeof d.page === 'string' ? d.page : '/';
      if (EDIT && !cm.anchor && $('#cm-page')) $('#cm-page').value = embed.page;
      sendPins();
      break;
    case 'prototyper:pick':
      embed.mode = false;
      patchBar();
      if (d.anchor && typeof d.anchor.selector === 'string') setAnchor(d.anchor, typeof d.page === 'string' ? d.page : null);
      break;
    case 'prototyper:mode-off':
      embed.mode = false;
      patchBar();
      break;
    case 'prototyper:pin-click':
      if (isMobile()) setSheet('cm');
      focusComment(String(d.id || ''));
      break;
    case 'prototyper:focus-missing':
      toast(t('focusMissing'), true);
      break;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && embed.mode && !$('dialog[open]')) { embed.mode = false; sendEmbed('prototyper:mode', { on: false }); patchBar(); }
});

// ---------- Desain sistem ----------
// Daftar desain sistem + status salinan di tiap pemakai (GET /api/design-systems). Dimuat saat
// dibutuhkan dan berkala bila ada prototype yang memakai/menjadi desain sistem.
const ds = { list: null, locals: null, tick: 0, dlgFor: null, mode: 'shared', warned: new Set() };
async function loadDesignSystems() {
  try {
    const r = await api('GET', '/api/design-systems');
    ds.list = r.designSystems;
    ds.locals = r.locals ?? [];
    ag.lastHtml = ''; // bar agent menampilkan jumlah pemakai desain sistem
  } catch { /* daemon sedang tidak terjangkau */ }
}
function dsRowHtml(p) {
  const d = p.manifest?.designSystem;
  const dis = ui.busy.has(`ds:${p.id}`) ? 'disabled' : '';
  const b = (act, label, title, icon = '') => LOCAL
    ? ` <button type="button" class="btn sm ghost ds-btn" data-act="${act}" data-id="${esc(p.id)}" title="${esc(title)}" ${dis}>${icon}${label}</button>` : '';
  if (d?.source) {
    const info = ds.list?.find((x) => x.id === p.id);
    if (!info) return `<span class="type-tag ds">${t('dsTag')}</span>`;
    const stale = info.consumers.filter((c) => c.outdated).length;
    const here = info.consumers.filter((c) => c.changedHere);
    const users = info.consumers.length
      ? `${t('dsUsedBy', { n: info.consumers.length })}${stale ? ` · <span class="ds-stale">${t('dsNeedSyncCount', { n: stale })}</span>` : ''}${here.length ? ` · <span class="ds-stale" title="${esc(here.map((c) => c.id).join(', '))}">${t('copyChangedCount', { n: here.length })}</span>` : ''}`
      : `<span class="muted">${t('dsUnused')}</span>`;
    const missing = info.missing.length ? `<br><span class="ds-stale">${t('dsFilesMissing', { files: esc(info.missing.join(', ')) })}</span>` : '';
    return `<span class="type-tag ds">${t('dsTag')}</span> ${users}${info.consumers.length ? b('ds-sync', t('dsSyncBtn'), t('dsSyncAllTitle', { id: p.id }), ICON.restart) : ''}${missing}`;
  }
  if (d?.use) {
    const info = ds.list?.find((x) => x.id === d.use);
    const c = info?.consumers.find((x) => x.id === p.id);
    const name = info
      ? `<button type="button" class="ds-link" data-act="select" data-id="${esc(d.use)}" title="${t('dsOpen')}">${esc(info.name)}</button>`
      : `<code>${esc(d.use)}</code>${ds.list ? ` <span class="ds-stale">${t('dsNotRegistered')}</span>` : ''}`;
    const changed = c?.changedHere ? c.files.filter((f) => f.state === 'modified' || f.state === 'conflict').map((f) => f.file) : [];
    const state = !c ? '' : c.changedHere
      ? ` · <span class="ds-stale" title="${esc(t('copyChangedHereFiles', { files: changed.join(', ') }))}">${t(c.state === 'conflict' ? 'copyConflict' : 'copyChangedHere')}</span>`
      : c.outdated ? ` · <span class="ds-stale">${t('dsNeedsSync')}</span>` : ` · <span class="muted">${t('dsUpToDate')}</span>`;
    const force = c?.changedHere ? b('ds-sync-force', t('copyOverwrite'), t('copyOverwriteTitle', { id: d.use })) : '';
    return `${name} <span class="mono muted">${esc(d.dir ?? 'design-system')}/</span>${state}${c ? b('ds-sync', t('syncInstr'), t('dsSyncOneTitle', { id: p.id }), ICON.restart) : ''}${force}${b('ds-use', t('dsChange'), t('dsChangeSharedTitle'))}${b('ds-detach', t('dsDetach'), t('dsDetachSharedTitle'))}`;
  }
  if (d?.local) {
    const info = ds.locals?.find((x) => x.id === p.id);
    const paths = info?.paths ?? d.local.map((x) => ({ path: x, exists: true }));
    return `<span class="muted">${t('dsOwnLabel')}</span> ${paths.map((x) => `<span class="mono">${esc(x.path)}</span>${x.exists ? '' : ` <span class="ds-stale" title="${t('dsPathMissingTitle')}">${t('notFound')}</span>`}`).join(', ')}${b('ds-use', t('dsChange'), t('dsChangeLocalTitle'))}${b('ds-detach', t('dsDetach'), t('dsDetachLocalTitle'))}`;
  }
  return `<span class="muted">—</span>${p.valid ? b('ds-use', t('dsSetUp'), t('dsSetUpTitle')) : ''}`;
}
async function dsAction(p, fn) {
  const key = `ds:${p.id}`;
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  render();
  try { await fn(); } catch (err) { toast(err.message, true); } finally {
    ui.busy.delete(key);
    await loadDesignSystems();
    await refresh(true);
  }
}
function dsSync(p, force = false) {
  return dsAction(p, async () => {
    const { results } = await api('POST', `/api/prototypes/${enc(p.id)}/design-system/sync`, force ? { force: true } : undefined);
    const failed = results.filter((r) => r.error);
    const changed = results.filter((r) => r.files.some((f) => f.action === 'created' || f.action === 'updated'));
    const kept = results.filter((r) => r.files.some((f) => f.action === 'kept'));
    if (failed.length) toast(t('dsSyncFailed', { list: failed.map((r) => `${r.id} (${r.error})`).join(', ') }), true);
    else if (!results.length) toast(t('dsNoConsumers'));
    else toast(changed.length ? t('dsSyncedTo', { ids: changed.map((r) => r.id).join(', ') }) : t('dsAllCopiesUpToDate'));
    if (kept.length) toast(t('copyKeptToast', { ids: kept.map((r) => r.id).join(', ') }), true);
  });
}
/** Timpa salinan yang diubah di prototype ini dengan isi sumber (setelah konfirmasi). */
async function syncForce(p, kind) {
  const src = kind === 'ds' ? p.manifest?.designSystem?.use : p.manifest?.apiSpec?.use;
  const ok = await confirmDialog({ title: t('copyOverwriteConfirmTitle', { name: p.name }), body: t('copyOverwriteConfirmBody', { id: src }), ok: t('copyOverwrite') });
  if (!ok) return;
  return kind === 'ds' ? dsSync(p, true) : specSync(p, true);
}
async function dsDetach(p) {
  const d = p.manifest?.designSystem ?? {};
  const dir = d.dir ?? 'design-system';
  const ok = await confirmDialog({
    title: t('dsDetachConfirmTitle', { name: p.name }),
    body: d.local
      ? t('dsDetachConfirmLocal')
      : t('dsDetachConfirmShared', { id: d.use, dir }),
    ok: t('dsDetach'),
  });
  if (!ok) return;
  return dsAction(p, async () => {
    await api('DELETE', `/api/prototypes/${enc(p.id)}/design-system`);
    toast(d.local ? t('dsDetachedLocal', { name: p.name }) : t('dsDetachedShared', { name: p.name, id: d.use }));
  });
}
async function openDsDialog(p) {
  if (!LOCAL) return toast(RO_TITLE, true);
  await loadDesignSystems();
  const cur = p.manifest?.designSystem ?? {};
  const opts = (ds.list ?? []).filter((d) => d.id !== p.id);
  ds.dlgFor = p.id;
  $('#ds-form').reset();
  $('#ds-err').hidden = true;
  $('#ds-sub').textContent = t('dsDialogSub', { name: p.name });
  $('#ds-pick').innerHTML = opts.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(d.id)})</option>`).join('');
  if (cur.use && opts.some((d) => d.id === cur.use)) $('#ds-pick').value = cur.use;
  $('#ds-dir').value = cur.use && cur.dir ? cur.dir : '';
  $('#ds-none').hidden = opts.length > 0;
  $('#ds-pick-row').hidden = $('#ds-dir-row').hidden = !opts.length;
  $('#ds-paths').value = (cur.local ?? []).join('\n');
  $('#ds-cands').innerHTML = '';
  setDsMode(cur.local || !opts.length ? 'local' : 'shared');
  $('#dlg-ds').showModal();
  // Tebakan lokasi desain sistem sendiri; klik untuk menambah/menghapus dari daftar.
  api('GET', `/api/prototypes/${enc(p.id)}/design-system/candidates`).then((r) => {
    if (ds.dlgFor !== p.id) return;
    ds.cands = r.candidates;
    renderDsCands();
  }).catch(() => {});
}
const dsPaths = () => $('#ds-paths').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
function renderDsCands() {
  const c = ds.cands ?? [];
  const on = new Set(dsPaths());
  $('#ds-cands').innerHTML = c.length
    ? `<span class="lbl">${t('dsCandidates')}</span>${c.map((x) => `<button type="button" class="ds-cand" data-path="${esc(x)}" aria-pressed="${on.has(x)}">${esc(x)}</button>`).join('')}`
    : '';
}
function setDsMode(m) {
  ds.mode = m;
  for (const b of $$('#ds-mode button')) b.setAttribute('aria-pressed', String(b.dataset.val === m));
  $('#ds-shared').hidden = m !== 'shared';
  $('#ds-local').hidden = m !== 'local';
  $('#ds-go').disabled = m === 'shared' && !(ds.list ?? []).some((d) => d.id !== ds.dlgFor);
}
$('#ds-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-val]');
  if (b) setDsMode(b.dataset.val);
});
$('#ds-cands').addEventListener('click', (e) => {
  const b = e.target.closest('.ds-cand');
  if (!b) return;
  const cur = dsPaths();
  const x = b.dataset.path;
  $('#ds-paths').value = (cur.includes(x) ? cur.filter((y) => y !== x) : [...cur, x]).join('\n');
  renderDsCands();
});
$('#ds-paths').addEventListener('input', renderDsCands);
$('#ds-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = byId(ds.dlgFor);
  if (!p) return $('#dlg-ds').close();
  const go = $('#ds-go');
  go.disabled = true;
  $('#ds-err').hidden = true;
  try {
    if (ds.mode === 'local') {
      const paths = dsPaths();
      if (!paths.length) throw new Error(t('dsNeedPath'));
      const r = await api('PUT', `/api/prototypes/${enc(p.id)}/design-system`, { local: paths });
      $('#dlg-ds').close();
      toast(r.missing.length ? t('dsLocalMissing', { files: r.missing.join(', ') }) : t('dsLocalSet', { name: p.name, paths: r.local.join(', ') }), r.missing.length > 0);
    } else {
      const body = { id: $('#ds-pick').value };
      const dir = $('#ds-dir').value.trim();
      if (dir) body.dir = dir;
      const r = await api('PUT', `/api/prototypes/${enc(p.id)}/design-system`, body);
      $('#dlg-ds').close();
      if (r.link.action === 'skipped' && r.link.note) toast(t('dsInstalledNote', { note: r.link.note }), true);
      else toast(t('dsUsing', { name: p.name, id: r.designSystem, dir: r.dir }));
    }
    await loadDesignSystems();
    refresh(true);
  } catch (err) {
    const el = $('#ds-err');
    el.textContent = err.message;
    el.hidden = false;
  } finally {
    go.disabled = false;
  }
});
// ---------- API Spec ----------
// Daftar API Spec + status salinan di tiap pemakai (GET /api/api-specs), dan endpoint dari spec
// yang berlaku untuk prototype terpilih (GET /api/prototypes/:id/api-spec). Pola sama dengan desain sistem.
const spec = { list: null, locals: null, tick: 0, ops: {}, loading: new Map(), open: new Set(), dlgFor: null, mode: 'shared', cands: [] };
async function loadApiSpecs() {
  try {
    const r = await api('GET', '/api/api-specs');
    spec.list = r.apiSpecs;
    spec.locals = r.locals ?? [];
  } catch { /* daemon sedang tidak terjangkau */ }
  const p = byId(ui.selected);
  if (p?.manifest?.apiSpec) await loadSpecOps(p.id);
}
/**
 * Muat endpoint satu prototype. Permintaan yang sedang berjalan dipakai bersama (Promise yang sama),
 * jangan mengembalikan Promise yang langsung selesai: render → .then(render) akan berputar terus
 * sebagai microtask dan membekukan tab.
 */
function loadSpecOps(id) {
  const running = spec.loading.get(id);
  if (running) return running;
  // Usulan & celah (tahap dua arah) dimuat bersama; prototype tanpa usulan (spec sendiri) → null.
  const job = Promise.all([
    api('GET', `/api/prototypes/${enc(id)}/api-spec`),
    api('GET', `/api/prototypes/${enc(id)}/api-spec/proposals`).catch(() => null),
    api('GET', `/api/prototypes/${enc(id)}/api-spec/gaps`).catch(() => null),
  ])
    .then(([r, pr, g]) => { spec.ops[id] = { ...r, proposals: pr?.proposals ?? null, gaps: g?.gaps ?? null }; },
      (err) => { spec.ops[id] = { spec: null, error: err.message }; })
    .finally(() => spec.loading.delete(id));
  spec.loading.set(id, job);
  return job;
}
const specConsumer = (p) => spec.list?.find((x) => x.id === p.manifest?.apiSpec?.use)?.consumers.find((x) => x.id === p.id);

/** Penanda API Spec di item sidebar: jumlah pemakai, spec yang dipakai, atau spec sendiri. */
function sideSpecHtml(p) {
  const a = p.manifest?.apiSpec;
  if (!a) return '';
  if (a.source) {
    const info = spec.list?.find((x) => x.id === p.id);
    if (!info) return '';
    const stale = info.consumers.filter((c) => c.outdated).length;
    return ` · ${t('specConsumers', { n: info.consumers.length })}${stale ? `<span class="ds-mark stale" title="${t('specStaleTitle', { n: stale })}">●</span>` : ''}`;
  }
  if (a.use) {
    const c = specConsumer(p);
    return `<span class="ds-mark spec${c?.outdated || c?.changedHere ? ' stale' : ''}" title="${t(c?.changedHere ? 'copyChangedHereTitle' : c?.outdated ? 'specUsesStale' : 'specUses', { id: esc(a.use) })}">⇄</span>`;
  }
  return `<span class="ds-mark spec" title="${t('specOwnTitle', { file: esc(a.local) })}">⇄</span>`;
}

function specRowHtml(p) {
  const a = p.manifest?.apiSpec;
  const dis = ui.busy.has(`spec:${p.id}`) ? 'disabled' : '';
  const b = (act, label, title, icon = '') => LOCAL
    ? ` <button type="button" class="btn sm ghost ds-btn" data-act="${act}" data-id="${esc(p.id)}" title="${esc(title)}" ${dis}>${icon}${label}</button>` : '';
  if (a?.source) {
    const tag = `<span class="type-tag spec">${t('specTag')}</span>`;
    const info = spec.list?.find((x) => x.id === p.id);
    if (!info) return tag;
    const stale = info.consumers.filter((c) => c.outdated).length;
    const users = info.consumers.length
      ? `${t('dsUsedBy', { n: info.consumers.length })}${stale ? ` · <span class="ds-stale">${t('dsNeedSyncCount', { n: stale })}</span>` : ''}`
      : `<span class="muted">${t('specUnused')}</span>`;
    const docs = info.docsOutdated ? `<br><span class="ds-stale">${t('specDocsOutdated')}</span>${b('spec-docs', t('specDocsUpdate'), t('specDocsUpdateTitle'), ICON.restart)}` : '';
    const here = info.consumers.filter((c) => c.changedHere);
    const changedN = here.length ? ` · <span class="ds-stale" title="${esc(here.map((c) => c.id).join(', '))}">${t('copyChangedCount', { n: here.length })}</span>` : '';
    const props = info.proposals?.open ? ` · <span class="spec-prop-n${info.proposals.waitingUser ? ' wait' : ''}">${t('specProposalsOpen', { n: info.proposals.open })}</span>` : '';
    const gapN = info.consumers.reduce((n, c) => n + (c.gaps ?? 0), 0);
    const gaps = gapN ? ` · <span class="ds-stale" title="${t('specGapsTitle')}">⚠ ${t('specGapsCount', { n: gapN })}</span>` : '';
    return `${tag} <span class="mono muted">${esc(info.file)}</span> · ${users}${changedN}${props}${gaps}${info.consumers.length ? b('spec-sync', t('dsSyncBtn'), t('specSyncAllTitle', { id: p.id }), ICON.restart) : ''}${docs}`;
  }
  if (a?.use) {
    const info = spec.list?.find((x) => x.id === a.use);
    const c = info?.consumers.find((x) => x.id === p.id);
    const name = info
      ? `<button type="button" class="ds-link" data-act="select" data-id="${esc(a.use)}" title="${t('specOpen')}">${esc(info.name)}</button>`
      : `<code>${esc(a.use)}</code>${spec.list ? ` <span class="ds-stale">${t('specNotRegistered')}</span>` : ''}`;
    const state = !c ? '' : c.state === 'source-missing' ? ` · <span class="ds-stale">${t('specSourceMissing')}</span>`
      : c.changedHere ? ` · <span class="ds-stale" title="${t('specChangedHereTitle')}">${t(c.state === 'conflict' ? 'copyConflict' : 'copyChangedHere')}</span>${info ? b('spec-propose-copy', t('specProposeCopyBtn'), t('specProposeCopyTitle', { id: a.use })) : ''}${b('spec-sync-force', t('copyOverwrite'), t('copyOverwriteTitle', { id: a.use }))}`
        : c.outdated ? ` · <span class="ds-stale">${t('dsNeedsSync')}</span>` : ` · <span class="muted">${t('dsUpToDate')}</span>`;
    const ver = c?.version || c?.latestVersion
      ? ` · <span class="mono muted" title="${t('specVersionTitle')}">v${esc(c.version ?? '?')}${c.latestVersion && c.latestVersion !== c.version ? ` → v${esc(c.latestVersion)}` : ''}</span>` : '';
    const gaps = c?.gaps ? ` · <span class="ds-stale" title="${t('specGapsTitle')}">⚠ ${t('specGapsCount', { n: c.gaps })}</span>` : '';
    return `${name} <span class="mono muted">${esc(c?.file ?? `${a.dir ?? 'api'}/`)}</span>${ver}${state}${gaps}${c ? b('spec-sync', t('syncInstr'), t('specSyncOneTitle', { id: p.id }), ICON.restart) : ''}${info ? b('spec-propose', t('specProposeBtn'), t('specProposeTitle', { id: a.use })) : ''}${b('spec-use', t('dsChange'), t('specChangeTitle'))}${b('spec-detach', t('dsDetach'), t('specDetachSharedTitle'))}`;
  }
  if (a?.local) {
    const info = spec.locals?.find((x) => x.id === p.id);
    const st = (info && !info.exists ? ` <span class="ds-stale">${t('notFound')}</span>` : '')
      + (info?.gaps ? ` · <span class="ds-stale" title="${t('specGapsTitle')}">⚠ ${t('specGapsCount', { n: info.gaps })}</span>` : '');
    return `<span class="muted">${t('dsOwnLabel')}</span> <span class="mono">${esc(a.local)}</span>${st}${b('spec-use', t('dsChange'), t('specChangeTitle'))}${b('spec-detach', t('dsDetach'), t('specDetachLocalTitle'))}`;
  }
  return `<span class="muted">—</span>${p.valid ? b('spec-use', t('dsSetUp'), t('specSetUpTitle')) : ''}`;
}

/** Daftar endpoint (bisa dibuka-tutup) dari spec yang berlaku untuk prototype. */
function specOpsHtml(p) {
  const r = spec.ops[p.id];
  if (r === undefined) {
    // Jadwalkan render ulang hanya sekali per permintaan, saat datanya benar-benar tiba.
    if (!spec.loading.has(p.id)) loadSpecOps(p.id).then(render);
    return `<span class="muted">${t('loading')}</span>`;
  }
  if (!r.spec) return `<span class="ds-stale">${esc(r.error ?? '')}</span>`;
  const ops = r.spec.operations;
  if (!ops.length) return `<span class="muted">${t('specNoOps', { title: esc(r.spec.title) })}</span>`;
  const items = ops.map((o) => `<li${o.deprecated ? ' class="dep"' : ''}><span class="m ${esc(o.method.toLowerCase())}">${esc(o.method)}</span><code>${esc(o.path)}</code>${o.summary ? `<span class="muted">${esc(o.summary)}</span>` : ''}</li>`).join('');
  const head = t('specOpsSummary', { n: ops.length, title: esc(r.spec.title), version: r.spec.version ? ` v${esc(r.spec.version)}` : '' });
  return `<details class="spec-ops" data-id="${esc(p.id)}"${spec.open.has(p.id) ? ' open' : ''}><summary>${head}</summary><ul>${items}</ul></details>`;
}
/** Label celah: "GET /produk/{id}", "+ ?q", "+ {diskon}". Sama dengan gapLabel di src/core/apigaps.ts. */
function gapLabel(g) {
  const head = `${g.method} ${g.path}`;
  if (g.kind === 'unknown-param') return `${head} ?${g.names.join(', ?')}`;
  if (g.kind === 'unknown-field') return `${head} {${g.names.join(', ')}}`;
  return head;
}
const proposalEndpoint = (pr) => [pr.method, pr.path].filter(Boolean).join(' ') || pr.operationId || '';

/**
 * Dua arah prototype ↔ API Spec: celah dari mock (request yang tidak cocok spec) dan usulan ke API
 * Spec (komentar `proposal` di API Spec). Pemakai melihat usulannya sendiri; API Spec melihat usulan
 * dan celah semua pemakainya.
 */
function specProposalsHtml(p) {
  const r = spec.ops[p.id];
  if (r === undefined) return `<span class="muted">${t('loading')}</span>`; // dimuat oleh specOpsHtml
  const src = isSpec(p);
  const use = p.manifest?.apiSpec?.use;
  const gaps = (r.gaps ?? []).filter((g) => g.status === 'open');
  const props = (r.proposals ?? []).slice().reverse();
  const gapItems = gaps.slice(0, 10).map((g) => {
    const acts = use && LOCAL
      ? ` <button type="button" class="btn sm ghost" data-act="spec-propose" data-id="${esc(p.id)}" data-gap="${esc(g.id)}" title="${t('specProposeGapTitle')}">${t('specProposeGap')}</button><button type="button" class="btn sm ghost" data-act="gap-ignore" data-id="${esc(p.id)}" data-gap="${esc(g.id)}">${t('specGapIgnore')}</button>`
      : '';
    const from = src && g.from ? `<button type="button" class="ds-link" data-act="select" data-id="${esc(g.from)}">${esc(g.from)}</button> ` : '';
    return `<li title="${esc(g.sample)}"><code class="pid">${esc(g.id)}</code>${from}<code>${esc(gapLabel(g))}</code><span class="muted">${g.count}×</span>${acts}</li>`;
  }).join('');
  const propItems = props.slice(0, 10).map((c) => {
    const st = c.status === 'resolved' ? ['done', t('specPropDone')] : c.waitingFor === 'user' ? ['user', t('specPropWaitUser')] : ['agent', t('specPropWaitAgent')];
    const ep = proposalEndpoint(c.proposal);
    const link = src
      ? `<button type="button" class="ds-link" data-act="select" data-id="${esc(c.proposal.from)}" title="${t('specPropOpenFrom')}">${esc(c.proposal.from)}</button>`
      : `<button type="button" class="ds-link" data-act="select" data-id="${esc(use)}" title="${t('specPropOpenSpec')}">${esc(use)}</button>`;
    return `<li><code class="pid">${esc(c.id)}</code><span class="cm-wait prop-st ${st[0]}">${st[1]}</span>${link}${ep ? `<code>${esc(ep)}</code>` : ''}${c.proposal.draft && c.status === 'open' ? `<span class="type-tag spec" title="${t('specPropDraftTitle')}">${t('specPropDraft')}</span>` : ''}<span class="muted prop-text">${esc(snippet(markdownToPlain(c.text), 120))}</span></li>`;
  }).join('');
  if (!gapItems && !propItems) {
    if (p.manifest?.apiSpec?.local) return `<span class="muted">${t('specNoGapsLocal')}</span>`;
    return `<span class="muted">${src ? t('specNoProposalsSpec') : t('specNoProposalsUse')}</span>`;
  }
  return `${gapItems ? `<div class="spec-props-h">${t('specGapsHead', { n: gaps.length })}</div><ul class="spec-props">${gapItems}</ul>` : ''}`
    + `${propItems ? `<div class="spec-props-h">${t('specProposalsHead', { n: props.length })}</div><ul class="spec-props">${propItems}</ul>` : ''}`;
}

// ---------- Ajukan ke API Spec (dialog) ----------
const prop = { for: null };
function openProposeDialog(p, gapId = '', withCopy = false) {
  if (!LOCAL) return toast(RO_TITLE, true);
  const use = p.manifest?.apiSpec?.use;
  if (!use) return;
  prop.for = p.id;
  $('#prop-form').reset();
  $('#prop-err').hidden = true;
  $('#prop-sub').textContent = t('proposeSub', { name: p.name, spec: use });
  const gaps = (spec.ops[p.id]?.gaps ?? []).filter((g) => g.status === 'open');
  $('#prop-gap').innerHTML = `<option value="">${t('proposeGapNone')}</option>${gaps.map((g) => `<option value="${esc(g.id)}">${esc(g.id)} · ${esc(gapLabel(g))} (${g.count}×)</option>`).join('')}`;
  $('#prop-gap').value = gaps.some((g) => g.id === gapId) ? gapId : '';
  $('#prop-gap-row').hidden = !gaps.length;
  // Salinan yang diubah langsung di prototype ini: perbedaannya bisa ikut diajukan.
  const changed = !!spec.list?.find((x) => x.id === use)?.consumers.find((c) => c.id === p.id)?.changedHere;
  $('#prop-copy-row').hidden = !changed;
  $('#prop-copy').checked = changed && withCopy;
  $('#dlg-propose').showModal();
  $('#prop-text').focus();
}
$('#prop-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = byId(prop.for);
  if (!p) return $('#dlg-propose').close();
  const body = {
    text: $('#prop-text').value.trim(),
    endpoint: $('#prop-endpoint').value.trim(),
    gap: $('#prop-gap').value,
    copy: !$('#prop-copy-row').hidden && $('#prop-copy').checked,
    spec: $('#prop-spec').value.trim(),
  };
  const err = $('#prop-err');
  err.hidden = true;
  if (!body.text && !body.gap && !body.copy && !body.spec) {
    err.textContent = t('proposeNeedText');
    err.hidden = false;
    return;
  }
  const go = $('#prop-go');
  go.disabled = true;
  try {
    const r = await api('POST', `/api/prototypes/${enc(p.id)}/api-spec/propose`, body);
    $('#dlg-propose').close();
    toast(t('specProposed', { comment: r.comment.id, spec: r.apiSpec }));
    spec.ops = {};
    await loadApiSpecs();
    refresh(true);
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    go.disabled = false;
  }
});
async function ignoreGap(p, gid) {
  return specAction(p, async () => {
    await api('PATCH', `/api/prototypes/${enc(p.id)}/api-spec/gaps/${enc(gid)}`, { status: 'ignored' });
    toast(t('specGapIgnored', { gap: gid }));
  });
}

// Ingat buka/tutup daftar endpoint agar tidak tertutup lagi saat panel diperbarui.
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.classList.contains('spec-ops')) return;
  if (d.open) spec.open.add(d.dataset.id); else spec.open.delete(d.dataset.id);
}, true);

async function specAction(p, fn) {
  const key = `spec:${p.id}`;
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  render();
  try { await fn(); } catch (err) { toast(err.message, true); } finally {
    ui.busy.delete(key);
    spec.ops = {};
    await loadApiSpecs();
    await refresh(true);
  }
}
/** Satu baris pratinjau dampak per pemakai (dialog sebelum sinkron). */
function specImpactLine(r) {
  const i = r.impact;
  const ver = r.fromVersion !== r.toVersion && (r.fromVersion || r.toVersion) ? ` (${r.fromVersion ?? '?'} → ${r.toVersion ?? '?'})` : '';
  const counts = t('specImpactCounts', { breaking: i.counts.breaking, warning: i.counts.warning, safe: i.counts.safe });
  const kept = r.action === 'kept' ? ` · ${t('copyChangedHere')}` : '';
  if (!i.affected.length) return `${r.id}${ver}: ${counts}${kept} · ${t('specImpactNotUsed')}`;
  return `${r.id}${ver}: ${counts}${kept} · ${t('specImpactUsed', { endpoints: i.affected.slice(0, 4).join(', ') + (i.affected.length > 4 ? ' …' : '') })}`;
}

function specSync(p, force = false) {
  return specAction(p, async () => {
    const url = `/api/prototypes/${enc(p.id)}/api-spec/sync`;
    // Pratinjau dulu: bila ada perubahan breaking/perlu dicek, tampilkan dampaknya per pemakai.
    const preview = (await api('POST', url, { dryRun: true, ...(force ? { force: true } : {}) })).results;
    const risky = preview.filter((r) => r.impact && (r.impact.counts.breaking || r.impact.counts.warning));
    if (risky.length) {
      const notify = risky.filter((r) => r.impact.affected.length && (r.action === 'updated'));
      const ok = await confirmDialog({
        title: t('specImpactTitle', { name: p.name }),
        body: notify.length ? t('specImpactBodyNotify', { ids: notify.map((r) => r.id).join(', ') }) : t('specImpactBody'),
        list: risky.map(specImpactLine),
        ok: t('dsSyncBtn'),
        tone: 'primary',
      });
      if (!ok) return;
    }
    const { results } = await api('POST', url, force ? { force: true } : {});
    const failed = results.filter((r) => r.error);
    const changed = results.filter((r) => r.action === 'created' || r.action === 'updated');
    const kept = results.filter((r) => r.action === 'kept');
    const noticed = results.filter((r) => r.notice);
    if (failed.length) toast(t('dsSyncFailed', { list: failed.map((r) => `${r.id} (${r.error})`).join(', ') }), true);
    else if (!results.length) toast(t('specNoConsumers'));
    else toast(changed.length ? t('specSyncedTo', { ids: changed.map((r) => r.id).join(', ') }) : t('dsAllCopiesUpToDate'));
    if (noticed.length) toast(t('specNoticeToast', { list: noticed.map((r) => `${r.id} (${r.notice.comment})`).join(', ') }));
    if (kept.length) toast(t('copyKeptToast', { ids: kept.map((r) => r.id).join(', ') }), true);
  });
}
function specDocs(p) {
  return specAction(p, async () => {
    const r = await api('POST', `/api/prototypes/${enc(p.id)}/api-spec/docs`);
    const changed = r.files.filter((f) => f.action === 'updated' || f.action === 'created').map((f) => f.file);
    toast(changed.length ? t('specDocsUpdated', { files: changed.join(', ') }) : t('dsAllCopiesUpToDate'));
    if (changed.length && p.id === ui.selected) { previewNonce++; render(); } // muat ulang pratinjau docs
  });
}
async function specDetach(p) {
  const a = p.manifest?.apiSpec ?? {};
  const ok = await confirmDialog({
    title: t('specDetachConfirmTitle', { name: p.name }),
    body: a.local ? t('specDetachConfirmLocal', { file: a.local }) : t('specDetachConfirmShared', { id: a.use, dir: a.dir ?? 'api' }),
    ok: t('dsDetach'),
  });
  if (!ok) return;
  return specAction(p, async () => {
    await api('DELETE', `/api/prototypes/${enc(p.id)}/api-spec`);
    toast(a.local ? t('specDetachedLocal', { name: p.name }) : t('specDetachedShared', { name: p.name, id: a.use }));
  });
}
async function openSpecDialog(p) {
  if (!LOCAL) return toast(RO_TITLE, true);
  await loadApiSpecs();
  const cur = p.manifest?.apiSpec ?? {};
  const opts = (spec.list ?? []).filter((x) => x.id !== p.id);
  spec.dlgFor = p.id;
  $('#spec-form').reset();
  $('#spec-err').hidden = true;
  $('#spec-sub').textContent = t('specDialogSub', { name: p.name });
  $('#spec-pick').innerHTML = opts.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${esc(x.id)})</option>`).join('');
  if (cur.use && opts.some((x) => x.id === cur.use)) $('#spec-pick').value = cur.use;
  $('#spec-dir').value = cur.use && cur.dir ? cur.dir : '';
  $('#spec-none').hidden = opts.length > 0;
  $('#spec-pick-row').hidden = $('#spec-dir-row').hidden = !opts.length;
  $('#spec-file').value = cur.local ?? '';
  spec.cands = [];
  renderSpecCands();
  setSpecMode(cur.local || !opts.length ? 'local' : 'shared');
  $('#dlg-spec').showModal();
  api('GET', `/api/prototypes/${enc(p.id)}/api-spec/candidates`).then((r) => {
    if (spec.dlgFor !== p.id) return;
    spec.cands = r.candidates;
    renderSpecCands();
  }).catch(() => {});
}
function renderSpecCands() {
  const cur = $('#spec-file').value.trim();
  $('#spec-cands').innerHTML = spec.cands.length
    ? `<span class="lbl">${t('specCandidates')}</span>${spec.cands.map((x) => `<button type="button" class="ds-cand" data-path="${esc(x)}" aria-pressed="${x === cur}">${esc(x)}</button>`).join('')}`
    : '';
}
function setSpecMode(m) {
  spec.mode = m;
  for (const b of $$('#spec-mode button')) b.setAttribute('aria-pressed', String(b.dataset.val === m));
  $('#spec-shared').hidden = m !== 'shared';
  $('#spec-local').hidden = m !== 'local';
  $('#spec-go').disabled = m === 'shared' && !(spec.list ?? []).some((x) => x.id !== spec.dlgFor);
}
$('#spec-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-val]');
  if (b) setSpecMode(b.dataset.val);
});
$('#spec-cands').addEventListener('click', (e) => {
  const b = e.target.closest('.ds-cand');
  if (!b) return;
  $('#spec-file').value = b.dataset.path;
  renderSpecCands();
});
$('#spec-file').addEventListener('input', renderSpecCands);
$('#spec-file-browse').addEventListener('click', async (e) => {
  const p = byId(spec.dlgFor);
  if (!p) return;
  const paths = await pickFromOs(e.currentTarget, 'file', { title: t('pickSpecFile'), initial: p.path });
  if (!paths?.length) return;
  const rel = relInside(p.path, paths[0]);
  if (!rel) return toast(t('mustBeInside', { path: p.path }), true);
  $('#spec-file').value = rel;
  renderSpecCands();
});
$('#spec-dir-browse').addEventListener('click', async (e) => {
  const p = byId(spec.dlgFor);
  if (!p) return;
  const paths = await pickFromOs(e.currentTarget, 'folder', { title: t('pickSpecCopyFolder'), initial: p.path });
  if (!paths?.length) return;
  const rel = relInside(p.path, paths[0]);
  if (!rel) return toast(rel === '' ? t('pickSubfolder') : t('mustBeInside', { path: p.path }), true);
  $('#spec-dir').value = rel;
});
$('#spec-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = byId(spec.dlgFor);
  if (!p) return $('#dlg-spec').close();
  const go = $('#spec-go');
  go.disabled = true;
  $('#spec-err').hidden = true;
  try {
    if (spec.mode === 'local') {
      const file = $('#spec-file').value.trim();
      if (!file) throw new Error(t('specNeedFile'));
      const r = await api('PUT', `/api/prototypes/${enc(p.id)}/api-spec`, { local: file });
      $('#dlg-spec').close();
      if (!r.exists) toast(t('specLocalMissing', { file: r.file }), true);
      else if (r.error) toast(t('specLocalInvalid', { file: r.file, error: r.error }), true);
      else toast(t('specLocalSet', { name: p.name, file: r.file, n: r.operations }));
    } else {
      const body = { id: $('#spec-pick').value };
      const dir = $('#spec-dir').value.trim();
      if (dir) body.dir = dir;
      const r = await api('PUT', `/api/prototypes/${enc(p.id)}/api-spec`, body);
      $('#dlg-spec').close();
      toast(t('specUsing', { name: p.name, id: r.apiSpec, file: r.file }));
    }
    spec.ops = {};
    await loadApiSpecs();
    refresh(true);
  } catch (err) {
    const el = $('#spec-err');
    el.textContent = err.message;
    el.hidden = false;
  } finally {
    go.disabled = false;
  }
});
$$('#dlg-spec [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-spec').close()));
$$('#dlg-propose [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-propose').close()));

// ---------- Ekspor halaman (PNG / JPG / PDF) ----------
// Dirender ulang oleh daemon dengan Edge/Chrome headless (GET /api/prototypes/:id/export) pada
// ukuran jendela pratinjau saat ini, jadi hasilnya sama dengan yang tampil tetapi bisa seluruh halaman.
const ex = {
  id: null,
  format: readPref('prototyper:ex-format', 'png'),
  // Area diingat terpisah: desktop = seluruh halaman; tablet/mobile = bingkai perangkat saja (portrait/landscape)
  areas: { desktop: readPref('prototyper:ex-area-desktop', 'full'), device: readPref('prototyper:ex-area-device', 'view') },
  scale: readPref('prototyper:ex-scale', '2'),
  paper: readPref('prototyper:ex-paper', 'screen'),
  busy: false,
};
const exAreaKey = () => (deviceSize() ? 'device' : 'desktop');
const exArea = () => ex.areas[exAreaKey()];
const canCopyImage = () => window.isSecureContext && 'ClipboardItem' in window && !!navigator.clipboard?.write;
/** Ukuran jendela yang dipakai pratinjau sekarang (px CSS, sebelum diperkecil). */
function exportSize() {
  const sz = deviceSize();
  if (sz) return { ...sz, mobile: true, label: `${DEVICES[ui.device].label} ${ui.landscape ? 'landscape' : 'portrait'}` };
  const f = $('#d-view iframe');
  const w = f?.offsetWidth || DESKTOP_W, h = f?.offsetHeight || 800;
  return { w: Math.max(DESKTOP_MIN, w), h: Math.max(480, h), mobile: false, label: DEVICES.desktop.label };
}
function openExport(p) {
  if (!p || p.status !== 'running') return toast(t('exportNeedRunning'), true);
  ex.id = p.id;
  $('#ex-page').value = embed.page ?? cm.pages[p.id] ?? '/';
  $('#ex-err').hidden = true;
  applyExport();
  $('#dlg-export').showModal();
}
function applyExport() {
  const pdf = ex.format === 'pdf';
  const p = byId(ex.id);
  const seg = (sel, v) => { for (const b of $$(`${sel} button`)) b.setAttribute('aria-pressed', String(b.dataset.val === v)); };
  const sz = exportSize();
  const area = exArea();
  const a4 = pdf && ex.paper === 'a4';
  const k = pdf ? 1 : Number(ex.scale);
  const result = a4 ? t('exResultA4')
    : area === 'full' ? t('exResultFull', { w: sz.w * k })
    : `${sz.w * k}×${sz.h * k} px`;
  $('#ex-sub').textContent = t('exSub', { name: p?.name ?? '', label: sz.label, size: `${sz.w}×${sz.h}`, result });
  seg('#ex-format', ex.format); seg('#ex-area', area); seg('#ex-scale', ex.scale); seg('#ex-paper', ex.paper);
  $('#ex-scale-row').hidden = pdf;
  $('#ex-paper-row').hidden = !pdf;
  $('#ex-area-row').hidden = a4;
  $('#ex-copy').hidden = ex.format !== 'png' || !canCopyImage();
  $('#ex-hint').textContent = [
    pdf && ex.paper === 'a4' ? t('exHintA4') : '',
    p?.type === 'command' && embed.page === null ? t('exHintCommand') : '',
    t('exHintState'),
  ].filter(Boolean).join(' ');
  for (const b of ['#ex-go', '#ex-copy']) $(b).disabled = ex.busy;
  $('#ex-go').textContent = ex.busy ? t('exporting') : t('download');
}
$('#ex-area').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-val]');
  if (!b) return;
  const key = exAreaKey();
  ex.areas[key] = b.dataset.val;
  writePref(`prototyper:ex-area-${key}`, b.dataset.val);
  applyExport();
});
for (const [sel, key] of [['#ex-format', 'format'], ['#ex-scale', 'scale'], ['#ex-paper', 'paper']]) {
  $(sel).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-val]');
    if (!b) return;
    ex[key] = b.dataset.val;
    writePref(`prototyper:ex-${key}`, ex[key]);
    applyExport();
  });
}
const snapWaits = new Map();
let snapSeq = 0;
/** Keadaan pratinjau (skema warna, atribut tema, local/sessionStorage kecil) dari embed.js; null bila tak ada embed. */
function previewSnapshot() {
  if (!embed.origin) return Promise.resolve(null);
  const req = ++snapSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { snapWaits.delete(req); resolve(null); }, 1000);
    snapWaits.set(req, (d) => { clearTimeout(timer); resolve(d); });
    sendEmbed('prototyper:snapshot', { req });
  });
}
/** Skema warna yang diterima iframe pratinjau: mengikuti tema Web UI (color-scheme), atau sistem bila otomatis. */
const uiScheme = () => (ui.theme === 'light' || ui.theme === 'dark' ? ui.theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
async function fetchExport() {
  const sz = exportSize();
  const snap = await previewSnapshot();
  const state = snap ? { html: snap.html, body: snap.body, storage: snap.storage, session: snap.session } : null;
  const q = new URLSearchParams({
    format: ex.format,
    path: $('#ex-page').value.trim() || '/',
    width: String(sz.w),
    height: String(sz.h),
    mobile: sz.mobile ? '1' : '0',
    full: exArea() === 'full' ? '1' : '0',
    scale: ex.scale,
    paper: ex.paper,
    scheme: snap?.scheme === 'dark' || snap?.scheme === 'light' ? snap.scheme : uiScheme(),
  });
  if (state) q.set('state', JSON.stringify(state));
  const res = await fetch(`/api/prototypes/${enc(ex.id)}/export?${q}`);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error?.message ?? `HTTP ${res.status}`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${ex.id}.${ex.format}`;
  return { blob: await res.blob(), name, truncated: res.headers.get('x-prototyper-truncated') === '1' };
}
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
async function runExport(copy) {
  if (ex.busy) return;
  ex.busy = true; $('#ex-err').hidden = true; applyExport();
  try {
    const r = await fetchExport();
    if (copy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': r.blob })]);
      toast(t('imageCopied'));
    } else {
      saveBlob(r.blob, r.name);
      toast(t('downloaded', { name: r.name }));
    }
    if (r.truncated) toast(t('exTruncated'), true);
    $('#dlg-export').close();
  } catch (err) {
    $('#ex-err').textContent = err.message;
    $('#ex-err').hidden = false;
  } finally {
    ex.busy = false; applyExport();
  }
}
$('#ex-form').addEventListener('submit', (e) => { e.preventDefault(); runExport(false); });
$('#ex-copy').addEventListener('click', () => runExport(true));
$$('#dlg-export [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-export').close()));

$$('#dlg-ds [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-ds').close()));

// ---------- Pilih file/folder lewat dialog OS ----------
// Browser tidak bisa memberi path lengkap, jadi daemon (di komputer yang sama) yang membuka dialog
// bawaan sistem lewat POST /api/pick. Dialog bisa muncul di belakang browser bila fokus tertahan.
async function pickFromOs(btn, kind, { title, initial, multiple } = {}) {
  if (!LOCAL) { toast(RO_TITLE, true); return null; }
  if (btn) btn.setAttribute('aria-busy', 'true');
  const timer = setTimeout(() => toast(t('pickerOpened')), 2500);
  try {
    const r = await api('POST', '/api/pick', { kind, ...(title ? { title } : {}), ...(initial ? { initial } : {}), ...(multiple ? { multiple: true } : {}) });
    return r.cancelled ? null : r.paths;
  } catch (err) {
    toast(err.message, true);
    return null;
  } finally {
    clearTimeout(timer);
    if (btn) btn.removeAttribute('aria-busy');
  }
}
const winPath = (s) => /^[a-zA-Z]:[\\/]|^\\\\/.test(s);
const sepOf = (s) => (winPath(s) ? '\\' : '/');
/** Path relatif (pakai "/") bila `abs` berada di dalam `base`; '' bila sama; null bila di luar. */
function relInside(base, abs) {
  const norm = (s) => s.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  const ci = winPath(base);
  const b = norm(base), a = norm(abs);
  const eq = (x, y) => (ci ? x.toLowerCase() === y.toLowerCase() : x === y);
  if (eq(a, b)) return '';
  const pre = a.slice(0, b.length + 1);
  return eq(pre, `${b}/`) ? a.slice(b.length + 1) : null;
}

$('#add-browse').addEventListener('click', async (e) => {
  const cur = $('#add-path').value.trim();
  const paths = await pickFromOs(e.currentTarget, 'folder', { title: t('pickPrototypeFolder'), ...(cur ? { initial: cur } : {}) });
  if (!paths?.length) return;
  $('#add-path').value = paths[0];
  $('#add-form').requestSubmit(); // langsung periksa folder (langkah berikutnya)
});

// Dialog Baru: folder yang dipilih = folder induk; prototype dibuat di <induk>/<id>.
$('#new-browse').addEventListener('click', async (e) => {
  const paths = await pickFromOs(e.currentTarget, 'folder', { title: t('pickParentFolder'), ...(nwParent() ? { initial: nwParent() } : {}) });
  if (!paths?.length) return;
  nw.parent = paths[0];
  newDirFromParent();
  if (!$('#new-id').value.trim()) $('#new-id').focus();
});
function newDirFromParent() {
  if (!nw.parent) return;
  const id = $('#new-id').value.trim();
  $('#new-dir').value = id ? `${nw.parent}${sepOf(nw.parent)}${id}` : nw.parent;
}
$('#new-dir').addEventListener('input', () => { nw.parent = null; }); // diketik manual: jangan diubah lagi

/** Tambahkan path hasil dialog ke daftar lokasi desain sistem sendiri (relatif ke folder prototype). */
async function dsAddLocal(btn, kind) {
  const p = byId(ds.dlgFor);
  if (!p) return;
  const paths = await pickFromOs(btn, kind, { title: kind === 'folder' ? t('pickDsFolder') : t('pickDsFile'), initial: p.path, multiple: kind === 'file' });
  if (!paths?.length) return;
  const rels = paths.map((x) => relInside(p.path, x));
  const outside = paths.filter((_, i) => !rels[i]);
  const add = rels.filter(Boolean);
  if (add.length) {
    const cur = dsPaths();
    $('#ds-paths').value = [...cur, ...add.filter((x) => !cur.includes(x))].join('\n');
    renderDsCands();
  }
  if (outside.length) toast(t('mustBeInsideList', { path: p.path, list: outside.join(', ') }), true);
}
$('#ds-add-file').addEventListener('click', (e) => dsAddLocal(e.currentTarget, 'file'));
$('#ds-add-folder').addEventListener('click', (e) => dsAddLocal(e.currentTarget, 'folder'));
$('#ds-dir-browse').addEventListener('click', async (e) => {
  const p = byId(ds.dlgFor);
  if (!p) return;
  const paths = await pickFromOs(e.currentTarget, 'folder', { title: t('pickDsCopyFolder'), initial: p.path });
  if (!paths?.length) return;
  const rel = relInside(p.path, paths[0]);
  if (!rel) return toast(rel === '' ? t('pickSubfolder') : t('mustBeInside', { path: p.path }), true);
  $('#ds-dir').value = rel;
});

// ---------- Dialog buat prototype baru ----------
const nw = { template: 'static', workspace: '', dsWorkspace: '', apiWorkspace: '', tags: [] };
/** Folder induk default untuk template terpilih: desain sistem dan API Spec dipisah dari prototype. */
const nwParent = () => (nw.template === 'design-system' ? nw.dsWorkspace || nw.workspace
  : nw.template === 'api-spec' ? nw.apiWorkspace || nw.workspace
  : nw.workspace);

function openNew(template = 'static') {
  if (!LOCAL) return toast(RO_TITLE, true);
  $('#new-form').reset();
  $('#new-err').hidden = true;
  nw.parent = null;
  nw.tags = [];
  renderNewTags();
  fillNewDs();
  fillNewSpec();
  setTemplate(template);
  $('#dlg-new').showModal();
  $('#new-id').focus();
  loadDesignSystems().then(() => { fillNewDs(); setTemplate(nw.template); });
  loadApiSpecs().then(() => { fillNewSpec(); setTemplate(nw.template); });
}
/** Pilihan API Spec di dialog Baru; pilihan yang sedang dipilih dipertahankan. */
function fillNewSpec() {
  const sel = $('#new-spec');
  const cur = sel.value;
  sel.innerHTML = `<option value="">${t('noApiSpec')}</option>` + (spec.list ?? []).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${esc(x.id)})</option>`).join('');
  sel.value = (spec.list ?? []).some((x) => x.id === cur) ? cur : '';
}
/** Pilihan desain sistem di dialog Baru; pilihan yang sedang dipilih dipertahankan. */
function fillNewDs() {
  const sel = $('#new-ds');
  const cur = sel.value;
  sel.innerHTML = `<option value="">${t('noDesignSystem')}</option>` + (ds.list ?? []).map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(d.id)})</option>`).join('');
  sel.value = (ds.list ?? []).some((d) => d.id === cur) ? cur : '';
}
function setTemplate(tpl) {
  nw.template = tpl;
  for (const b of $$('#new-tpl button')) b.setAttribute('aria-pressed', String(b.dataset.val === tpl));
  $('#new-html-row').hidden = tpl !== 'static';
  $('#new-install-row').hidden = !tpl.startsWith('vite');
  $('#new-ds-row').hidden = tpl === 'design-system' || tpl === 'api-spec' || !ds.list?.length;
  $('#new-spec-row').hidden = tpl === 'design-system' || tpl === 'api-spec' || !spec.list?.length;
  newHint();
}
function newHint() {
  const id = $('#new-id').value.trim() || '<id>';
  const base = nwParent();
  const sep = base.includes('\\') ? '\\' : '/';
  $('#new-dir').placeholder = base ? `${base}${sep}${id}` : '';
  $('#new-hint').textContent = nw.template === 'design-system'
    ? t('newHintDs')
    : nw.template === 'api-spec'
    ? t('newHintSpec')
    : nw.template === 'static'
      ? t('newHintStatic')
      : t('newHintVite');
}
function showNewErr(message, details = []) {
  const el = $('#new-err');
  el.innerHTML = esc(message) + (details.length ? `<ul>${details.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  el.hidden = false;
}
$('#new-tpl').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-val]');
  if (b) setTemplate(b.dataset.val);
});
$('#new-id').addEventListener('input', () => { newHint(); newDirFromParent(); });
$('#new-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const go = $('#new-go');
  const id = $('#new-id').value.trim();
  if (!id) return $('#new-id').focus();
  const body = { id, template: nw.template };
  const name = $('#new-name').value.trim();
  const dir = $('#new-dir').value.trim();
  const description = $('#new-desc').value.trim();
  commitNewTag(); // teks tag yang belum ditambahkan ikut tersimpan
  if (name) body.name = name;
  if (description) body.description = description;
  if (nw.tags.length) body.tags = nw.tags;
  if (dir) body.dir = dir;
  if (nw.template.startsWith('vite')) body.install = $('#new-install').checked;
  const dsId = $('#new-ds').value;
  if (dsId && nw.template !== 'design-system' && nw.template !== 'api-spec') body.designSystem = dsId;
  const specId = $('#new-spec').value;
  if (specId && nw.template !== 'design-system' && nw.template !== 'api-spec') body.apiSpec = specId;
  const file = nw.template === 'static' ? $('#new-html').files[0] : null;
  $('#new-err').hidden = true;
  go.disabled = true;
  const label = go.textContent;
  try {
    if (file) body.html = await file.text();
    if (body.install) go.textContent = t('creatingInstall');
    const r = await api('POST', '/api/prototypes/new', body);
    $('#dlg-new').close();
    ui.selected = r.id;
    if (r.install && !r.install.ok) toast(t('createdInstallFailed', { id: r.id, code: r.install.exitCode }), true);
    else if (r.designSystem?.link?.action === 'skipped' && r.designSystem.link.note) toast(t('createdNote', { id: r.id, note: r.designSystem.link.note }), true);
    else toast(t('createdAt', { id: r.id, path: r.path }));
    if (r.designSystem || r.template === 'design-system') await loadDesignSystems();
    if (r.apiSpec || r.template === 'api-spec') await loadApiSpecs();
    refresh(true);
  } catch (err) {
    showNewErr(err.message, err.details);
  } finally {
    go.disabled = false;
    go.textContent = label;
  }
});
$$('#dlg-new [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-new').close()));

// ---------- Input tag di dialog Baru: Tab/Enter/koma menambah tag, Backspace menghapus yang terakhir ----------
function renderNewTags() {
  $('#new-tag-chips').innerHTML = nw.tags.map((tag, i) => `<span class="tag tag-chip">#${esc(tag)}<button type="button" data-rm-tag="${i}" title="${t('removeTag', { tag: esc(tag) })}" aria-label="${t('removeTag', { tag: esc(tag) })}">✕</button></span>`).join('');
  $('#new-tag-input').placeholder = nw.tags.length ? '' : t('newTagsPlaceholder');
  $('#new-tag-list').innerHTML = tagSuggestions(list, nw.tags).map((tag) => `<option value="${esc(tag)}"></option>`).join('');
}
/** Tambahkan isi kotak input sebagai tag; true bila ada teks yang diproses. */
function commitNewTag() {
  const input = $('#new-tag-input');
  const raw = input.value;
  if (!raw.trim()) return false;
  nw.tags = addTags(nw.tags, raw);
  input.value = '';
  renderNewTags();
  return true;
}
$('#new-tag-input').addEventListener('keydown', (e) => {
  const input = e.currentTarget;
  // Tab dengan kotak kosong = pindah ke kolom berikutnya seperti biasa.
  if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'Enter' || e.key === ',') {
    if (commitNewTag()) e.preventDefault();
    else if (e.key === ',') e.preventDefault();
    return;
  }
  if (e.key === 'Backspace' && !input.value && nw.tags.length) {
    e.preventDefault();
    nw.tags = nw.tags.slice(0, -1);
    renderNewTags();
  }
});
// Tempel "a, b, c" → langsung jadi beberapa tag.
$('#new-tag-input').addEventListener('input', (e) => { if (e.currentTarget.value.includes(',')) commitNewTag(); });
$('#new-tags').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm-tag]');
  if (rm) {
    nw.tags = nw.tags.filter((_, i) => i !== Number(rm.dataset.rmTag));
    renderNewTags();
  }
  $('#new-tag-input').focus();
});

// ---------- Palet perintah ----------
let cmdItems = [];
let cmdSel = 0;
function commands() {
  const out = [];
  const GEN = t('cmdGroupGeneral');
  const VIEW = t('cmdGroupView');
  if (LOCAL) {
    out.push({ ic: '⌂', label: t('home'), grp: GEN, run: () => select('') });
    out.push({ ic: '+', label: t('cmdNewPrototype'), grp: GEN, run: () => openNew() });
    out.push({ ic: '◇', label: t('cmdNewDs'), grp: GEN, run: () => openNew('design-system') });
    out.push({ ic: '⇄', label: t('cmdNewSpec'), grp: GEN, run: () => openNew('api-spec') });
    out.push({ ic: '⇲', label: t('cmdRegister'), grp: GEN, run: () => openAdd() });
  }
  for (const p of list) {
    out.push({ ic: '→', label: t('cmdOpen', { name: p.name }), grp: p.id, run: () => select(p.id) });
    if (LOCAL && !p.valid) out.push({ ic: '!', label: t('cmdFixManifest', { name: p.name }), grp: p.id, run: () => openManifestEditor(p) });
    if (LOCAL && p.manifest?.designSystem) out.push({ ic: '◇', label: p.manifest.designSystem.source ? t('cmdDsPush', { name: p.name }) : t('cmdDsSync', { name: p.name }), grp: p.id, run: () => dsSync(p) });
    const as = p.manifest?.apiSpec;
    if (LOCAL && (as?.source || as?.use)) out.push({ ic: '⇄', label: as.source ? t('cmdSpecPush', { name: p.name }) : t('cmdSpecSync', { name: p.name }), grp: p.id, run: () => specSync(p) });
    if (EDIT && p.valid) {
      if (isActive(p)) {
        out.push({ ic: '■', label: t('cmdStop', { name: p.name }), grp: p.id, run: () => run('stop', p) });
        out.push({ ic: '↻', label: t('cmdRestart', { name: p.name }), grp: p.id, run: () => run('restart', p) });
      } else out.push({ ic: '▶', label: t('cmdStart', { name: p.name }), grp: p.id, run: () => run('start', p) });
    }
    if (openUrl(p)) out.push({ ic: '↗', label: t('cmdOpenTab', { name: p.name }), grp: p.id, run: () => window.open(openUrl(p), '_blank', 'noopener') });
  }
  out.push({ ic: '◐', label: t('cmdTheme'), grp: VIEW, run: () => setTheme({ auto: 'light', light: 'dark', dark: 'auto' }[ui.theme] ?? 'auto') });
  out.push({ ic: '◧', label: t('cmdAppearance'), grp: VIEW, run: () => openThemeDialog() });
  out.push({ ic: '▦', label: ui.style === 'carbon' ? t('cmdStyleDefault') : t('cmdStyleCarbon'), grp: VIEW, run: () => setStyle(ui.style === 'carbon' ? 'default' : 'carbon') });
  out.push({ ic: '文', label: t('cmdLanguage', { current: langLabel() }), grp: VIEW, run: () => openLangDialog() });
  out.push({ ic: '⇤', label: ui.sidePinned ? t('cmdSideAuto') : t('cmdSidePin'), grp: VIEW, run: () => setSidePinned(!ui.sidePinned) });
  out.push({ ic: '⇥', label: ui.panelHidden ? t('cmdPanelShow') : t('cmdPanelHide'), grp: VIEW, run: () => setPanelHidden(!ui.panelHidden) });
  if (LOCAL) out.push({ ic: '⏻', label: t('shutdownTitle'), grp: GEN, run: () => confirmShutdown() });
  out.push({ ic: '⇡', label: upd.info?.available ? t('cmdInstallUpdate', { v: upd.info.latest }) : t('cmdCheckUpdate'), grp: GEN, run: () => { openUpdateDialog(); if (!upd.info?.available) loadUpdate(true); } });
  out.push({ ic: '✦', label: t('agentGearTitle'), grp: GEN, run: () => openAgentsDialog() });
  if (LOCAL) out.push({ ic: '▯', label: t('phoneTitle'), grp: GEN, run: () => openPhoneDialog() });
  if (LOCAL && list.length) out.push({ ic: '↻', label: t('cmdSyncAllInstr'), grp: GEN, run: () => syncAllInstructions() });
  for (const [k, d] of Object.entries(DEVICES)) {
    if (k !== ui.device) out.push({ ic: '▭', label: t('cmdPreviewDevice', { label: `${d.label}${d.w ? ` (${d.w}×${d.h})` : ''}` }), grp: VIEW, run: () => setDevice(k) });
  }
  if (deviceSize()) out.push({ ic: '⟳', label: t(ui.landscape ? 'cmdRotatePortrait' : 'cmdRotateLandscape'), grp: VIEW, run: () => setLandscape(!ui.landscape) });
  const sel = byId(ui.selected);
  if (sel?.status === 'running' && openUrl(sel)) out.push({ ic: '⤓', label: t('cmdExport', { name: sel.name }), grp: sel.id, run: () => openExport(sel) });
  out.push({ ic: '▢', label: ui.preview ? t('hidePreview') : t('showPreview'), grp: VIEW, run: togglePreview });
  return out;
}
function openPalette() {
  const d = $('#dlg-cmd');
  if (!d.open) d.showModal();
  $('#cmd-q').value = '';
  cmdSel = 0;
  renderPalette();
  $('#cmd-q').focus();
}
function renderPalette() {
  const q = $('#cmd-q').value.trim().toLowerCase();
  cmdItems = commands().filter((c) => !q || q.split(/\s+/).every((w) => `${c.label} ${c.grp}`.toLowerCase().includes(w)));
  cmdSel = Math.min(cmdSel, Math.max(0, cmdItems.length - 1));
  $('#cmd-list').innerHTML = cmdItems.length
    ? cmdItems.map((c, i) => `<li role="option" data-i="${i}" aria-selected="${i === cmdSel}"><span class="ic">${c.ic}</span>${esc(c.label)}<span class="grp">${esc(c.grp)}</span></li>`).join('')
    : `<li class="none">${t('cmdNone')}</li>`;
  $('#cmd-list [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function execCmd(i) { const c = cmdItems[i]; if (!c) return; $('#dlg-cmd').close(); c.run(); }
$('#cmd-q').addEventListener('input', () => { cmdSel = 0; renderPalette(); });
$('#cmd-q').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { cmdSel = Math.min(cmdItems.length - 1, cmdSel + 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { cmdSel = Math.max(0, cmdSel - 1); renderPalette(); e.preventDefault(); }
  else if (e.key === 'Enter') { e.preventDefault(); execCmd(cmdSel); }
});
$('#cmd-list').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) execCmd(Number(li.dataset.i)); });
for (const d of $$('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

// ---------- Perangkat lain (HP) pada mode LAN ----------
// Di HP yang belum dipasangkan: layar kode pairing. Di komputer: dialog QR + daftar perangkat.
function showPairScreen() {
  setAccess('none');
  const el = $('#pair-screen');
  if (!el.hidden) return;
  el.hidden = false;
  $('#ws').hidden = true;
  const q = new URLSearchParams(location.search);
  const msg = q.get('pair-error');
  if (msg) {
    $('#pair-err').textContent = msg;
    $('#pair-err').hidden = false;
    history.replaceState(null, '', location.pathname + location.hash);
  }
  $('#pair-code').focus();
}
$('#pair-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#pair-code').value.replace(/\D/g, '');
  const b = $('#pair-submit');
  b.disabled = true;
  try {
    await api('POST', '/api/devices/pair', { code });
    b.textContent = t('pairConnected');
    // replace() ke URL yang hanya beda hash tidak memuat ulang halaman, jadi reload eksplisit.
    history.replaceState(null, '', `/${location.hash}`);
    location.reload();
  } catch (err) {
    $('#pair-err').textContent = err.message;
    $('#pair-err').hidden = false;
    b.disabled = false;
  }
});

const ph = { pairing: null, err: null, sel: 0, devices: [], paired: null, timer: null, renaming: null };
async function openPhoneDialog() {
  if (!LOCAL) return toast(RO_TITLE, true);
  ph.pairing = null; ph.err = null; ph.sel = 0; ph.paired = null;
  $('#dlg-phone').showModal();
  await loadDevices();
  if (daemonLan === 'all') await newPairing(); else renderPhone();
  clearInterval(ph.timer);
  ph.timer = setInterval(phoneTick, 1000);
}
async function newPairing() {
  try {
    ph.pairing = await api('POST', '/api/devices/pairing');
    ph.err = null; ph.paired = null;
  } catch (err) {
    ph.pairing = null; ph.err = err.message;
  }
  renderPhone();
}
async function loadDevices() {
  try {
    const r = await api('GET', '/api/devices');
    const known = new Set(ph.devices.map((d) => d.id));
    // Kode habis terpakai + perangkat baru muncul = pairing berhasil.
    if (ph.pairing && !r.pairing) {
      ph.paired = r.devices.find((d) => !known.has(d.id)) ?? null;
      if (!ph.paired && ph.pairing.expiresAt > Date.now() + 1500) ph.err = t('pairCodeCanceled');
      if (ph.paired || ph.err) ph.pairing = null;
    }
    ph.devices = r.devices;
    // Perangkat yang baru terhubung sudah dicabut → kembali ke tampilan kode pairing.
    if (ph.paired && !r.devices.some((d) => d.id === ph.paired.id)) {
      ph.paired = null;
      if (daemonLan === 'all' && !ph.pairing && !ph.err) newPairing();
    }
  } catch (err) {
    ph.err = err.message;
  }
}
let phoneTicks = 0;
async function phoneTick() {
  if (!$('#dlg-phone').open) return;
  if (++phoneTicks % 2 === 0) await loadDevices();
  renderPhone();
}
function renderPhone() {
  const p = ph.pairing;
  let body;
  if (daemonLan !== 'all') {
    body = `<div class="callout warn">${t('phoneLanOff')}</div>`;
  } else if (ph.paired) {
    body = `<div class="callout info">✓ ${t('phonePaired', { name: `<b>${esc(ph.paired.name)}</b>` })}</div>
      <div><button type="button" class="btn" data-ph="new">${t('phonePairAnother')}</button></div>`;
  } else if (ph.err) {
    body = `<div class="callout err">${esc(ph.err)}</div><div><button type="button" class="btn" data-ph="new">${t('tryAgain')}</button></div>`;
  } else if (!p) {
    body = `<p class="muted">${t('phoneCreatingCode')}</p>`;
  } else {
    const left = Math.max(0, Math.round((p.expiresAt - Date.now()) / 1000));
    const tg = p.targets[ph.sel] ?? p.targets[0];
    body = left === 0
      ? `<div class="callout warn">${t('phoneCodeExpired')}</div><div><button type="button" class="btn primary" data-ph="new">${t('phoneNewCode')}</button></div>`
      : `<div class="phone-pair">
          <div class="phone-qr">${tg.qr}</div>
          <div class="phone-info">
            <p>${t('phoneScan')}</p>
            <code class="phone-url">${esc(tg.url.replace(/\/pair\?.*$/, ''))}</code>
            <div class="phone-code" aria-label="${t('pairCodeLabel')}">${esc(p.code.slice(0, 3))} ${esc(p.code.slice(3))}</div>
            <p class="muted">${t('phoneValidFor', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}</p>
            ${p.targets.length > 1 ? `<p class="muted">${t('phoneOtherAddr')}</p>
              <div class="seg phone-addrs">${p.targets.map((x, i) => `<button type="button" data-ph-addr="${i}" aria-pressed="${i === ph.sel}">${esc(new URL(x.url).hostname)}</button>`).join('')}</div>` : ''}
          </div>
        </div>`;
  }
  patchEl($('#phone-body'), body);
  patchEl($('#phone-devices'), ph.devices.length
    ? ph.devices.map((d) => ph.renaming === d.id
      ? `<form class="phone-dev" data-ph-rename-form="${esc(d.id)}"><input name="name" maxlength="60" value="${esc(d.name)}" aria-label="${t('deviceName')}" required>
          <button type="submit" class="btn sm primary">${t('save')}</button><button type="button" class="btn sm ghost" data-ph="cancel-rename">${t('cancel')}</button></form>`
      : `<div class="phone-dev"><span><b>${esc(d.name)}</b><small class="muted">${t('deviceMeta', { paired: fmtTime(d.createdAt), seen: fmtTime(d.lastSeenAt) })}</small></span>
        <button type="button" class="btn sm ghost" data-ph-rename="${esc(d.id)}" title="${t('renameTitle')}">${t('rename')}</button>
        <button type="button" class="btn sm ghost danger" data-ph-revoke="${esc(d.id)}">${t('revoke')}</button></div>`).join('')
    : `<p class="muted">${t('noneYet')}</p>`);
}
function patchEl(el, html) { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } }
$('#dlg-phone').addEventListener('click', async (e) => {
  const el = e.target.closest('[data-ph],[data-ph-addr],[data-ph-revoke],[data-ph-rename],[data-close]');
  if (!el) return;
  if (el.matches('[data-close]')) return $('#dlg-phone').close();
  if (el.dataset.ph === 'new') return newPairing();
  if (el.dataset.ph === 'cancel-rename') { ph.renaming = null; return renderPhone(); }
  if (el.dataset.phRename) {
    ph.renaming = el.dataset.phRename;
    renderPhone();
    const input = $('#phone-devices input[name="name"]');
    input?.focus();
    input?.select();
    return;
  }
  if (el.dataset.phAddr) { ph.sel = Number(el.dataset.phAddr); return renderPhone(); }
  if (el.dataset.phRevoke) {
    const d = ph.devices.find((x) => x.id === el.dataset.phRevoke);
    const yes = await confirmDialog({ title: t('revokeTitle', { name: d?.name ?? t('deviceGeneric') }), body: t('revokeBody'), ok: t('revoke') });
    if (!yes) return;
    try { await api('DELETE', `/api/devices/${enc(el.dataset.phRevoke)}`); toast(t('revokedToast')); } catch (err) { toast(err.message, true); }
    await loadDevices();
    renderPhone();
  }
});
$('#dlg-phone').addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-ph-rename-form]');
  if (!f) return;
  e.preventDefault();
  const name = f.elements.name.value.trim();
  if (!name) return;
  try {
    await api('PATCH', `/api/devices/${enc(f.dataset.phRenameForm)}`, { name });
    toast(t('renamedToast'));
    ph.renaming = null;
    await loadDevices();
  } catch (err) { toast(err.message, true); }
  renderPhone();
});
$('#dlg-phone').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ph.renaming && e.target.closest('[data-ph-rename-form]')) {
    e.preventDefault();
    ph.renaming = null;
    renderPhone();
  }
});
$('#dlg-phone').addEventListener('close', () => {
  clearInterval(ph.timer);
  if (ph.pairing) api('DELETE', '/api/devices/pairing').catch(() => undefined);
  ph.pairing = null;
});
$('#btn-phone').addEventListener('click', () => openPhoneDialog());

// ---------- Bahasa ----------
// Pengaturan daemon (/api/health → lang) berlaku untuk semua browser; `auto` = bahasa browser.
// Hanya komputer ini yang boleh mengubah; PROTOTYPER_LANG mengunci pengaturan.
const lang = { setting: 'auto', fromEnv: false, saving: false };
const LANG_CHOICES = () => ['auto', ...LOCALES];
const langName = (v) => (v === 'auto' ? t('langAuto') : LOCALE_INFO[v]?.name ?? v);
function langLabel() {
  return lang.setting === 'auto' ? `${t('langAuto')} — ${LOCALE_INFO[getLocale()].name}` : langName(lang.setting);
}
/** Terapkan bahasa hasil pengaturan; bila berubah, muat ulang halaman (setLocale sudah menyimpan pilihan, jadi tidak berulang). */
function applyLang(setting) {
  lang.setting = setting ?? 'auto';
  if (setLocale(resolveLocale(lang.setting))) { location.reload(); return true; }
  applyLangBtn();
  return false;
}
function applyLangBtn() {
  const b = $('#btn-lang');
  if (!b.innerHTML) b.innerHTML = ICON.lang;
  const label = t('langTitle', { current: langLabel() });
  b.title = label;
  b.setAttribute('aria-label', label);
}
function openLangDialog() {
  renderLangDialog();
  const d = $('#dlg-lang');
  if (!d.open) d.showModal();
}
function renderLangDialog() {
  const locked = lang.fromEnv;
  const ro = !LOCAL || locked;
  const note = locked ? `<div class="callout info">${t('langLocked', { value: esc(lang.setting) })}</div>`
    : !LOCAL ? `<div class="callout warn">${RO_TITLE}.</div>` : '';
  $('#lang-list').innerHTML = `${LANG_CHOICES().map((v) => `<label class="check lang-opt"${ro ? ` title="${esc(locked ? t('langLockedShort') : RO_TITLE)}"` : ''}>
      <input type="radio" name="lang" value="${esc(v)}"${v === lang.setting ? ' checked' : ''}${ro || lang.saving ? ' disabled' : ''}>
      <span>${esc(langName(v))}${v === 'auto' ? ` <small class="muted">(${esc(LOCALE_INFO[resolveLocale('auto')].name)})</small>` : ''}</span></label>`).join('')}${note}`;
}
$('#lang-list').addEventListener('change', async (e) => {
  const v = e.target.closest('input[name="lang"]')?.value;
  if (!v || !LOCAL || lang.fromEnv) return;
  lang.saving = true; renderLangDialog();
  try {
    const r = await api('PUT', '/api/settings', { lang: v });
    lang.fromEnv = !!r.lang?.fromEnv;
    if (applyLang(r.lang?.setting ?? v)) return;
    toast(t('langSaved', { name: langName(lang.setting) }));
  } catch (err) {
    toast(err.message, true);
  } finally {
    lang.saving = false;
    if ($('#dlg-lang').open) renderLangDialog();
  }
});
$$('#dlg-lang [data-close]').forEach((b) => b.addEventListener('click', () => $('#dlg-lang').close()));
$('#btn-lang').addEventListener('click', () => openLangDialog());

// ---------- Mention project (@id) di komentar ----------
// Ketik @ di kotak komentar/balasan/edit → daftar project lain (prototype, desain sistem, API Spec).
// Project yang di-mention menjadi referensi agent (dibaca, tidak diubah); di teks tampil sebagai tautan.
const MENTION_TA = '#cm-text, form.cm-edit textarea, form.cm-q textarea';
const MENTION_MAX = 8;
const mention = { ta: null, start: 0, items: [], sel: 0 };
const mentionPop = document.createElement('div');
mentionPop.className = 'mention-pop';
mentionPop.id = 'mention-pop';
mentionPop.setAttribute('role', 'listbox');
mentionPop.setAttribute('aria-label', t('mentionListLabel'));
mentionPop.hidden = true;
document.body.append(mentionPop);
const mentionKind = (p) => (isDs(p) ? 'design-system' : isSpec(p) ? 'api-spec' : 'prototype');
setMentionResolver((id) => {
  const p = byId(id);
  return p ? { name: p.manifest?.name ?? p.id, kind: mentionKind(p) } : null;
});

/** `@kata` tepat sebelum kursor (tanpa seleksi); null bila bukan sedang mengetik mention. */
function mentionQuery(ta) {
  const pos = ta.selectionStart;
  if (pos !== ta.selectionEnd) return null;
  const m = ta.value.slice(0, pos).match(/(^|[^\w@/.-])@([a-z0-9-]{0,62})$/i);
  return m ? { start: pos - m[2].length - 1, q: m[2].toLowerCase() } : null;
}
/** Urutan: id berawalan q, nama berawalan q, lalu yang memuat q. Prototype yang sedang dibuka tidak ikut. */
function mentionCandidates(q) {
  const rank = (p) => {
    const name = (p.manifest?.name ?? '').toLowerCase();
    if (!q || p.id.startsWith(q)) return 0;
    if (name.startsWith(q)) return 1;
    return p.id.includes(q) || name.includes(q) ? 2 : -1;
  };
  return list
    .filter((p) => p.id !== cm.id)
    .map((p) => [rank(p), p])
    .filter(([r]) => r >= 0)
    .sort((a, b) => a[0] - b[0] || a[1].id.localeCompare(b[1].id))
    .slice(0, MENTION_MAX)
    .map(([, p]) => p);
}
function closeMention() {
  if (mention.ta) mention.ta.removeAttribute('aria-activedescendant');
  mention.ta = null;
  mention.items = [];
  mentionPop.hidden = true;
}
function updateMention(ta) {
  const q = mentionQuery(ta);
  if (!q) return closeMention();
  const items = mentionCandidates(q.q);
  mention.ta = ta;
  mention.start = q.start;
  if (items.map((p) => p.id).join() !== mention.items.map((p) => p.id).join()) mention.sel = 0;
  mention.items = items;
  renderMention();
}
function renderMention() {
  const ta = mention.ta;
  if (!ta) return;
  mentionPop.innerHTML = mention.items.length
    ? `<div class="mention-head">${t('mentionHead')}</div>${mention.items.map((p, i) => `<button type="button" role="option" id="mention-opt-${i}" class="mention-opt" data-id="${esc(p.id)}" aria-selected="${i === mention.sel}" tabindex="-1">
        ${avatar(p, 'sm')}<span class="mention-t"><b>${esc(p.manifest?.name ?? p.id)}</b><small>@${esc(p.id)}</small></span>${isDs(p) || isSpec(p) ? kindTag(p) : ''}</button>`).join('')}`
    : `<div class="mention-empty muted">${t('mentionNone')}</div>`;
  ta.setAttribute('aria-activedescendant', mention.items.length ? `mention-opt-${mention.sel}` : '');
  // Di atas kotak teks (form komentar ada di bawah panel); di bawahnya bila ruang di atas tidak cukup.
  const r = ta.getBoundingClientRect();
  const w = Math.min(Math.max(r.width, 240), 340);
  mentionPop.style.width = `${w}px`;
  mentionPop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  mentionPop.hidden = false;
  const h = mentionPop.offsetHeight;
  if (r.top - h - 6 >= 8) { mentionPop.style.top = `${r.top - h - 6}px`; } else { mentionPop.style.top = `${Math.min(r.bottom + 6, innerHeight - h - 8)}px`; }
  mentionPop.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function pickMention(id) {
  const ta = mention.ta;
  if (!ta || !id) return closeMention();
  const end = ta.selectionStart;
  const after = ta.value.slice(end);
  const insert = `@${id}${/^\s/.test(after) ? '' : ' '}`;
  ta.value = ta.value.slice(0, mention.start) + insert + after;
  const caret = mention.start + insert.length;
  ta.setSelectionRange(caret, caret);
  closeMention();
  ta.focus();
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}
document.addEventListener('input', (e) => {
  if (e.target.matches?.(MENTION_TA)) updateMention(e.target);
});
// Capture: tombol navigasi daftar mention diproses sebelum pintasan form (Enter, Ctrl+Enter, Esc).
document.addEventListener('keydown', (e) => {
  if (mentionPop.hidden || e.target !== mention.ta) return;
  const n = mention.items.length;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === 'Escape') { stop(); return closeMention(); }
  if (!n || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    stop();
    mention.sel = (mention.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    return renderMention();
  }
  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { stop(); pickMention(mention.items[mention.sel]?.id); }
}, true);
document.addEventListener('keyup', (e) => {
  if (e.target.matches?.(MENTION_TA) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateMention(e.target);
});
document.addEventListener('click', (e) => {
  if (e.target.matches?.(MENTION_TA)) updateMention(e.target);
});
document.addEventListener('focusout', (e) => {
  if (e.target === mention.ta) setTimeout(() => { if (document.activeElement !== mention.ta) closeMention(); }, 0);
});
// Klik pilihan tanpa memindahkan fokus dari kotak teks.
mentionPop.addEventListener('mousedown', (e) => e.preventDefault());
mentionPop.addEventListener('click', (e) => pickMention(e.target.closest('.mention-opt')?.dataset.id));
addEventListener('resize', closeMention);
document.addEventListener('scroll', (e) => { if (!mentionPop.contains(e.target)) closeMention(); }, true);

// ---------- Mulai ----------
applyTheme();
applyLangBtn();
applySide();
applyPanel();
render();
api('GET', '/api/health')
  .then((h) => {
    lang.fromEnv = !!h.lang?.fromEnv;
    if (applyLang(h.lang?.setting ?? 'auto')) return; // bahasa berubah: halaman dimuat ulang
    nw.workspace = h.workspace ?? ''; nw.dsWorkspace = h.dsWorkspace ?? ''; nw.apiWorkspace = h.apiWorkspace ?? ''; wn.version = h.version;
    const lanMode = h.lanMode ?? (h.lan ? 'all' : 'off');
    daemonLan = lanMode;
    if (setAccess(h.access ?? (LOCAL_HOST ? 'local' : 'none'))) refresh(true);
    if (ACCESS === 'none') return showPairScreen();
    $('#meta').textContent = `v${h.version}${lanMode === 'all' ? ' · LAN' : lanMode === 'prototypes' ? ` · ${t('metaLanPrototypes')}` : ''}${ACCESS === 'device' ? ` · ${h.device ?? t('phoneShort')}` : ''}`;
    $('#meta').title = ACCESS === 'device' ? t('metaDeviceTitle') : t('metaWhatsNewTitle');
    wnMark();
    render();
  })
  .catch(() => undefined);
refresh(true);
setInterval(() => { if (ACCESS !== 'none') refresh(); }, 2000);
loadUpdate();
setInterval(() => loadUpdate(), 60 * 60_000);
