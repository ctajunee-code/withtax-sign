import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadBackend } from './load.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, 'templates', f), 'utf8');
const keys = (html) => [...new Set([...html.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((m) => m[1]))].sort();
const g = loadBackend(['core.js']);

test('기장계약서 has 9 articles', () => {
  const h = read('기장계약서_v1.html');
  for (const t of ['제1조【업무범위】', '제2조【보수】', '제3조【보수지급방법】', '제4조【계약기간】', '제5조【보수지급의 지체】',
    '제6조【자료들의 제공 및 책임】', '제7조【비밀의 보장】', '제8조【계약해지】', '제9조【기타】']) {
    assert.ok(h.includes(t), t);
  }
});

test('기장계약서 제9조 electronic wording', () => {
  const h = read('기장계약서_v1.html');
  assert.ok(h.includes('본 계약성립을 증명하기 위해 甲과 乙은 본 계약서에 전자적으로 서명하고 전자문서로 각각 보관한다.'));
  assert.ok(!h.includes('2통을 작성'));
});

test('기장계약서 제3조 points to CMS 동의서 and has no account fields', () => {
  const h = read('기장계약서_v1.html');
  assert.ok(h.includes('출금 계좌는 별도 CMS 출금동의서에 따른다'));
  assert.ok(!h.includes('{{계좌번호}}'));
});

test('기장계약서 placeholders', () => assert.deepEqual(keys(read('기장계약서_v1.html')),
  ['계약일', '기장개시월', '대표자', '사업자번호', '상호', '서명이미지', '소재지', '업무범위', '월보수', '직인이미지'].sort()));

test('CMS동의서 placeholders', () => assert.deepEqual(keys(read('CMS동의서_v1.html')),
  ['CMS사업자번호', '계약일', '계좌번호', '금융기관', '대표자', '상호', '서명이미지', '수금시작연월', '예금주', '월보수'].sort()));

test('CMS동의서 keeps 해지 2영업일 문구', () => assert.ok(read('CMS동의서_v1.html').includes('2영업일 이전')));

test('개인정보동의 placeholders and items', () => {
  const h = read('개인정보동의_v1.html');
  assert.deepEqual(keys(h), ['CMS업체']);
  for (const w of ['수집 항목', '이용 목적', '보유', '계약 종료 후 5년', '거부']) assert.ok(h.includes(w), w);
});

test('기장계약서 fills cleanly with all values', () => {
  const h = read('기장계약서_v1.html');
  const vals = Object.fromEntries(keys(h).map((k) => [k, 'X']));
  const out = g.fillTemplate(h, vals, { raw: ['서명이미지', '직인이미지'] });
  assert.ok(!/\{\{/.test(out));
});
