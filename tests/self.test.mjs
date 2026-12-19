// 고객 직접 작성, 보수 수정 → 확인대기 → 직원 확정/반려
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet, fakeUtilities, fakeCache, fakeMail, fakeLock, fakeProps, fakeContent, fakeDrive } from './fakes.mjs';

const NOW = new Date('2026-12-20T03:00:00Z'); // 12:00 KST
const PW = 'correct-horse-9';
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(300, 7)]).toString('base64');

function setup() {
  const SpreadsheetApp = fakeSpreadsheet({});
  const Mail = fakeMail();
  const DriveApp = fakeDrive();
  const g = loadBackend(['core.js', 'sheet.js', 'api.js', 'finish.js', 'admin.js', 'staff.js', 'self.js'], {
    SpreadsheetApp, Utilities: fakeUtilities(), CacheService: fakeCache(), PropertiesService: fakeProps(),
    LockService: fakeLock(), MailApp: Mail, ContentService: fakeContent(), DriveApp,
  });
  g.now_ = () => NOW;
  g.setupSheets();
  const ss = SpreadsheetApp.ss;
  const st = ss.sheets['설정'];
  st.data = st.data.filter((r) => r[0] !== 'pdfFolderId' && r[0] !== 'notifyEmails');
  st.appendRow(['pdfFolderId', 'ROOT']);
  st.appendRow(['notifyEmails', 'office@x.com']);
  for (let i = 0; i < 3; i++) ss.sheets['계약목록'].appendRow(g.COLS.map((c, j) => (j >= 1 && j <= 3 ? false : '')));
  const t = ss.sheets['양식'];
  t.appendRow(['기장계약서', '세무기장대리계약서', 'v1', '<p>{{상호}} 금 {{월보수}}원 {{소재지}} {{서명이미지}}</p>', '상호, 사업자번호, 대표자, 월보수, 기장개시월, 업무범위', '소재지', 'contract', '예']);
  t.appendRow(['CMS동의서', 'CMS 출금동의서', 'v1', '<p>{{예금주}} {{계좌번호}} 월 {{월보수}}원</p>', '상호, 대표자, 월보수', '예금주, 계좌번호', 'cms', '예']);
  t.appendRow(['용역계약서', '용역계약서', 'v0', '', '', '', 'service', '아니오']);
  t.appendRow(['개인정보동의', '개인정보 수집·이용 동의', 'v1', '<p>x</p>', '', '', 'privacy', '예']);
  const finished = [];
  g.finishContract = (c, inputs, png, email, device, when) => {
    finished.push({ no: c.no, inputs: plain(inputs), png, email, device, when: when.toISOString(), fee: c.snapshot.values.월보수 });
    g.updateContract(c.no, { 상태: '서명완료' });
    return { files: [{ doc: '기장계약서', fileId: 'D9', filename: 'a.pdf', pdfUrl: 'u', hash: 'h' }] };
  };
  const call = (body) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  return { g, ss, call, mail: Mail.sent, finished, DriveApp, sheet: ss.sheets['계약목록'] };
}

const col = (g, sheet, rowNo, k) => sheet.data[rowNo - 1][g.COLS.indexOf(k)];

function staffLink(g, call, method = '비대면') {
  g.setStaffPassword_(PW);
  const session = call({ action: 'staffLogin', password: PW }).session;
  const r = call({ action: 'staffCreate', session, docs: ['기장계약서', 'CMS동의서'], method, staff: '박경준',
    values: { 상호: '한빛상사', 사업자번호: '1234567890', 대표자: '홍길동', 휴대폰: '01011112222', 월보수: '200000', 기장개시월: '2027-01', 업무범위: '①원천세' } });
  assert.equal(r.ok, true, r.message);
  return { session, no: r.no, token: new URL(r.url).searchParams.get('t') };
}

const signBody = (extra = {}) => ({
  action: 'submit', inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003' },
  consents: { contract: true, cms: true, privacy: true }, signaturePng: PNG, device: 'ua', ...extra,
});

// ---------- 보수를 고객이 고칠 수 있음 ----------

test('view lets the customer edit 월보수, prefilled with the staff amount', () => {
  const { call, g } = setup();
  const { token } = staffLink(g, call);
  const r = call({ action: 'open', token, last4: '2222' });
  assert.equal(r.ok, true, r.message);
  assert.ok(r.view.docs[0].customerFields.includes('월보수'));
  assert.ok(r.view.docs[1].customerFields.includes('월보수'));
  assert.match(r.view.docs[0].html, /\{\{월보수\}\}/);
  assert.equal(r.view.prefill.월보수, '200,000');
});

test('same fee → signed at once as before', () => {
  const { call, g, finished } = setup();
  const { token, no } = staffLink(g, call);
  const r = call(signBody({ token, last4: '2222', inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '200,000' } }));
  assert.equal(r.ok, true, r.message);
  assert.ok(!r.pending);
  assert.equal(finished.length, 1);
  assert.equal(finished[0].no, no);
});

