import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchText } from '../src/matcher';
import { MAX_MATCHES, pageMessageSchema, resultSchema, searchSchema } from '../src/protocol';

const run = (text: string, query: string, regex = false, caseSensitive = false) => matchText({ type: 'search', id: 1, text, options: { query, regex, caseSensitive } });
test('literal search escapes every regex metacharacter', () => {
  const text = '.*+?^${}()|[]\\';
  assert.deepEqual(run(text + text, text).matches, [[0, text.length], [text.length, text.length * 2]]);
});
test('case and unicode preserve UTF-16 DOM offsets', () => {
  assert.deepEqual(run('猫😀 Aa aa', 'aa').matches, [[4, 6], [7, 9]]);
  assert.deepEqual(run('猫😀 Aa aa', 'Aa', false, true).matches, [[4, 6]]);
  assert.deepEqual(run('猫😀 Aa', '😀', true).matches, [[1, 3]]);
});
test('regex supports groups, alternatives and character classes', () => {
  assert.deepEqual(run('ID-12 ID-345 no', 'ID-\\d{2,3}', true).matches, [[0, 5], [6, 12]]);
  assert.deepEqual(run('foo bar baz', '(foo|bar)', true).matches, [[0, 3], [4, 7]]);
});
test('invalid expressions return a bounded error without leaking page text', () => {
  assert.equal(run('private page', '[', true).error, 'syntax');
});
test('zero-length Unicode matches terminate and are explicitly flagged', () => {
  const result = run('😀a', '(?=.)|$', true);
  assert.equal(result.zeroLength, true); assert.deepEqual(result.matches, []);
});
test('empty searches and missing matches return no matches', () => {
  assert.deepEqual(run('abc', '').matches, []); assert.deepEqual(run('abc', 'd').matches, []);
});
test('matches are capped with an explicit truncation signal', () => {
  assert.equal(run('a'.repeat(MAX_MATCHES + 1), 'a').matches.length, MAX_MATCHES);
  assert.equal(run('a'.repeat(MAX_MATCHES + 1), 'a').limited, true);
  assert.equal(run('a'.repeat(MAX_MATCHES), 'a').limited, false);
});
test('protocol rejects oversized, malformed and unexpected messages', () => {
  assert.equal(searchSchema.safeParse({ type: 'search', id: 1, text: 'x'.repeat(2_000_001), options: { query: 'a', regex: true, caseSensitive: false } }).success, false);
  assert.equal(pageMessageSchema.safeParse({ type: 'cancel', injected: true }).success, false);
  assert.equal(pageMessageSchema.safeParse({ type: 'search', id: -1 }).success, false);
  assert.equal(resultSchema.safeParse({ type: 'result', id: 1, matches: [[0, -1]], limited: false, zeroLength: false }).success, false);
});
