import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet, fakeUtilities, fakeCache, fakeMail, fakeLock, fakeProps, fakeContent, fakeDrive } from './fakes.mjs';

const NOW = new Date('2026-12-20T03:00:00Z'); // 2026-12-20 12:00 KST

const SNAP = {
  values: { 상호: '한빛상사', 사업자번호: '123-45-67890', 대표자: '홍길동', 월보수: '200000', 기장개시월: '2027-01', 업무범위: '①원천세 신고' },
  templates: {
    기장계약서: { name: '세무기장대리계약서', version: 'v1', html: '<p>{{상호}} {{월보수}} {{소재지}} {{계약일}} {{서명이미지}} {{직인이미지}}</p>', customerFields: ['소재지'], consents: ['contract'] },
    CMS동의서: { name: 'CMS 출금동의서', version: 'v1', html: '<p>{{상호}} {{예금주}} {{계좌번호}} {{계약일}} {{서명이미지}}</p>', customerFields: ['예금주', '계좌번호'], consents: ['cms'] },
    개인정보동의: { name: '개인정보 수집·이용 동의', version: 'v1', html: '<p>{{CMS업체}}</p>', customerFields: [], consents: ['privacy'] },
  },
};

function setup(rows) {
  const SpreadsheetApp = fakeSpreadsheet({});
  const Mail = fakeMail();
  const Cache = fakeCache();
  const Props = fakeProps();
  const DriveApp = fakeDrive();
  const g = loadBackend(['core.js', 'sheet.js', 'api.js'], {
    SpreadsheetApp, Utilities: fakeUtilities(), CacheService: Cache, PropertiesService: Props,
    LockService: fakeLock(), MailApp: Mail, ContentService: fakeContent(), DriveApp,
  });
  g.now_ = () => NOW;
  g.setupSheets();
  const st = SpreadsheetApp.ss.sheets['설정'];
  st.appendRow(['notifyEmails', 'office@x.com']);
  st.appendRow(['CMS업체', '효성CMS']);
  const sh = SpreadsheetApp.ss.sheets['계약목록'];
  for (const r of rows) sh.appendRow(g.COLS.map((c) => (c in r ? r[c] : '')));
  const finished = [];
  g.finishContract = (c, inputs, png, email, device, now) => {
    finished.push({ no: c.no, inputs: plain(inputs) });
    g.updateContract(c.no, { 상태: '서명완료' });
    return { files: [{ doc: '기장계약서', fileId: 'D9', filename: 'a.pdf', pdfUrl: 'u', hash: 'h' }] };
  };
  const call = (body) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  return { g, call, mail: Mail.sent, finished, cache: Cache.cache, props: Props.props, DriveApp };
}

const row = (o = {}) => ({
  계약번호: '111111', 기장계약서: true, CMS동의서: true, 상호: '한빛상사', 대표자: '홍길동', 휴대폰: '010-1111-2222',
  작성방식: '비대면', 담당직원: '김직원', 상태: '발송대기', 만료일: '2026-12-25T01:00:00.000Z', 토큰: 'TOK1',
  스냅샷: JSON.stringify(SNAP), 실패횟수: 0, 잠금: false, ...o,
});

const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(300, 7)]).toString('base64');
const goodSubmit = (extra = {}) => ({
  action: 'submit', token: 'TOK1', last4: '2222',
  inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '110-123-456789' },
  consents: { contract: true, cms: true, privacy: true }, signaturePng: PNG, device: 'ua', ...extra,
});

test('open with correct last4 returns view and marks 열람', () => {
  const { g, call } = setup([row()]);
  const r = call({ action: 'open', token: 'TOK1', last4: '2222', device: 'ua' });
  assert.equal(r.ok, true);
  assert.equal(r.view.no, '111111');
  assert.deepEqual(r.view.docs.map((d) => d.id), ['기장계약서', 'CMS동의서']);
  assert.equal(r.view.prefill.월보수, '200,000'); // 보수는 고객이 고칠 수 있는 칸으로, 보낸 금액이 미리 채워짐
  assert.ok(r.view.docs[0].html.includes('{{소재지}}')); // 고객 칸은 그대로 남김
  assert.ok(r.view.privacyHtml.includes('효성CMS'));
  assert.equal(r.view.prefill.CMS사업자번호, '123-45-67890');
  assert.equal(r.view.prefill.수금시작연월, '2027-01');
  assert.equal(g.getContractBy('no', '111111').status, '열람');
});

test('open uses snapshot, not later sheet edits', () => {
  const { g, call } = setup([row({ 월보수: '999999' })]);
  const r = call({ action: 'open', token: 'TOK1', last4: '2222' });
  assert.equal(r.view.prefill.월보수, '200,000');
  assert.ok(r.view.docs[0].html.includes('한빛상사'));
});

