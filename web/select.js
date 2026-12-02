// Dropdown buatan sendiri untuk <select> di Web UI. Daftar pilihan <select> bawaan digambar oleh OS
// sehingga tidak bisa mengikuti gaya (mis. IBM Carbon). Di sini <select> asli tetap ada (tersembunyi) sebagai
// sumber kebenaran: kode lain tetap membaca/menulis .value, mengganti <option> lewat innerHTML, dan mendengar
// event "change". Yang ditampilkan: tombol (.sel-btn) + daftar (.sel-pop, popover di top layer agar tidak
// terpotong dialog yang bisa digulir).

/** Indeks opsi aktif berikutnya yang tidak disabled; dir = +1/-1, 'first' | 'last'. -1 bila tak ada. */
export function moveIndex(options, from, dir) {
  const ok = (i) => i >= 0 && i < options.length && !options[i].disabled;
  if (dir === 'first' || dir === 'last') {
    const order = options.map((_, i) => i);
    if (dir === 'last') order.reverse();
    return order.find(ok) ?? -1;
  }
  for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (ok(i)) return i;
  return ok(from) ? from : moveIndex(options, -1, 'first');
}

/** Cari opsi berawalan teks ketikan (type-ahead), mulai setelah `from`, berputar. */
export function typeahead(options, from, text) {
  const q = text.toLowerCase();
  if (!q) return -1;
  for (let k = 1; k <= options.length; k++) {
    const i = (from + k) % options.length;
    if (!options[i].disabled && options[i].label.toLowerCase().startsWith(q)) return i;
  }
  return -1;
}

const CHEV = '<svg class="sel-chev" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 11 3 6l.7-.7L8 9.6l4.3-4.3.7.7z"/></svg>';
const CHECK = '<svg class="sel-check" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M6.5 12 2 7.5l.7-.7 3.8 3.8 6.8-6.8.7.7z"/></svg>';
let uid = 0;
let openSel = null; // { sel, btn, pop }

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const optionsOf = (sel) => [...sel.options].map((o) => ({ value: o.value, label: o.textContent.trim(), disabled: o.disabled }));

