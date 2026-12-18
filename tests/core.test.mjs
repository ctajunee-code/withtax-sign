import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';

const g = loadBackend(['core.js']);
const KST = (s) => new Date(s + '+09:00');

test('newContractNo avoids existing', () => {
  const r = [0.1234567, 0.7654321]; let i = 0;
  assert.equal(g.newContractNo(new Set(['123456']), () => r[i++]), '765432');
});

test('newContractNo pads to 6 digits', () => {
  assert.equal(g.newContractNo(new Set(), () => 0.0000421), '000042');
});

test('newToken is 43-char base64url from 32 bytes', () => {
  const t = g.newToken((n) => Array.from({ length: n }, (_, i) => (i * 37 + 251) % 256));
  assert.equal(t.length, 43);
  assert.match(t, /^[A-Za-z0-9_-]+$/);
});

test('normName strips spaces and lowercases', () => assert.equal(g.normName(' 홍 길동 Kim '), '홍길동kim'));
test('last4', () => assert.equal(g.last4('010-1234-5678'), '5678'));
test('maskAccount', () => assert.equal(g.maskAccount('110-123-456789'), '***-***-**6789'));

test('expiry 비대면 +7d', () =>
  assert.equal(g.expiryFor('비대면', KST('2026-12-18T10:00:00')).toISOString(), '2026-12-25T01:00:00.000Z'));
test('expiry 대면 당일 자정', () =>
  assert.equal(g.expiryFor('대면', KST('2026-12-18T10:00:00')).toISOString(), '2026-12-18T14:59:59.000Z'));
test('expiry 대면 at 00:30 KST is same KST day', () =>
  assert.equal(g.expiryFor('대면', KST('2026-12-19T00:30:00')).toISOString(), '2026-12-19T14:59:59.000Z'));

const now = KST('2026-12-20T12:00:00');
const base = { status: '발송대기', method: '비대면', name: '홍길동', phone: '010-1111-2222', locked: false, expiresAt: '2026-12-25T01:00:00.000Z' };
test('isOpen', () => {
  assert.equal(g.isOpen(base, now), true);
  assert.equal(g.isOpen({ ...base, status: '열람' }, now), true);
  assert.equal(g.isOpen({ ...base, status: '서명완료' }, now), false);
  assert.equal(g.isOpen({ ...base, locked: true }, now), false);
  assert.equal(g.isOpen({ ...base, expiresAt: '2026-12-20T02:59:59.000Z' }, now), false);
});

test('find excludes 대면, signed, expired, locked', () => {
  const list = [
    { ...base, no: '1' },
    { ...base, no: '2', method: '대면' },
    { ...base, no: '3', status: '서명완료' },
    { ...base, no: '4', expiresAt: '2026-12-01T00:00:00.000Z' },
    { ...base, no: '5', locked: true },
    { ...base, no: '6', name: '김철수' },
    { ...base, no: '7', phone: '010-1111-9999' },
  ];
  assert.deepEqual(plain(g.findByNameAndLast4(list, '홍 길동', '2222', now).map((c) => c.no)), ['1']);
});

test('fillTemplate_escapes', () =>
  assert.equal(g.fillTemplate('<b>{{상호}}</b>', { 상호: '<script>{{x}}' }), '<b>&lt;script&gt;{{x}}</b>'));
test('fillTemplate unknown key throws', () => assert.throws(() => g.fillTemplate('{{없음}}', {}), /없음/));
test('fillTemplate raw keys not escaped', () =>
  assert.equal(g.fillTemplate('{{서명이미지}}', { 서명이미지: '<img src="x">' }, { raw: ['서명이미지'] }), '<img src="x">'));
test('fillTemplate keep keys left in place', () =>
  assert.equal(g.fillTemplate('{{상호}} {{소재지}}', { 상호: 'A' }, { keep: ['소재지'] }), 'A {{소재지}}'));
test('fillTemplate numbers and & quotes', () =>
  assert.equal(g.fillTemplate('{{a}}', { a: 'A&"B\'' }), 'A&amp;&quot;B&#39;'));

test('fmtKst', () => assert.equal(g.fmtKst(new Date('2026-12-18T15:00:05Z')), '2026-12-19 00:00:05'));

test('kakaoMessage has link and fallback', () => {
  const m = g.kakaoMessage({ company: '한빛상사' }, 'https://sign.withtax.co.kr/?t=abc');
  assert.match(m, /https:\/\/sign\.withtax\.co\.kr\/\?t=abc/);
  assert.match(m, /sign\.withtax\.co\.kr 에서/);
  assert.match(m, /한빛상사/);
});