test('open wrong last4 counts and 5th locks + mails staff', () => {
  const { g, call, mail } = setup([row()]);
  for (let i = 1; i <= 4; i++) {
    const r = call({ action: 'open', token: 'TOK1', last4: '0000' });
    assert.equal(r.code, 'WRONG_LAST4');
  }
  assert.equal(mail.length, 0);
  const r5 = call({ action: 'open', token: 'TOK1', last4: '0000' });
  assert.equal(r5.code, 'LOCKED');
  assert.equal(mail.length, 1);
  assert.match(mail[0].subject, /잠김/);
  assert.equal(call({ action: 'open', token: 'TOK1', last4: '2222' }).code, 'LOCKED');
  assert.equal(g.getContractBy('no', '111111').locked, true);
});

test('open 대면 needs no last4', () => {
  const { call } = setup([row({ 작성방식: '대면', 만료일: '2026-12-20T14:59:59.000Z' })]);
  assert.equal(call({ action: 'open', token: 'TOK1' }).ok, true);
});

test('open unknown token and expired', () => {
  const { call } = setup([row({ 만료일: '2026-12-19T00:00:00.000Z' })]);
  assert.equal(call({ action: 'open', token: 'NOPE', last4: '2222' }).code, 'NOT_FOUND');
  assert.equal(call({ action: 'open', token: 'TOK1', last4: '2222' }).code, 'EXPIRED');
});

test('lookup 0 / 1 / 2 results, spaces ignored, 대면 excluded', () => {
  const { call } = setup([
    row(),
    row({ 계약번호: '222222', 상호: '두번째상사', 토큰: 'TOK2' }),
    row({ 계약번호: '333333', 대표자: '김철수', 토큰: 'TOK3', 휴대폰: '010-3333-4444', 작성방식: '대면' }),
  ]);
  const none = call({ action: 'lookup', name: '김철수', last4: '4444' });
  assert.equal(none.code, 'NOT_FOUND');
  assert.match(none.message, /이름과 번호를 확인/);
  const two = call({ action: 'lookup', name: '홍 길동', last4: '2222' });
  assert.equal(two.ok, true);
  assert.deepEqual(two.choices.map((c) => c.no).sort(), ['111111', '222222']);
  const one = call({ action: 'lookup', name: '홍길동', last4: '2222', no: '222222' });
  assert.equal(one.view.no, '222222');
  assert.ok(one.ticket.length >= 20);
});

test('global lookup failures pause lookup but not token open', () => {
  const { call } = setup([row()]);
  for (let i = 0; i < 50; i++) assert.equal(call({ action: 'lookup', name: 'x', last4: '0000' }).code, 'NOT_FOUND');
  assert.equal(call({ action: 'lookup', name: '홍길동', last4: '2222' }).code, 'PAUSED');
  assert.equal(call({ action: 'open', token: 'TOK1', last4: '2222' }).ok, true);
});

test('submit with token succeeds and returns downloadToken', () => {
  const { call, finished, props } = setup([row()]);
  const r = call(goodSubmit());
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.downloadToken.length >= 20);
  assert.deepEqual(r.files.map((f) => f.doc), ['기장계약서']);
  assert.equal(finished.length, 1);
  assert.ok(props.getProperty('dl:' + r.downloadToken));
});

test('submit_twice_rejected', () => {
  const { call, finished } = setup([row()]);
  assert.equal(call(goodSubmit()).ok, true);
  assert.equal(call(goodSubmit()).code, 'ALREADY_SIGNED');
  assert.equal(finished.length, 1);
});

test('submit_after_expiry_rejected', () => {
  const { g, call, finished } = setup([row()]);
  g.now_ = () => new Date('2026-12-25T01:00:01Z');
  assert.equal(call(goodSubmit()).code, 'EXPIRED');
  assert.equal(finished.length, 0);
});

test('submit via token re-checks last4', () => {
  const { call, finished } = setup([row()]);
  assert.equal(call(goodSubmit({ last4: '0000' })).code, 'WRONG_LAST4');
  assert.equal(finished.length, 0);
});

