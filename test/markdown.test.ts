import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

type Md = {
  renderMarkdown: (s: string) => string;
  renderInline: (s: string) => string;
  markdownToPlain: (s: string) => string;
};
let md: Md;

beforeAll(async () => {
  md = (await import(pathToFileURL(path.resolve('web', 'markdown.js')).href)) as Md;
});

describe('web/markdown.js', () => {
  it('format inline: tebal, miring, coret, kode, tautan', () => {
    expect(md.renderInline('**Selesai**. Target: `proto-erp-pid`')).toBe('<strong>Selesai</strong>. Target: <code>proto-erp-pid</code>');
    expect(md.renderInline('*miring* dan ~~lama~~')).toBe('<em>miring</em> dan <del>lama</del>');
    expect(md.renderInline('`**bukan tebal**` dan snake_case_name')).toBe('<code>**bukan tebal**</code> dan snake_case_name');
    expect(md.renderInline('lihat [docs](https://contoh.id/a?b=1&c=2)')).toBe(
      'lihat <a href="https://contoh.id/a?b=1&amp;c=2" target="_blank" rel="noopener">docs</a>',
    );
  });

  it('aman: HTML mentah di-escape, tautan javascript: tidak dijadikan tautan', () => {
    const html = md.renderMarkdown('<img src=x onerror=alert(1)> **<b>x</b>**\n\n[klik](javascript:alert(1))');
    expect(html).not.toMatch(/<img|<b>|href="javascript/i);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('[klik](javascript:alert(1))');
    expect(md.renderMarkdown('```\n<script>alert(1)</script>\n```')).toBe('<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>');
    expect(md.renderInline('`<i>`')).toBe('<code>&lt;i&gt;</code>');
  });

  it('paragraf, baris baru, judul, daftar, kutipan, garis', () => {
    expect(md.renderMarkdown('baris 1\nbaris 2\n\nparagraf 2')).toBe('<p>baris 1<br>baris 2</p><p>paragraf 2</p>');
    expect(md.renderMarkdown('## Ringkasan')).toBe('<p class="md-h md-h2">Ringkasan</p>');
    expect(md.renderMarkdown('- satu\n- **dua**\n  lanjutan\n  - anak')).toBe(
      '<ul><li>satu</li><li><strong>dua</strong><br>lanjutan</li><li class="md-d1">anak</li></ul>',
    );
    expect(md.renderMarkdown('3. tiga\n4. empat')).toBe('<ol start="3"><li>tiga</li><li>empat</li></ol>');
    expect(md.renderMarkdown('> catatan\n> penting')).toBe('<blockquote><p>catatan<br>penting</p></blockquote>');
    expect(md.renderMarkdown('a\n\n---\n\nb')).toBe('<p>a</p><hr><p>b</p>');
  });

  it('tabel GFM seperti balasan agent (sel kosong, \\|, perataan)', () => {
    const text = [
      'Selesai.',
      '',
      '**Halaman/aksi → endpoint**',
      '',
      '| Halaman / aksi | Endpoint |',
      '|---|---|',
      '| Login, logout | /auth/login · /auth/logout |',
      '| ESS | /pengajuan?karyawanId= |',
      '| Satu kolom |',
      '| pipa \\| di sel | `GET /x` |',
      '',
      'Penutup.',
    ].join('\n');
    const html = md.renderMarkdown(text);
    expect(html).toContain('<p><strong>Halaman/aksi → endpoint</strong></p>');
    expect(html).toContain('<div class="md-table"><table><thead><tr><th>Halaman / aksi</th><th>Endpoint</th></tr></thead><tbody>');
    expect(html).toContain('<tr><td>Login, logout</td><td>/auth/login · /auth/logout</td></tr>');
    expect(html).toContain('<tr><td>Satu kolom</td><td></td></tr>');
    expect(html).toContain('<tr><td>pipa | di sel</td><td><code>GET /x</code></td></tr>');
    expect(html.endsWith('</tbody></table></div><p>Penutup.</p>')).toBe(true);
    expect(md.renderMarkdown('| a | b |\n|:-|-:|\n| 1 | 2 |')).toContain('<td style="text-align:right">2</td>');
    // Bukan tabel: baris dengan | tanpa baris pemisah tetap paragraf.
    expect(md.renderMarkdown('a | b')).toBe('<p>a | b</p>');
  });

  it('ringkasan satu baris tanpa sintaks', () => {
    expect(md.markdownToPlain('## Hasil\n**Selesai**. `api show` lolos.\n\n| A | B |\n|---|---|\n| 1 | 2 |')).toBe('Hasil Selesai. api show lolos. A · B 1 · 2');
    expect(md.markdownToPlain('- [docs](https://x.id)\n```\nkode\n```')).toBe('docs');
  });
});