test('fee left out of inputs counts as unchanged', () => {
  const { call, g, finished } = setup();
  const { token } = staffLink(g, call);
  assert.equal(call(signBody({ token, last4: '2222' })).ok, true);
  assert.equal(finished.length, 1);
});

test('changed fee needs an email, then waits for staff (확인대기)', () => {
  const { call, g, finished, sheet, mail, DriveApp } = setup();
  const { token, no } = staffLink(g, call);
  const inputs = { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '180000', 계좌번호: '110-123-456789' };
  assert.equal(call(signBody({ token, last4: '2222', inputs })).code, 'EMAIL_REQUIRED');
  const r = call(signBody({ token, last4: '2222', inputs, email: 'ceo@x.com' }));
  assert.equal(r.ok, true, r.message);
  assert.equal(r.pending, true);
  assert.equal(finished.length, 0);
  assert.equal(col(g, sheet, 2, '상태'), '확인대기');
  assert.equal(col(g, sheet, 2, '월보수'), '180000');
  assert.equal(col(g, sheet, 2, '계좌'), g.maskAccount('110-123-456789'));
  assert.ok(!JSON.stringify(sheet.data).includes('110-123-456789')); // 전체 계좌는 시트에 없음
  const fileId = col(g, sheet, 2, '대기파일');
  assert.ok(DriveApp.files[fileId]);
  assert.ok(mail.some((m) => m.to === 'office@x.com' && /확인 요청/.test(m.subject) && /180,000/.test(m.body)));
  assert.equal(g.getContractBy('no', no).status, '확인대기');
});

test('bad fee text is refused', () => {
  const { call, g } = setup();
  const { token } = staffLink(g, call);
  const r = call(signBody({ token, last4: '2222', email: 'a@b.co', inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '0' } }));
  assert.equal(r.code, 'FIELD_REQUIRED');
});

// ---------- 직원 확정 / 반려 ----------

test('staff confirm finishes with the customer fee, signing time and full inputs', () => {
  const { call, g, finished, sheet, DriveApp } = setup();
  const { token, no, session } = staffLink(g, call);
  const inputs = { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '180000', 계좌번호: '110-123-456789' };
  call(signBody({ token, last4: '2222', inputs, email: 'ceo@x.com' }));
  const fileId = col(g, sheet, 2, '대기파일');
  g.now_ = () => new Date(NOW.getTime() + 3600000);
  const r = call({ action: 'staffConfirm', session, no });
  assert.equal(r.ok, true, r.message);
  assert.equal(finished.length, 1);
  const f = finished[0];
  assert.equal(f.png, PNG);
  assert.equal(f.email, 'ceo@x.com');
  assert.equal(f.when, NOW.toISOString()); // 서명한 시각으로 남김
  assert.equal(f.inputs.계좌번호, '110-123-456789');
  assert.equal(f.inputs.월보수, '180000');
  assert.equal(f.fee, '180000');
  assert.equal(col(g, sheet, 2, '상태'), '서명완료');
  assert.equal(DriveApp.files[fileId].trashed, true);
});

test('confirm only works on 확인대기 and needs login', () => {
  const { call, g } = setup();
  const { no, session } = staffLink(g, call);
  assert.equal(call({ action: 'staffConfirm', session, no }).code, 'INVALID');
  assert.equal(call({ action: 'staffConfirm', session: 'x', no }).code, 'STAFF_AUTH');
});

test('staff reject marks 반려 and tells the customer', () => {
  const { call, g, finished, sheet, mail, DriveApp } = setup();
  const { token, no, session } = staffLink(g, call);
  call(signBody({ token, last4: '2222', email: 'ceo@x.com', inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '1' } }));
  const fileId = col(g, sheet, 2, '대기파일');
  const r = call({ action: 'staffReject', session, no, reason: '보수 금액 확인 필요' });
  assert.equal(r.ok, true);
  assert.equal(col(g, sheet, 2, '상태'), '반려');
  assert.equal(finished.length, 0);
  assert.equal(DriveApp.files[fileId].trashed, true);
  assert.ok(mail.some((m) => m.to === 'ceo@x.com' && /보수 금액 확인 필요/.test(m.body)));
});

test('staffList shows pending details for review', () => {
  const { call, g } = setup();
  const { token, session } = staffLink(g, call);
  call(signBody({ token, last4: '2222', email: 'ceo@x.com', inputs: { 소재지: '서울', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '180000' } }));
  const it = call({ action: 'staffList', session }).items[0];
  assert.equal(it.status, '확인대기');
  assert.equal(it.fee, '180,000');
  assert.equal(it.feeBefore, '200,000');
  assert.equal(it.scope, '①원천세');
});

// ---------- 고객 직접 작성 ----------

