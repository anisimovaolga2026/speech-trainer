// Guards against interface wording drifting out of sync with messages and documentation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {TEXT} from '../ui-text.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('index.html'), app = read('app.mjs');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const clean = s => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

// Visible labels of controls: buttons, file pickers, links in the header, options, collapsible sections.
function interfaceLabels() {
  const found = [];
  for (const re of [/<button[^>]*>([\s\S]*?)<\/button>/g, /<summary[^>]*>([\s\S]*?)<\/summary>/g,
    /<option[^>]*>([\s\S]*?)<\/option>/g, /<label class="filebtn"[^>]*>([^<]*)/g, /<a data-route[^>]*>([\s\S]*?)<\/a>/g])
    for (const m of html.matchAll(re)) found.push(clean(m[1]));
  const walk = o => Object.values(o).forEach(v => typeof v === 'string' ? found.push(v) : walk(v));
  walk(TEXT);
  return [...new Set(found)].filter(l => l.length >= 4 && !/^[←→✕\d%]+$/.test(l));
}

test('every mention of a control points to an element that exists', () => {
  for (const m of html.matchAll(/data-label-of="([^"]+)"/g)) assert(ids.has(m[1]), `index.html mentions missing #${m[1]}`);
  for (const m of app.matchAll(/labelOf\('([^']+)'\)/g)) assert(ids.has(m[1]), `app.mjs mentions missing #${m[1]}`);
});

test('code and markup name controls through labelOf instead of copying their text', () => {
  const labels = interfaceLabels();
  for (const [name, src] of [['index.html', html], ['app.mjs', app]])
    for (const l of labels) assert(!src.includes(`«${l}»`), `${name} quotes the label «${l}»; use labelOf / data-label-of`);
});

test('documentation describes actions, not exact button labels', () => {
  const labels = interfaceLabels();
  const docs = ['README.md', ...readdirSync(new URL('../docs/', import.meta.url)).filter(f => f.endsWith('.md')).map(f => 'docs/' + f)];
  for (const f of docs) {
    const text = read(f);
    for (const l of labels) assert(!text.includes(`«${l}»`) && !text.includes(`"${l}"`), `${f} quotes the label «${l}»`);
  }
});
