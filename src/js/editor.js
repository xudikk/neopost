// Sintaksis rang berish va yengil kod muharriri (Monaco o'rniga)
import { h, escHtml, debounce } from './util.js';
import { S } from './store.js';

export function hlJson(text) {
  return escHtml(text).replace(/("(?:\\.|[^"\\\n])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\{\{[^{}\n]+\}\})/g, (m) => {
    if (m.startsWith('{{')) return `<span class="t-var">${m}</span>`;
    let c = 'num';
    if (m[0] === '"') c = /:\s*$/.test(m) ? 'key' : 'str';
    else if (m === 'true' || m === 'false') c = 'bool';
    else if (m === 'null') c = 'null';
    if (c === 'str') m = m.replace(/\{\{[^{}\n]+\}\}/g, (v) => `<span class="t-var">${v}</span>`);
    return `<span class="t-${c}">${m}</span>`;
  });
}
const JS_KW = new Set('const let var function return if else for while do switch case break continue new try catch finally throw typeof instanceof in of async await class extends this null undefined true false default delete void yield'.split(' '));
export function hlJs(text) {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)\b/g;
  let out = ''; let last = 0; let m;
  while ((m = re.exec(text))) {
    out += escHtml(text.slice(last, m.index));
    if (m[1]) out += `<span class="t-com">${escHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="t-str">${escHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="t-num">${m[3]}</span>`;
    else if (m[4]) {
      const w = m[4];
      if (JS_KW.has(w)) out += `<span class="t-kw">${w}</span>`;
      else if (w === 'pm' || w === 'console' || w === 'JSON') out += `<span class="t-pm">${w}</span>`;
      else out += w;
    }
    last = re.lastIndex;
  }
  return out + escHtml(text.slice(last));
}
export function hlXml(text) {
  return escHtml(text).replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?)([\w:.-]+)([^&]*?)(\/?&gt;)/g, (m, com, open, tag, attrs, close) => {
    if (com) return `<span class="t-com">${com}</span>`;
    const a = attrs.replace(/([\w:.-]+)(=)("[^"]*"|'[^']*')/g, '<span class="t-key">$1</span>$2<span class="t-str">$3</span>');
    return `<span class="t-kw">${open}${tag}</span>${a}<span class="t-kw">${close}</span>`;
  });
}
export function hlText(text) {
  return escHtml(text).replace(/\{\{[^{}\n]+\}\}/g, (v) => `<span class="t-var">${v}</span>`);
}
export function highlight(text, lang) {
  if (text.length > 400000) return escHtml(text);
  if (lang === 'json') return hlJson(text);
  if (lang === 'javascript' || lang === 'js' || lang === 'graphql') return hlJs(text);
  if (lang === 'xml' || lang === 'html') return hlXml(text);
  return hlText(text);
}

const PAIRS = { '{': '}', '[': ']', '(': ')', '"': '"', '\'': '\'', '`': '`' };

/**
 * Kod muharriri: qator raqamlari, rang berish, avto-qavs, Tab, Ctrl+/ izoh.
 * opts: {value, lang, onChange, readOnly, placeholder, wrap}
 */
