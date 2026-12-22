// Katta matnlar uchun tez ko'ruvchi: faqat ekranda ko'rinadigan bo'laklar chiziladi va rang oladi
import { h, escHtml } from './util.js';
import { highlight } from './editor.js';

const CHUNK_LINES = 100;
const CHUNK_CHARS = 60000;
const MAX_LINE = 20000; // bundan uzun qator (minified JSON) bo'laklab chiziladi
const LINE_H = 18; // css: .cv-pre line-height
const CHAR_W = 6.7;
const KEEP = 40; // DOM'da saqlanadigan chizilgan bo'laklar
const MAX_MATCHES = 20000;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matnni {lines, nums, chunks} ga ajratadi. nums[i] = 0 — oldingi qatorning davomi */
export function splitChunks(text) {
  const lines = []; const nums = []; let no = 0; let maxLen = 0;
  for (const ln of text.split('\n')) {
    no++;
    const l = ln.endsWith('\r') ? ln.slice(0, -1) : ln;
    if (l.length <= MAX_LINE) { lines.push(l); nums.push(no); if (l.length > maxLen) maxLen = l.length; } else {
      maxLen = MAX_LINE;
      for (let i = 0; i < l.length; i += MAX_LINE) { lines.push(l.slice(i, i + MAX_LINE)); nums.push(i ? 0 : no); }
    }
  }
  const chunks = []; let start = 0; let chars = 0;
  for (let i = 0; i < lines.length; i++) {
    chars += lines[i].length;
    if (i - start + 1 >= CHUNK_LINES || chars >= CHUNK_CHARS || i === lines.length - 1) { chunks.push({ start, end: i + 1 }); start = i + 1; chars = 0; }
  }
  return { lines, nums, chunks, maxLen, count: no };
}
export function findMatches(lines, q) {
  const out = [];
  if (!q) return out;
  const re = new RegExp(reEsc(q), 'gi');
  for (let i = 0; i < lines.length && out.length < MAX_MATCHES; i++) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(lines[i])) && out.length < MAX_MATCHES) out.push({ line: i, col: m.index, len: m[0].length });
  }
  return out;
}

/** scroller — aylanadigan ota element. Qaytaradi: {el, search(q), step(dir), destroy()} */
export function bigView(text, lang, scroller, { wrap = false, gutter = true } = {}) {
  const { lines, nums, chunks, maxLen, count } = splitChunks(text);
  const showGutter = gutter && !wrap;
  const el = h('div', { class: 'cv selectable', tabindex: '0' });
  const digits = String(count).length;
  if (!wrap) el.style.minWidth = `calc(${maxLen + (showGutter ? digits : 0)}ch + 60px)`;
  let matches = []; let byLine = new Map(); let cur = -1; let allSelected = false;
  const filled = new Set();
  const perRow = Math.max(20, Math.floor(((scroller.clientWidth || 900) - 34) / CHAR_W));

  const estimate = (c) => {
    if (!wrap) return (c.end - c.start) * LINE_H;
    let rows = 0; for (let i = c.start; i < c.end; i++) rows += Math.max(1, Math.ceil(lines[i].length / perRow));
    return rows * LINE_H;
  };
  const lineHtml = (i) => {
    const l = lines[i]; let out = ''; let p = 0;
    for (const k of byLine.get(i)) { const m = matches[k]; out += `${escHtml(l.slice(p, m.col))}<mark data-m="${k}"${k === cur ? ' class="cur"' : ''}>${escHtml(l.slice(m.col, m.col + m.len))}</mark>`; p = m.col + m.len; }
    return out + escHtml(l.slice(p));
  };
  const chunkHtml = (c) => {
    if (!byLine.size) return highlight(lines.slice(c.start, c.end).join('\n'), lang);
    const parts = []; let from = c.start;
    for (let i = c.start; i <= c.end; i++) {
      if (i < c.end && !byLine.has(i)) continue;
      if (i > from) parts.push(highlight(lines.slice(from, i).join('\n'), lang));
      if (i < c.end) parts.push(lineHtml(i));
      from = i + 1;
    }
    return parts.join('\n');
  };
  const fill = (c, force) => {
    if (filled.has(c) && !force) { filled.delete(c); filled.add(c); return; }
    const pre = h('pre', { class: 'cv-pre' + (wrap ? ' wrap' : '') });
    pre.innerHTML = chunkHtml(c) || ' ';
    c.el.textContent = '';
    if (showGutter) {
      let g = ''; for (let i = c.start; i < c.end; i++) g += (nums[i] || '') + '\n';
      const ge = h('div', { class: 'cv-gutter' }, g); ge.style.width = `calc(${digits}ch + 18px)`;
      c.el.append(ge);
    }
    c.el.append(pre);
    c.el.style.height = wrap ? '' : c.el.style.height;
    filled.add(c);
  };
  const evict = () => {
    if (filled.size <= KEEP) return;
    const sel = getSelection();
    for (const c of filled) {
      if (filled.size <= KEEP) break;
      if (c.visible || (sel && !sel.isCollapsed && sel.containsNode(c.el, true))) continue;
      c.el.style.height = c.el.offsetHeight + 'px';
      c.el.textContent = ''; filled.delete(c);
    }
  };
  for (const c of chunks) { c.el = h('div', { class: 'cv-chunk' }); c.el.style.height = estimate(c) + 'px'; c.el._c = c; el.append(c.el); }
  const io = new IntersectionObserver((es) => {
    for (const e of es) { const c = e.target._c; c.visible = e.isIntersecting; if (c.visible) fill(c); }
    evict();
  }, { root: scroller, rootMargin: '900px 0px' });
  chunks.forEach((c) => io.observe(c.el));
  if (chunks[0]) fill(chunks[0]);

  // Chizilmagan bo'laklar ham nusxaga tushishi uchun
  el.addEventListener('mousedown', () => { allSelected = false; });
  el.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); getSelection().selectAllChildren(el); allSelected = true; }
  });
  el.addEventListener('copy', (e) => {
    if (allSelected) { e.preventDefault(); e.clipboardData.setData('text/plain', text); return; }
    const sel = getSelection();
    const missing = chunks.filter((c) => !filled.has(c) && sel.containsNode(c.el, true));
    if (!missing.length) return;
    missing.forEach((c) => fill(c));
    e.preventDefault(); e.clipboardData.setData('text/plain', sel.toString());
  });

  const go = (k) => {
    const old = el.querySelector('mark.cur'); if (old) old.classList.remove('cur');
    cur = k;
    const c = chunks.find((x) => matches[k].line < x.end);
    fill(c);
    const mk = c.el.querySelector(`mark[data-m="${k}"]`);
    if (mk) { mk.classList.add('cur'); mk.scrollIntoView({ block: 'center', inline: 'nearest' }); }
  };
  return {
    el, lineCount: count,
    search(q) {
      matches = findMatches(lines, q); byLine = new Map(); cur = -1;
      matches.forEach((m, k) => { const a = byLine.get(m.line); if (a) a.push(k); else byLine.set(m.line, [k]); });
      for (const c of [...filled]) fill(c, true);
      if (matches.length) go(0);
      return { count: matches.length, cur: cur + 1 };
    },
    step(dir) {
      if (matches.length) go((cur + dir + matches.length) % matches.length);
      return { count: matches.length, cur: cur + 1 };
    },
    destroy() { io.disconnect(); },
  };
}