test('submit via lookup ticket', () => {
  const { call, finished } = setup([row()]);
  const l = call({ action: 'lookup', name: '홍길동', last4: '2222' });
  const r = call(goodSubmit({ token: undefined, last4: undefined, ticket: l.ticket }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(finished.length, 1);
});

test('submit missing consent or field or signature', () => {
  const { call } = setup([row()]);
  assert.equal(call(goodSubmit({ consents: { contract: true, cms: false, privacy: true } })).code, 'CONSENT_REQUIRED');
  const f = call(goodSubmit({ inputs: { 소재지: '서울', 예금주: ' ', 계좌번호: '1' } }));
  assert.equal(f.code, 'FIELD_REQUIRED');
  assert.deepEqual(f.fields, ['예금주']);
  assert.equal(call(goodSubmit({ signaturePng: 'data:image/png;base64,' })).code, 'SIGNATURE_REQUIRED');
});

test('소재지 may be left blank (no business address)', () => {
  const { call, finished } = setup([row()]);
  const r = call(goodSubmit({ inputs: { 예금주: '홍길동', 계좌번호: '110-123-456789' } }));
  assert.equal(r.ok, true, r.message);
  assert.equal(finished[0].inputs.소재지, '');
});

test('download returns file and expires after 30 days', () => {
  const { g, call, DriveApp } = setup([row()]);
  const fake = { getBlob: () => ({ getBytes: () => [80, 68, 70], getName: () => 'a.pdf' }) };
  DriveApp.files.D9 = fake;
  const r = call(goodSubmit());
  const d = call({ action: 'download', downloadToken: r.downloadToken, doc: '기장계약서' });
  assert.equal(d.ok, true);
  assert.equal(d.filename, 'a.pdf');
  assert.equal(d.base64, 'UERG');
  g.now_ = () => new Date(NOW.getTime() + 31 * 86400000);
  assert.equal(call({ action: 'download', downloadToken: r.downloadToken, doc: '기장계약서' }).code, 'EXPIRED');
});

test('bad json and unknown action', () => {
  const { g, call } = setup([]);
  assert.equal(JSON.parse(g.doPost({ postData: { contents: '{bad' } }).getContent()).code, 'BAD_REQUEST');
  assert.equal(call({ action: 'nope' }).code, 'BAD_REQUEST');
});

// ---- 최종 검토 반영 ----
const PNG_HEAD = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const realPng = 'data:image/png;base64,' + Buffer.concat([PNG_HEAD, Buffer.alloc(300, 7)]).toString('base64');

test('signature injection rejected (quote/HTML after base64)', () => {
  const { call, finished } = setup([row()]);
  const evil = realPng + '" ><style>.doc-list{display:none}</style><img src="https://x/';
  assert.equal(call(goodSubmit({ signaturePng: evil })).code, 'SIGNATURE_REQUIRED');
  assert.equal(finished.length, 0);
});

test('signature must be a real PNG and not huge', () => {
  const { call } = setup([row()]);
  const notPng = 'data:image/png;base64,' + Buffer.alloc(300, 7).toString('base64');
  assert.equal(call(goodSubmit({ signaturePng: notPng })).code, 'SIGNATURE_REQUIRED');
  const huge = 'data:image/png;base64,' + Buffer.concat([PNG_HEAD, Buffer.alloc(600000, 7)]).toString('base64');
  assert.equal(call(goodSubmit({ signaturePng: huge })).code, 'SIGNATURE_REQUIRED');
  assert.equal(call(goodSubmit({ signaturePng: realPng })).ok, true);
});

test('updateContract flushes sheet writes', () => {
  const { g } = setup([row()]);
  const SS = g.SpreadsheetApp;
  const before = SS.flushes;
  g.updateContract('111111', { 상태: '열람' });
  assert.ok(SS.flushes > before);
});

test('invalid email rejected before signing', () => {
  const { call, finished } = setup([row()]);
  assert.equal(call(goodSubmit({ signaturePng: realPng, email: 'abc@' })).code, 'INVALID_EMAIL');
  assert.equal(finished.length, 0);
});

test('expired download keys are cleaned on submit', () => {
  const { call, props } = setup([row()]);
  props.setProperty('dl:old', JSON.stringify({ no: 'x', exp: NOW.getTime() - 1, files: [] }));
  props.setProperty('dl:live', JSON.stringify({ no: 'y', exp: NOW.getTime() + 1000, files: [] }));
  assert.equal(call(goodSubmit({ signaturePng: realPng })).ok, true);
  assert.equal(props.getProperty('dl:old'), null);
  assert.ok(props.getProperty('dl:live'));
});

test('lookup ticket lasts 60 minutes', () => {
  const { g } = setup([]);
  assert.equal(g.TICKET_SECONDS, 3600);
});

test('lookup of a signed contract waiting for staff says it is being checked', () => {
  const { call } = setup([row({ 작성방식: '고객작성', 상태: '확인대기' })]);
  const r = call({ action: 'lookup', name: '홍길동', last4: '2222' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'PENDING_REVIEW');
  assert.match(r.message, /담당자가 확인/);
});

test('lookup of a finished contract says it is already signed, and does not count as a failure', () => {
  const { call } = setup([row({ 상태: '서명완료' })]);
  for (let i = 0; i < 60; i++) assert.equal(call({ action: 'lookup', name: '홍길동', last4: '2222' }).code, 'ALREADY_SIGNED');
  const r = call({ action: 'lookup', name: '홍길동', last4: '2222' });
  assert.match(r.message, /이미 서명/);
});

test('lookup still prefers an open contract over a signed one', () => {
  const { call } = setup([row({ 상태: '서명완료', 계약번호: '999999', 토큰: 'T9' }), row()]);
  const r = call({ action: 'lookup', name: '홍길동', last4: '2222' });
  assert.equal(r.ok, true, r.message);
});

test('a 비대면 contract without a phone never opens with blank digits', () => {
  const { call } = setup([row({ 휴대폰: '' })]);
  assert.equal(call({ action: 'open', token: 'TOK1', last4: '' }).code, 'WRONG_LAST4');
});
