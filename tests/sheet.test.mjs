import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet } from './fakes.mjs';

function setup(rows = []) {
  const SpreadsheetApp = fakeSpreadsheet({});
  const g = loadBackend(['core.js', 'sheet.js'], { SpreadsheetApp });
  g.setupSheets();
  const sh = SpreadsheetApp.ss.sheets['계약목록'];
  for (const r of rows) {
    const row = g.COLS.map((c) => (c in r ? r[c] : ''));
    sh.appendRow(row);
  }
  return { g, ss: SpreadsheetApp.ss };
}

test('setupSheets creates 4 tabs with headers and checkboxes', () => {
  const { g, ss } = setup();
  assert.deepEqual(Object.keys(ss.sheets).sort(), ['계약목록', '기록', '설정', '양식'].sort());
  assert.deepEqual(plain(ss.sheets['계약목록'].data[0]), plain(g.COLS));
  assert.ok(ss.sheets['계약목록'].insertedCheckboxes.length >= 1);
  g.setupSheets(); // 두 번 실행해도 머리글 중복 없음
  assert.equal(ss.sheets['계약목록'].data.length, 1);
});

test('readContracts maps columns', () => {
  const { g } = setup([{
    계약번호: '111111', 기장계약서: true, CMS동의서: true, 용역계약서: false, 상호: '한빛상사', 대표자: '홍길동',
    휴대폰: '010-1111-2222', 작성방식: '비대면', 상태: '발송대기', 만료일: '2026-12-25T01:00:00.000Z',
    토큰: 'tok', 스냅샷: '{"월보수":"200000"}', 실패횟수: 2, 잠금: false,
  }]);
  const [c] = g.readContracts();
  assert.equal(c.no, '111111');
  assert.equal(c.row, 2);
  assert.deepEqual(plain(c.docs), ['기장계약서', 'CMS동의서']);
  assert.equal(c.company, '한빛상사');
  assert.equal(c.name, '홍길동');
  assert.equal(c.method, '비대면');
  assert.equal(c.token, 'tok');
  assert.equal(c.snapshot.월보수, '200000');
  assert.equal(c.failCount, 2);
  assert.equal(c.locked, false);
});

test('readContracts skips blank rows and keeps leading zeros', () => {
  const { g } = setup([{ 계약번호: '' }, { 계약번호: 42 }]);
  const list = g.readContracts();
  assert.equal(list.length, 1);
  assert.equal(list[0].no, '000042');
});

test('getContractBy token and no', () => {
  const { g } = setup([{ 계약번호: '111111', 토큰: 'aaa' }, { 계약번호: '222222', 토큰: 'bbb' }]);
  assert.equal(g.getContractBy('token', 'bbb').no, '222222');
  assert.equal(g.getContractBy('no', '111111').token, 'aaa');
  assert.equal(g.getContractBy('token', ''), null);
  assert.equal(g.getContractBy('token', 'zzz'), null);
});

test('update_by_contract_no_after_row_shift', () => {
  const { g, ss } = setup([{ 계약번호: '111111' }, { 계약번호: '222222' }, { 계약번호: '333333' }]);
  ss.sheets['계약목록'].deleteRow(2); // 111111 삭제 → 222222 가 2행으로 올라감
  g.updateContract('222222', { 상태: '서명완료', 실패횟수: 0 });
  const c = g.getContractBy('no', '222222');
  assert.equal(c.status, '서명완료');
  assert.equal(c.row, 2);
  assert.equal(g.getContractBy('no', '333333').status, '');
});

test('updateContract unknown no throws', () => {
  const { g } = setup([{ 계약번호: '111111' }]);
  assert.throws(() => g.updateContract('999999', { 상태: 'x' }), /999999/);
});

test('readTemplate parses field lists', () => {
  const { g, ss } = setup();
  ss.sheets['양식'].appendRow(['기장계약서', '세무기장대리계약서', 'v1', '<p>{{상호}}</p>', '상호, 대표자', '소재지', 'contract', '예']);
  const t = g.readTemplate('기장계약서');
  assert.equal(t.version, 'v1');
  assert.deepEqual(plain(t.staffFields), ['상호', '대표자']);
  assert.deepEqual(plain(t.customerFields), ['소재지']);
  assert.deepEqual(plain(t.consents), ['contract']);
  assert.equal(t.enabled, true);
  assert.equal(g.readTemplate('없음'), null);
});

test('readSettings', () => {
  const { g, ss } = setup();
  const s = ss.sheets['설정'];
  s.appendRow(['pdfFolderId', 'F1']);
  s.appendRow(['notifyEmails', 'a@x.com, b@x.com']);
  s.appendRow(['validDays', '7']);
  const st = g.readSettings();
  assert.equal(st.pdfFolderId, 'F1');
  assert.deepEqual(plain(st.notifyEmails), ['a@x.com', 'b@x.com']);
  assert.equal(st.validDays, 7);
});

test('logEvent appends KST time row', () => {
  const { g, ss } = setup();
  g.logEvent('열람', '111111', { device: 'iPhone' }, new Date('2026-12-18T01:02:03Z'));
  const last = ss.sheets['기록'].data.at(-1);
  assert.deepEqual(plain(last.slice(0, 3)), ['2026-12-18 10:02:03', '111111', '열람']);
  assert.match(last[3], /iPhone/);
});

test('setupSheets prefills setting keys once', () => {
  const { g, ss } = setup();
  g.setupSheets();
  const keys = ss.sheets['설정'].data.slice(1).map((r) => r[0]);
  assert.deepEqual(plain(keys), ['pdfFolderId', 'sealFileId', 'notifyEmails', 'validDays', 'CMS업체']);
  assert.equal(ss.sheets['설정'].data[4][1], 7);
});
