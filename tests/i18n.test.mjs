// Interface languages: every language file covers the static interface, and composed messages translate fully.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {LANGUAGES, makeTranslator} from '../i18n.mjs';
import {TEXT} from '../ui-text.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const cyrillic = /[А-Яа-яЇїІіЄєҐґ]/;
const decode = s => s.replace(/&#10;/g, '\n').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function staticTexts() {
  const html = read('index.html').replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
  const found = new Set();
  for (const m of html.matchAll(/>([^<]+)</g)) { const v = decode(m[1]).replace(/\s+/g, ' ').trim(); if (cyrillic.test(v)) found.add(v); }
  for (const m of html.matchAll(/\s(?:title|placeholder|aria-label|content)="([^"]*)"/g)) {
    const v = decode(m[1]);
    if (cyrillic.test(v) && !/Interface language/.test(v)) found.add(v);
  }
  const walk = o => Object.values(o).forEach(v => typeof v === 'string' ? found.add(v) : walk(v));
  walk(TEXT);
  return [...found];
}

const others = Object.keys(LANGUAGES).filter(code => code !== 'uk');

test('every listed language has its file', () => {
  for (const code of others) assert(existsSync(new URL(`../lang-${code}.mjs`, import.meta.url)), `lang-${code}.mjs is missing`);
});

for (const code of others) {
  test(`${code}: the static interface is fully translated`, async () => {
    const t = makeTranslator((await import(`../lang-${code}.mjs`)).default);
    const missing = staticTexts().filter(x => !t.has(x));
    assert.deepEqual(missing, [], `lang-${code}.mjs has no translation for these texts`);
  });
}

test('en: composed messages are translated piece by piece, user content is left alone', async () => {
  const t = makeTranslator((await import('../lang-en.mjs')).default);
  assert.equal(t('Репетицію зараховано: 01:35 — довше на 00:35 (регламент 01:00).'), 'Rehearsal counted: 01:35 — over by 00:35 (time limit 01:00).');
  assert.equal(t('Вивчено 3 з 18 слайдів · репетицій: 2 · остання 05:00 (запас 00:10)'), 'Learned 3 of 18 slides · rehearsals: 2 · last 05:00 (00:10 to spare)');
  assert.equal(t('Слайд 1. Вступ\nВивчено · точність 80% · план 1 хв 30 с'), 'Слайд 1. Вступ\nLearned · accuracy 80% · plan 1 min 30 s');
  assert.equal(t('🔔 Час повторити: 1 слайд — Вступ'), '🔔 Time to review: 1 slide — Вступ');
  assert.equal(t('Робота з даними'), 'Робота з даними');
  assert.equal(t('Already English'), 'Already English');
});

test('en: messages built in code are translated', async () => {
  const t = makeTranslator((await import('../lang-en.mjs')).default);
  const samples = [
    'Скинути таймер? 02:10 не буде зараховано як репетицію. Запис голосу цієї спроби теж не збережеться.',
    'Ще не зараховано: 00:12 — менше мінімуму 02:26. Продовж таймер або натисни «Скинути таймер».',
    '«Вступ» позначено як «✓ Вивчено». Наступне повторення через 8 год.',
    'deck.pptx · 4 слайди · лише текст. Для оригінального вигляду завантаж PDF.',
    '18 слайдів · презентація PDF · регламент 09:45',
    'Цей проєкт видалено в іншій вкладці або на іншому пристрої.',
    'Проєкт одночасно змінено в іншій вкладці або на іншому пристрої. Збережено версію з цієї вкладки.',
    'Збіг слів: 76%\nПропущено: слово',
    '■ Зупинити запис · 00:05 / 00:25',
    'Помилка розпізнавання: network',
  ];
  for (const s of samples) assert.notEqual(t(s), s, s);
  assert.equal(t('Натисни «Скинути таймер».'), 'Натисни «Скинути таймер».', 'unknown text is left as is');
  assert.equal(t('«Зелений двір» · 4 слайди'), '«Зелений двір» · 4 slides', 'quotes around the user’s own titles stay');
  assert.equal(t('Конфлікт версій — натисни «Retry saving»'), 'Version conflict — press “Retry saving”');
  assert.equal(t('Останній раз 00:23 — запас 00:02 · 125 сл/хв · без довгих пауз'), 'Last time 00:23 — 00:02 to spare · 125 wpm · no long pauses');
  assert.equal(t('«Вступ»: 00:31 — довше на 00:06 · 93 сл/хв, повільно · 1 довга пауза'), '“Вступ”: 00:31 — over by 00:06 · 93 wpm, slow · 1 long pause');
});
