// Interface languages.
// Ukrainian is the source language: every text in index.html and the code is written in Ukrainian.
// Another language is a file lang-<code>.mjs with translations keyed by the Ukrainian text
// (see lang-en.mjs). To add a language, create that file and add one line to LANGUAGES.
// User content (speech text, slide titles, project names, presentations) is never translated.
export const LANGUAGES = {
  uk: {name: 'Українська', locale: 'uk-UA'},
  en: {name: 'English', locale: 'en-GB'},
};
const KEY = 'speech-trainer-lang';
function stored() { try { return globalThis.localStorage?.getItem(KEY) ?? null; } catch { return null; } }
export const lang = LANGUAGES[stored()] ? stored() : 'uk';
export const locale = LANGUAGES[lang].locale;
export function setLanguage(code) {
  if (!LANGUAGES[code] || code === lang) return;
  try { localStorage.setItem(KEY, code); } catch {}
  location.reload();
}

const norm = s => s.split('\n').map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim()).join('\n').trim();
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CYRILLIC = /[А-Яа-яЇїІіЄєҐґ]/;

// Builds a translate function from a language file.
// "{0}", "{1}"… in a key stand for any text; the captured text is translated too, so messages
// built from smaller messages ("Репетицію зараховано: {0} — {1}.") come out fully translated.
// Text with no translation is returned unchanged.
export function makeTranslator(dict) {
  const exact = new Map(), patterns = [], cache = new Map(), finish = dict.finish;
  for (const [key, value] of Object.entries(dict.strings || {})) {
    if (/\{\d\}/.test(key)) {
      const order = [];
      const source = escape(norm(key)).replace(/\\\{(\d)\\\}/g, (_, n) => { order.push(Number(n)); return '(.+?)'; });
      patterns.push({re: new RegExp('^' + source + '$', 's'), order, value, weight: key.replace(/\{\d\}/g, '').length});
    } else exact.set(norm(key), value);
  }
  for (const [re, value] of dict.regex || []) patterns.push({re, value, weight: 0, raw: true});
  patterns.sort((a, b) => b.weight - a.weight);
  function translate(key, depth = 0) {
    if (exact.has(key)) return exact.get(key);
    if (depth > 6) return null;
    for (const p of patterns) {
      const m = key.match(p.re);
      if (!m) continue;
      // A value never spans several " · "-separated facts or lines; those are translated one by one below.
      if (!p.raw && m.slice(1).some(x => x.includes(' · ') || x.includes('\n'))) continue;
      if (p.raw) return typeof p.value === 'function' ? p.value(...m) : key.replace(p.re, p.value);
      const parts = m.slice(1).map(x => translate(norm(x), depth + 1) ?? x);
      return p.value.replace(/\{(\d)\}/g, (_, n) => parts[p.order.indexOf(Number(n))] ?? '');
    }
    // Lines and " · "-separated facts are translated piece by piece.
    for (const sep of ['\n', ' · ', ' — ']) {
      if (!key.includes(sep)) continue;
      const pieces = key.split(sep).map(x => translate(norm(x), depth + 1));
      if (pieces.some(x => x !== null)) return key.split(sep).map((x, i) => pieces[i] ?? x).join(sep);
    }
    return null;
  }
  const t = text => {
    if (typeof text !== 'string') return text;
    const key = norm(text);
    if (!key) return text;
    if (!CYRILLIC.test(key)) return finish && /[«»]/.test(text) ? finish(text) : text;
    if (!cache.has(key)) cache.set(key, translate(key));
    const out = cache.get(key);
    if (out === null) return text;
    const result = (/^\s/.test(text) ? ' ' : '') + out + (/\s$/.test(text) ? ' ' : '');
    return finish ? finish(result) : result;
  };
  t.has = text => translate(norm(text)) !== null;
  return t;
}
let translator = null;
export const t = text => translator ? translator(text) : text;

// Elements that show the user's own material: the speech text, extracted slide text, form values.
// Inside the speech text only the app's own notes and the gap buttons' labels are translated.
const SKIP = '#practice, #slideView > div, #stageSlide > div, textarea, script, style, [data-no-translate]';
const ATTRS = ['title', 'placeholder', 'aria-label', 'content'];
const skipped = el => !!el?.closest(SKIP) && !el.closest('.ui-note');
function translateText(node) {
  if (skipped(node.parentElement)) return;
  const v = node.nodeValue, out = t(v);
  if (out !== v) node.nodeValue = out;
}
function translateAttrs(el) {
  // A text field's own hints are interface text; only what the user typed in it is left alone.
  if (skipped(el) && !el.matches('#practice > button, textarea')) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v) { const out = t(v); if (out !== v) el.setAttribute(a, out); }
  }
}
function translateTree(root) {
  if (root.nodeType === 3) return translateText(root);
  if (root.nodeType !== 1) return;
  translateAttrs(root);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeType === 3 ? translateText(n) : translateAttrs(n);
}

function buildSwitcher() {
  const select = document.getElementById('langSelect');
  if (!select) return;
  for (const [code, l] of Object.entries(LANGUAGES)) {
    const o = document.createElement('option');
    o.value = code; o.textContent = l.name; o.selected = code === lang;
    o.dataset.noTranslate = '';
    select.append(o);
  }
  select.onchange = () => setLanguage(select.value);
}

if (lang !== 'uk' && typeof document !== 'undefined') {
  translator = makeTranslator((await import(`./lang-${lang}.mjs`)).default);
  document.documentElement.lang = lang;
  document.title = t(document.title);
  translateTree(document.documentElement);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') translateText(m.target);
      else if (m.type === 'attributes') translateAttrs(m.target);
      else m.addedNodes.forEach(translateTree);
    }
  }).observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
  // Confirmation questions are browser dialogs, not page elements.
  const ask = window.confirm.bind(window), tell = window.alert.bind(window);
  window.confirm = msg => ask(t(String(msg)));
  window.alert = msg => tell(t(String(msg)));
}
if (typeof document !== 'undefined') buildSwitcher();
