import test from 'node:test';
import assert from 'node:assert/strict';
import {splitSpeech,stripDuration,withDuration,blockSeconds,migrateDurations,titleWithDuration,targetSeconds,replaceSpeechBlocks,
  markStatus,isDue,dueBlocks,reviewDueAt,REVIEW_STEPS,nextForReview,firstLetters,splitDurations} from '../core.mjs';

test('duration moves from the heading into its own field', () => {
  assert.equal(stripDuration('Слайд 1. Титульний · 25 с'), 'Слайд 1. Титульний');
  assert.equal(stripDuration('Вступ (1 хв 30 с)'), 'Вступ');
  assert.equal(stripDuration('Висновки — 2 хв'), 'Висновки');
  assert.equal(stripDuration('Слайд 3. 5 сценаріїв тестування'), 'Слайд 3. 5 сценаріїв тестування');
  assert.equal(stripDuration('Слайд 5'), 'Слайд 5');
  const [a, b] = splitSpeech('Слайд 1. Вступ · 25 с\nПривіт.\nСлайд 2\nДякую.');
  assert.deepEqual([a.title, a.seconds, b.title, b.seconds], ['Слайд 1. Вступ', 25, 'Слайд 2', undefined]);
});

test('own field wins over the heading and feeds the target', () => {
  assert.equal(blockSeconds({title: 'Вступ · 25 с', seconds: 40}), 40);
  assert.equal(blockSeconds({title: 'Вступ · 25 с'}), 25);
  assert.equal(withDuration({title: 'Вступ', seconds: 0}).seconds, undefined);
  assert.equal(targetSeconds({blocks: [{title: 'A', seconds: 30}, {title: 'B · 20 с'}]}), 50);
});

test('old projects are migrated and the plan survives editing the whole speech', () => {
  const p = {blocks: [{title: 'Слайд 1. Вступ · 25 с', text: 'x'}, {title: 'Слайд 2', text: 'y'}]};
  assert.equal(migrateDurations(p), true);
  assert.deepEqual(p.blocks[0], {title: 'Слайд 1. Вступ', text: 'x', seconds: 25});
  assert.equal(migrateDurations(p), false);
  assert.equal(titleWithDuration(p.blocks[0]), 'Слайд 1. Вступ · 25 с');
  const kept = replaceSpeechBlocks([{...p.blocks[0], status: 'known'}], splitSpeech('Слайд 1. Вступ · 25 с\nx'));
  assert.equal(kept[0].status, 'known');
  assert.equal(kept[0].seconds, 25);
});

test('spaced review schedule', () => {
  const now = Date.parse('2026-12-08T10:00:00Z'), b = {status: 'new'};
  markStatus(b, 'known', now);
  assert.equal(b.streak, 1);
  assert.equal(reviewDueAt(b), now + REVIEW_STEPS[0] * 1000);
  assert.equal(isDue(b, now + 60_000), false);
  markStatus(b, 'known', now + 60_000); // too early: schedule does not advance
  assert.equal(b.streak, 1);
  const later = now + REVIEW_STEPS[0] * 1000 + 1;
  assert.equal(isDue(b, later), true);
  markStatus(b, 'known', later);
  assert.equal(b.streak, 2);
  assert.equal(reviewDueAt(b), later + REVIEW_STEPS[1] * 1000);
  markStatus(b, 'review', later);
  assert.equal(isDue(b, later), true);
  assert.deepEqual(dueBlocks([{status: 'new'}, b], later), [1]);
});

test('due slides come first in the review order', () => {
  const old = new Date(Date.now() - 30 * 86400e3).toISOString();
  const blocks = [{status: 'new'}, {status: 'new'}, {status: 'known', streak: 1, lastReview: old}];
  assert.equal(nextForReview(blocks, 0), 2);
});