const SELF = {
  action: 'selfStart', docs: ['기장계약서', 'CMS동의서'],
  values: { 상호: '새싹상회', 사업자번호: '2223334444', 대표자: '김새싹', 휴대폰: '010-3333-4444', 월보수: '150000', 기장개시월: '2027-02', 업무범위: '①원천세 신고 ②부가가치세 신고' },
};

test('selfStart checks fields and writes nothing to the sheet', () => {
  const { call, g, sheet } = setup();
  const bad = call({ ...SELF, docs: [] });
  assert.equal(bad.code, 'INVALID');
  const blank = call({ ...SELF, values: { 상호: '', 사업자번호: '', 대표자: '', 휴대폰: '', 월보수: '', 기장개시월: '', 업무범위: '' } });
  assert.equal(blank.ok, true, blank.message);
  const r = call(SELF);
  assert.equal(r.ok, true, r.message);
  assert.ok(r.selfTicket);
  assert.equal(r.view.self, true);
  assert.equal(r.view.prefill.월보수, '150,000');
  assert.ok(sheet.data.slice(1).every((row) => !row[g.COLS.indexOf('상호')]));
});

test('self submit creates a 확인대기 row (email required) for staff to confirm', () => {
  const { call, g, sheet, finished } = setup();
  const s = call(SELF);
  const body = signBody({ selfTicket: s.selfTicket, inputs: { 소재지: '부산', 예금주: '김새싹', 계좌번호: '1002003', 월보수: '150000' } });
  assert.equal(call(body).code, 'EMAIL_REQUIRED');
  const r = call({ ...body, email: 'me@x.com' });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.pending, true);
  assert.equal(finished.length, 0);
  assert.equal(col(g, sheet, 2, '상호'), '새싹상회');
  assert.equal(col(g, sheet, 2, '작성방식'), '고객작성');
  assert.equal(col(g, sheet, 2, '상태'), '확인대기');
  assert.equal(col(g, sheet, 2, '휴대폰'), '010-3333-4444');
  assert.equal(col(g, sheet, 2, '사업자번호'), '222-33-34444');
  assert.match(String(col(g, sheet, 2, '계약번호')), /^\d{6}$/);
  // 같은 표로 두 번 제출 불가
  assert.equal(call({ ...body, email: 'me@x.com' }).code, 'EXPIRED');
});

test('self ticket can be used to confirm later by staff', () => {
  const { call, g, finished } = setup();
  g.setStaffPassword_(PW);
  const session = call({ action: 'staffLogin', password: PW }).session;
  const s = call(SELF);
  const r = call({ ...signBody({ selfTicket: s.selfTicket, inputs: { 소재지: '부산', 예금주: '김새싹', 계좌번호: '1002003' } }), email: 'me@x.com' });
  const no = call({ action: 'staffList', session }).items[0].no;
  assert.equal(call({ action: 'staffConfirm', session, no }).ok, true);
  assert.equal(finished[0].fee, '150000');
  assert.equal(r.pending, true);
});

test('self submissions are limited per hour', () => {
  const { call, g } = setup();
  for (let i = 0; i < g.SELF_LIMIT; i++) g.CacheService.getScriptCache().put(g.selfKey_(), String(i + 1));
  assert.equal(call(SELF).code, 'PAUSED');
});

// ---------- 직원 미리보기 ----------

test('staff can preview a 확인대기 contract with the customer inputs and signature', () => {
  const { call, g } = setup();
  const { token, no, session } = staffLink(g, call);
  call(signBody({ token, last4: '2222', email: 'ceo@x.com', inputs: { 소재지: '부산', 예금주: '홍길동', 계좌번호: '1002003', 월보수: '180000' } }));
  assert.equal(call({ action: 'staffPreview', session: 'x', no }).code, 'STAFF_AUTH');
  const r = call({ action: 'staffPreview', session, no });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.docs.map((d) => d.id), ['기장계약서', 'CMS동의서', '개인정보동의']);
  assert.match(r.docs[0].html, /180,000/);
  assert.match(r.docs[0].html, /부산/);
  assert.ok(r.docs.some((d) => d.html.includes(PNG)));
  assert.equal(r.status, '확인대기');
});

test('staff can preview a contract before making it, nothing is written', () => {
  const { call, g, sheet } = setup();
  g.setStaffPassword_(PW);
  const session = call({ action: 'staffLogin', password: PW }).session;
  const r = call({ action: 'staffPreviewNew', session, docs: ['기장계약서'], method: '비대면', staff: '박경준',
    values: { 상호: '미리상사', 월보수: '300000', 기장개시월: '2027-04' } });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.docs.map((d) => d.id), ['기장계약서', '개인정보동의']);
  assert.match(r.docs[0].html, /미리상사/);
  assert.match(r.docs[0].html, /300,000/);
  assert.match(r.docs[0].html, /고객 입력/);
  assert.ok(sheet.data.slice(1).every((row) => !row[g.COLS.indexOf('상호')]));
  assert.equal(call({ action: 'staffPreviewNew', session, docs: [], values: {} }).code, 'INVALID');
});
