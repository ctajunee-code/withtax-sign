import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet, fakeUtilities, fakeCache, fakeMail, fakeLock, fakeProps, fakeContent, fakeDrive } from './fakes.mjs';

const NOW = new Date('2026-12-18T01:00:00Z'); // 10:00 KST

function setup(rowOverrides = {}, { templates = true } = {}) {
  const SpreadsheetApp = fakeSpreadsheet({});
  const g = loadBackend(['core.js', 'sheet.js', 'api.js', 'admin.js'], {
    SpreadsheetApp, Utilities: fakeUtilities(), CacheService: fakeCache(), PropertiesService: fakeProps(),
    LockService: fakeLock(), MailApp: fakeMail(), ContentService: fakeContent(), DriveApp: fakeDrive(),
  });
  g.now_ = () => NOW;
  g.setupSheets();
  const ss = SpreadsheetApp.ss;
  if (templates) {
    const t = ss.sheets['양식'];
    t.appendRow(['기장계약서', '세무기장대리계약서', 'v1', '<p>{{상호}} {{월보수}} {{소재지}}</p>', '상호, 사업자번호, 대표자, 월보수, 기장개시월, 업무범위', '소재지', 'contract', '예']);
    t.appendRow(['CMS동의서', 'CMS 출금동의서', 'v1', '<p>{{예금주}}</p>', '상호, 대표자, 월보수', '예금주', 'cms', '예']);
    t.appendRow(['용역계약서', '용역계약서', 'v0', '', '', '', 'service', '아니오']);
    t.appendRow(['개인정보동의', '개인정보 수집·이용 동의', 'v1', '<p>{{CMS업체}}</p>', '', '', 'privacy', '예']);
  }
  const base = { 기장계약서: true, CMS동의서: true, 용역계약서: false, 상호: '한빛상사', 사업자번호: '123-45-67890', 대표자: '홍길동',
    휴대폰: '010-1111-2222', 월보수: '200000', 기장개시월: '2027-01', 업무범위: '①원천세', 작성방식: '비대면', 담당직원: '김직원', ...rowOverrides };
  ss.sheets['계약목록'].appendRow(g.COLS.map((c) => (c in base ? base[c] : '')));
  return { g, ss, sheet: ss.sheets['계약목록'] };
}

test('createLinkForRow writes no, token, expiry, snapshot, status, link', () => {
  const { g } = setup();
  const r = g.createLinkForRow(2, NOW);
  assert.match(r.no, /^\d{6}$/);
  assert.match(r.url, /^https:\/\/sign\.withtax\.co\.kr\/\?t=[A-Za-z0-9_-]{43}$/);
  assert.match(r.message, /한빛상사/);
  const c = g.getContractBy('no', r.no);
  assert.equal(c.status, '발송대기');
  assert.equal(c.expiresAt, '2026-12-25T01:00:00.000Z');
  assert.equal(c.link, r.url);
  assert.equal(c.snapshot.values.월보수, '200000');
  assert.deepEqual(plain(Object.keys(c.snapshot.templates)).sort(), ['CMS동의서', '개인정보동의', '기장계약서'].sort());
});

test('대면 link has f=1 and same-day expiry', () => {
  const { g } = setup({ 작성방식: '대면' });
  const r = g.createLinkForRow(2, NOW);
  assert.match(r.url, /&f=1$/);
  assert.equal(g.getContractBy('no', r.no).expiresAt, '2026-12-18T14:59:59.000Z');
});

test('blank info fields are allowed (no business number)', () => {
  const { g } = setup({ 상호: '', 사업자번호: '', 대표자: '', 휴대폰: '', 월보수: '', 기장개시월: '', 업무범위: '', 담당직원: '', 작성방식: '대면' });
  const r = g.createLinkForRow(2, NOW);
  assert.ok(r.no);
});