export function codeEditor(opts) {
  let lang = opts.lang || 'text';
  const gutter = h('div', { class: 'ce-gutter' });
  const hl = h('pre', { class: 'ce-hl', 'aria-hidden': 'true' });
  const ta = h('textarea', { class: 'ce-ta', spellcheck: 'false', autocomplete: 'off', placeholder: opts.placeholder || '', readonly: opts.readOnly || null });
  ta.value = opts.value || '';
  const wrapEl = h('div', { class: 'ce-wrap' }, hl, ta);
  const el = h('div', { class: 'ce' + (opts.readOnly ? ' ro' : '') }, gutter, wrapEl);
  el.style.setProperty('--ce-fs', S.settings.editorFontSize + 'px');

  let lastLines = -1;
  const paint = () => {
    const v = ta.value;
    hl.innerHTML = highlight(v, lang) + '\n';
    const lines = v.split('\n').length;
    if (lines !== lastLines) {
      lastLines = lines;
      let s = '';
      for (let i = 1; i <= lines; i++) s += i + '\n';
      gutter.textContent = s;
    }
  };
  const paintLater = debounce(paint, ta.value.length > 50000 ? 150 : 0);
  const sync = () => {
    hl.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
    gutter.style.transform = `translateY(${-ta.scrollTop}px)`;
  };
  ta.addEventListener('scroll', sync);
  const fire = () => { paintLater(); if (opts.onChange) opts.onChange(ta.value); };
  ta.addEventListener('input', fire);
  const ins = (text) => document.execCommand('insertText', false, text);

  ta.addEventListener('keydown', (e) => {
    if (opts.readOnly) return;
    const s = ta.selectionStart; const en = ta.selectionEnd; const v = ta.value;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (s === en && !e.shiftKey) { ins('    '); return; }
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const block = v.slice(ls, en);
      const nb = e.shiftKey ? block.replace(/^ {1,4}/gm, '') : block.replace(/^/gm, '    ');
      ta.setSelectionRange(ls, en); ins(nb); ta.setSelectionRange(ls, ls + nb.length);
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const line = v.slice(v.lastIndexOf('\n', s - 1) + 1, s);
      const ind = (line.match(/^\s*/) || [''])[0];
      const prev = v[s - 1]; const next = v[en];
      e.preventDefault();
      if ((prev === '{' && next === '}') || (prev === '[' && next === ']') || (prev === '(' && next === ')')) {
        ins('\n' + ind + '    ' + '\n' + ind);
        const pos = s + 1 + ind.length + 4;
        ta.setSelectionRange(pos, pos);
      } else ins('\n' + ind + (/[{[(]\s*$/.test(line) ? '    ' : ''));
      return;
    }
    if (S.settings.autoCloseBrackets && PAIRS[e.key] && !e.ctrlKey) {
      if (s !== en && '"\'`'.indexOf(e.key) < 0) { e.preventDefault(); ins(e.key + v.slice(s, en) + PAIRS[e.key]); return; }
      const isQuote = '"\'`'.includes(e.key);
      if (isQuote && v[s] === e.key) { e.preventDefault(); ta.setSelectionRange(s + 1, s + 1); return; }
      if (isQuote && /\w/.test(v[s - 1] || '')) return;
      if (s === en && (!v[s] || /[\s)\]},:;]/.test(v[s]))) { e.preventDefault(); ins(e.key + PAIRS[e.key]); ta.setSelectionRange(s + 1, s + 1); return; }
    }
    if ((e.key === '}' || e.key === ']' || e.key === ')') && v[s] === e.key && s === en) { e.preventDefault(); ta.setSelectionRange(s + 1, s + 1); return; }
    if (e.key === 'Backspace' && s === en && PAIRS[v[s - 1]] && PAIRS[v[s - 1]] === v[s]) { e.preventDefault(); ta.setSelectionRange(s - 1, s + 1); ins(''); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '/' && (lang === 'javascript' || lang === 'js')) {
      e.preventDefault();
      const ls = v.lastIndexOf('\n', s - 1) + 1; let le = v.indexOf('\n', en); if (le < 0) le = v.length;
      const block = v.slice(ls, le);
      const allCom = block.split('\n').every((l) => /^\s*\/\//.test(l) || !l.trim());
      const nb = allCom ? block.replace(/^(\s*)\/\/ ?/gm, '$1') : block.replace(/^(\s*)/gm, '$1// ');
      ta.setSelectionRange(ls, le); ins(nb);
    }
  });
  paint();
  requestAnimationFrame(sync);
  return {
    el, ta,
    get value() { return ta.value; },
    setValue(v) { ta.value = v; paint(); sync(); },
    setLang(l) { lang = l; paint(); },
    insert(text) { ta.focus(); ins(text); },
    focus() { ta.focus(); },
  };
}

/** Faqat o'qish uchun katta matn ko'rinishi (javob tanasi) */
export function codeView(text, lang, { wrap = false, gutter = true } = {}) {
  const pre = h('pre', { class: 'cv-pre selectable' + (wrap ? ' wrap' : '') });
  pre.innerHTML = highlight(text, lang);
  const parts = [];
  if (gutter && !wrap) {
    const n = text.split('\n').length;
    let s = ''; for (let i = 1; i <= n; i++) s += i + '\n';
    parts.push(h('div', { class: 'cv-gutter' }, s));
  }
  parts.push(pre);
  return h('div', { class: 'cv' }, parts);
}