test('first-letter mode and rehearsal split', () => {
  assert.deepEqual(firstLetters('«Вітаю!»'), {lead: '«', first: 'В', rest: 'ітаю', tail: '!»'});
  assert.equal(firstLetters('2026'), null);
  assert.deepEqual(splitDurations([30, 55], 80), [30, 25, 25]);
  assert.deepEqual(splitDurations([], 80), [80]);
});

test('random order: a full shuffle, repaired after slides change, stepping both ways', async () => {
  const {shuffledOrder, fixOrder, stepInOrder} = await import('../core.mjs');
  const o = shuffledOrder(10);
  assert.deepEqual([...o].sort((a, b) => a - b), [...Array(10).keys()]);
  assert.deepEqual(fixOrder([2, 0, 1], 3), [2, 0, 1]);
  assert.deepEqual(fixOrder([4, 2, 0, 3, 1], 3), [2, 0, 1], 'removed slides drop out, order of the rest stays');
  const grown = fixOrder([2, 0, 1], 5);
  assert.deepEqual([...grown].sort(), [0, 1, 2, 3, 4]);
  assert.deepEqual(grown.filter(i => i < 3), [2, 0, 1], 'new slides are inserted without reordering known ones');
  assert.equal(stepInOrder([2, 0, 1], 0, 1), 1);
  assert.equal(stepInOrder([2, 0, 1], 0, -1), 2);
  assert.equal(stepInOrder([2, 0, 1], 2, -1), null);
  assert.equal(stepInOrder([2, 0, 1], 1, 1), null);
});

test('next slide to review follows the random order among equally urgent slides', async () => {
  const {nextForReview} = await import('../core.mjs');
  const blocks = [{status: 'new'}, {status: 'new'}, {status: 'new'}, {status: 'review'}];
  assert.equal(nextForReview(blocks, 0), 3, 'marked for review still comes first');
  blocks[3].status = 'new';
  assert.equal(nextForReview(blocks, 0), 1, 'normal order: the next number');
  assert.equal(nextForReview(blocks, 0, [0, 2, 3, 1]), 2, 'random order: the next one in the shuffled list');
  assert.equal(nextForReview(blocks, 1, [0, 2, 3, 1]), 0, 'wraps around the shuffled list');
});

test('delivery report: pace per slide and overall, long pauses per slide', async () => {
  const {deliveryReport, tempoVerdict} = await import('../core.mjs');
  const w = n => Array(n).fill('слово').join(' ');
  const blocks = [{text: w(60)}, {text: w(30)}, {text: w(20)}];
  const r = deliveryReport(blocks, {seconds: 90, slides: [30, 20, 40], delivery: {pauses: [{at: 10, seconds: 4}, {at: 60, seconds: 3.5}], speech: 70}});
  assert.equal(r.wpm, 73);
  assert.deepEqual(r.segments.map(s => s.wpm), [120, 90, 30]);
  assert.deepEqual(r.segments.map(s => s.tempo), ['ok', 'slow', 'slow']);
  assert.deepEqual(r.segments.map(s => s.pauses), [1, 0, 1]);
  const fewer = deliveryReport(blocks, {seconds: 60, slides: [30, 30]});
  assert.equal(fewer.segments[1].words, 50, 'the last segment covers the remaining slides');
  assert.equal(fewer.pauses, null, 'pauses not tracked');
  assert.equal(tempoVerdict(170), 'fast');
  assert.equal(tempoVerdict(130), 'ok');
});

test('pace of one slide and long-pause wording', async () => {
  const {paceOf, longPauses} = await import('../core.mjs');
  assert.equal(paceOf(60, 30), 120);
  assert.equal(paceOf(60, 3), null, 'too short to judge');
  assert.equal(paceOf(0, 30), null);
  assert.deepEqual([1, 2, 5, 11, 21, 22, 25].map(longPauses), ['1 довга пауза', '2 довгі паузи', '5 довгих пауз', '11 довгих пауз', '21 довга пауза', '22 довгі паузи', '25 довгих пауз']);
});