test('비대면 needs a phone number (the customer opens it with the last 4 digits)', () => {
  assert.throws(() => setup({ 휴대폰: '' }).g.createLinkForRow(2, NOW), /카카오톡.*휴대폰/);
  assert.ok(setup({ 휴대폰: '', 작성방식: '대면' }).g.createLinkForRow(2, NOW).no);
});

test('no document checked', () => {
  const { g } = setup({ 기장계약서: false, CMS동의서: false });
  assert.throws(() => g.createLinkForRow(2, NOW), /문서를 1개 이상/);
});

test('용역계약서 not yet registered is refused', () => {
  const { g } = setup({ 용역계약서: true });
  assert.throws(() => g.createLinkForRow(2, NOW), /용역계약서 양식이 아직 등록되지 않았습니다/);
});

test('bad phone and bad method', () => {
  assert.throws(() => setup({ 휴대폰: '1234' }).g.createLinkForRow(2, NOW), /휴대폰/);
  assert.throws(() => setup({ 작성방식: '' }).g.createLinkForRow(2, NOW), /작성방식/);
});

test('second create on same row is refused; signed row refused', () => {
  const { g } = setup();
  const r = g.createLinkForRow(2, NOW);
  assert.throws(() => g.createLinkForRow(2, NOW), /다시 보내기/);
  g.updateContract(r.no, { 상태: '서명완료' });
  assert.throws(() => g.resendRow(2, NOW), /서명이 끝난/);
});

test('resend makes new token, old token dead, unlocks, keeps no', () => {
  const { g } = setup();
  const r1 = g.createLinkForRow(2, NOW);
  const oldTok = g.getContractBy('no', r1.no).token;
  g.updateContract(r1.no, { 잠금: true, 실패횟수: 5, 월보수: '300000' });
  const r2 = g.resendRow(2, new Date(NOW.getTime() + 86400000));
  assert.equal(r2.no, r1.no);
  assert.equal(g.getContractBy('token', oldTok), null);
  const c = g.getContractBy('no', r1.no);
  assert.equal(c.locked, false);
  assert.equal(c.failCount, 0);
  assert.equal(c.status, '발송대기');
  assert.equal(c.snapshot.values.월보수, '300000');
});

test('snapshot freezes values: sheet edit after link does not change open view', () => {
  const { g } = setup();
  const r = g.createLinkForRow(2, NOW);
  g.updateContract(r.no, { 월보수: '999999' });
  const tok = g.getContractBy('no', r.no).token;
  const res = JSON.parse(g.doPost({ postData: { contents: JSON.stringify({ action: 'open', token: tok, last4: '2222' }) } }).getContent());
  assert.equal(res.ok, true);
  assert.equal(res.view.prefill.월보수, '200,000');
});

test('date cells from Sheets become YYYY-MM (월 fields) or YYYY-MM-DD', () => {
  const { g } = setup({ 기장개시월: new Date('2026-12-31T15:00:00Z') });
  const r = g.createLinkForRow(2, NOW);
  assert.equal(g.getContractBy('no', r.no).snapshot.values.기장개시월, '2027년 1월');
  assert.equal(g.cellText(new Date('2027-03-04T15:00:00Z'), '계약일'), '2027-03-05');
  assert.equal(g.cellText(' 2027-01 ', '기장개시월'), '2027년 1월');
  assert.equal(g.cellText(new Date('2027-02-28T15:00:00Z'), '기장개시월'), '2027년 3월');
  assert.equal(g.cellText('2027년 3월', '기장개시월'), '2027년 3월');
});

test('a contract number starting with 0 keeps the 0 in 계약목록 and 기록', () => {
  const { g, ss, sheet } = setup();
  g.newContractNo = () => '040274';
  assert.equal(g.createLinkForRow(2, NOW).no, '040274');
  assert.equal(sheet.data[1][0], '040274');
  assert.equal(ss.sheets['기록'].data.at(-1)[1], '040274');
  sheet.data[1][0] = 40274; // 예전에 0이 빠진 행도 「다시 보내기」 하면 바로잡힘
  g.resendRow(2, NOW);
  assert.equal(sheet.data[1][0], '040274');
});