/** Ganti tampilan satu <select>; aman dipanggil berulang. */
export function enhanceSelect(sel) {
  if (sel.dataset.enhanced) return;
  sel.dataset.enhanced = '1';
  const id = `sel-${++uid}`;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sel-btn';
  btn.id = `${id}-btn`;
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', `${id}-pop`);
  btn.innerHTML = `<span class="sel-val"></span>${CHEV}`;
  const pop = document.createElement('div');
  pop.className = 'sel-pop';
  pop.id = `${id}-pop`;
  pop.setAttribute('role', 'listbox');
  pop.setAttribute('popover', 'manual');
  pop.tabIndex = -1;
  // Tombol sebelum <select> agar <label> pembungkus menunjuk ke tombol (kontrol pertama yang bisa diberi label).
  // Daftar diletakkan SETELAH <label> (klik di dalam label diteruskan ke tombol → daftar menutup-membuka),
  // tetapi tetap di dalam dialog: dialog modal membuat elemen di luarnya inert.
  sel.before(btn);
  (sel.closest('label') ?? sel).after(pop);
  sel.hidden = true;
  sel.tabIndex = -1;
  sel.classList.add('sel-native');

  const sync = () => {
    const o = sel.selectedOptions[0];
    btn.querySelector('.sel-val').textContent = o ? o.textContent.trim() : '';
    btn.disabled = sel.disabled;
    if (openSel?.sel === sel) renderList(sel, pop, sel.selectedIndex);
  };
  // Nilai yang diubah kode lain (sel.value = …) tidak memicu event: bungkus setter value/selectedIndex.
  for (const prop of ['value', 'selectedIndex']) {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    Object.defineProperty(sel, prop, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(); } });
  }
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'selected'] });
  sel.addEventListener('change', sync);
  sync();

  btn.addEventListener('click', () => (openSel?.sel === sel ? close(true) : open(sel, btn, pop)));
  btn.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) && openSel?.sel !== sel) {
      e.preventDefault();
      open(sel, btn, pop);
    }
  });
  pop.addEventListener('click', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li && li.getAttribute('aria-disabled') !== 'true') choose(Number(li.dataset.i));
  });
  pop.addEventListener('pointermove', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li) setActive(Number(li.dataset.i));
  });
  pop.addEventListener('keydown', (e) => {
    const opts = optionsOf(sel);
    const cur = Number(pop.dataset.active ?? -1);
    let next = null;
    if (e.key === 'ArrowDown') next = moveIndex(opts, cur, 1);
    else if (e.key === 'ArrowUp') next = moveIndex(opts, cur, -1);
    else if (e.key === 'Home') next = moveIndex(opts, cur, 'first');
    else if (e.key === 'End') next = moveIndex(opts, cur, 'last');
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (cur >= 0) choose(cur); return; }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    else if (e.key === 'Tab') { close(false); return; }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      clearTimeout(pop._t);
      pop._q = (pop._q ?? '') + e.key;
      pop._t = setTimeout(() => { pop._q = ''; }, 600);
      next = typeahead(opts, cur, pop._q);
    }
    if (next !== null) { e.preventDefault(); if (next >= 0) setActive(next); }
  });

  function choose(i) {
    const changed = sel.selectedIndex !== i;
    sel.selectedIndex = i;
    close(true);
    if (changed) {
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

function renderList(sel, pop, active) {
  pop.innerHTML = optionsOf(sel).map((o, i) => {
    const on = i === sel.selectedIndex;
    return `<div role="option" id="${pop.id}-o${i}" class="sel-opt${on ? ' on' : ''}" data-i="${i}" aria-selected="${on}"${o.disabled ? ' aria-disabled="true"' : ''}><span>${esc(o.label)}</span>${on ? CHECK : ''}</div>`;
  }).join('');
  setActiveIn(pop, active);
}
function setActiveIn(pop, i) {
  pop.dataset.active = String(i);
  for (const el of pop.querySelectorAll('.sel-opt.active')) el.classList.remove('active');
  const el = pop.querySelector(`[data-i="${i}"]`);
  if (el) {
    el.classList.add('active');
    pop.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest' });
  } else pop.removeAttribute('aria-activedescendant');
}
function setActive(i) { if (openSel) setActiveIn(openSel.pop, i); }

function place() {
  if (!openSel) return;
  const { btn, pop } = openSel;
  const r = btn.getBoundingClientRect();
  pop.style.width = `${r.width}px`;
  pop.style.left = `${r.left}px`;
  const below = innerHeight - r.bottom;
  const h = Math.min(pop.scrollHeight, 264);
  // Turun di bawah tombol; naik bila ruang di bawah tidak cukup dan di atas lebih lega.
  const up = below < h + 8 && r.top > below;
  pop.style.top = up ? `${Math.max(8, r.top - h)}px` : `${r.bottom}px`;
  pop.classList.toggle('up', up);
}

function open(sel, btn, pop) {
  close(false);
  if (sel.disabled) return;
  openSel = { sel, btn, pop };
  const opts = optionsOf(sel);
  renderList(sel, pop, sel.selectedIndex >= 0 ? sel.selectedIndex : moveIndex(opts, -1, 'first'));
  try { pop.showPopover(); } catch { pop.hidden = false; }
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('open');
  place();
  pop.querySelector('.sel-opt.active')?.scrollIntoView({ block: 'nearest' });
  pop.focus({ preventScroll: true });
}
function close(refocus) {
  if (!openSel) return;
  const { btn, pop } = openSel;
  openSel = null;
  try { pop.hidePopover(); } catch { pop.hidden = true; }
  btn.setAttribute('aria-expanded', 'false');
  btn.classList.remove('open');
  if (refocus) btn.focus();
}

// Klik di luar menutup; gulir/ubah ukuran di luar daftar ikut menggeser posisinya.
// (Dijaga typeof document agar fungsi murni di atas bisa diuji di Node.)
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    if (openSel && !openSel.pop.contains(e.target) && !openSel.btn.contains(e.target)) close(false);
  }, true);
  document.addEventListener('scroll', (e) => { if (openSel && !openSel.pop.contains(e.target)) place(); }, true);
  window.addEventListener('resize', () => place());
  // Dialog ditutup (Esc / Batal): daftar yang masih terbuka ikut ditutup.
  document.addEventListener('close', () => close(false), true);
}

/** Pasang di semua <select> di dalam root. */
export function enhanceSelects(root = document) {
  for (const sel of root.querySelectorAll('select:not([multiple]):not([data-enhanced])')) enhanceSelect(sel);
}
