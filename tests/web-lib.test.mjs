import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../web/lib.js');

test('validLast4', () => {
  assert.equal(L.validLast4('1234'), true);
  assert.equal(L.validLast4('12a4'), false);
  assert.equal(L.validLast4('123'), false);
  assert.equal(L.validLast4(' 1234 '), true);
});

test('validateInputs returns blank field names', () => {
  assert.deepEqual(L.validateInputs(['예금주', '계좌번호'], { 예금주: ' ' }), ['예금주', '계좌번호']);
  assert.deepEqual(L.validateInputs(['소재지'], { 소재지: '서울' }), []);
});

test('validateInputs lets 소재지 and 월보수 stay blank', () => {
  assert.deepEqual(L.validateInputs(['월보수', '소재지', '예금주'], {}), ['예금주']);
});

test('isSignatureEmpty', () => {
  assert.equal(L.isSignatureEmpty([]), true);
  assert.equal(L.isSignatureEmpty([[{ x: 1, y: 1 }]]), true);
  const pts = Array.from({ length: 12 }, (_, i) => ({ x: i, y: i }));
  assert.equal(L.isSignatureEmpty([pts]), false);
});

test('device block after 5 fails for 10 minutes', () => {
  const store = {};
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) L.recordFail(store, t0);
  assert.equal(L.deviceKeyBlocked(store, t0), false);
  L.recordFail(store, t0);
  assert.equal(L.deviceKeyBlocked(store, t0), true);
  assert.equal(L.deviceKeyBlocked(store, t0 + 10 * 60000 + 1000), false);
});

test('fieldInputHtml replaces customer placeholders with inputs', () => {
  const h = L.fieldInputHtml('<td>{{소재지}}</td><td>{{계좌번호}}</td>', ['소재지', '계좌번호'], { 계좌번호: '1<2' });
  assert.match(h, /<input[^>]*data-field="소재지"/);
  assert.match(h, /value="1&lt;2"/);
  assert.ok(!h.includes('{{'));
});

test('fieldInputHtml same field twice gets one input then mirror text', () => {
  const h = L.fieldInputHtml('{{예금주}} ... {{예금주}}', ['예금주'], {});
  assert.equal((h.match(/<input/g) || []).length, 1);
  assert.match(h, /data-mirror="예금주"/);
});

test('scopeText numbers the chosen tasks like the paper contract', () => {
  assert.equal(L.scopeText(['원천세 신고', '부가가치세 신고']), '①원천세 신고 ②부가가치세 신고');
  assert.equal(L.scopeText([]), '');
});
