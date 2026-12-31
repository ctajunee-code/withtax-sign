import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet, fakeUtilities, fakeCache, fakeMail, fakeLock, fakeProps, fakeContent, fakeDrive } from './fakes.mjs';

const NOW = new Date('2026-12-18T01:00:00Z'); // 10:00 KST
const PW = 'correct-horse-9';

function setup() {
  const SpreadsheetApp = fakeSpreadsheet({});
  const Props = fakeProps();
  const Cache = fakeCache();
  const g = loadBackend(['core.js', 'sheet.js', 'api.js', 'admin.js', 'staff.js'], {
    SpreadsheetApp, Utilities: fakeUtilities(), CacheService: Cache, PropertiesService: Props,
    LockService: fakeLock(), MailApp: fakeMail(), ContentService: fakeContent(), DriveApp: fakeDrive(),
  });
  g.now_ = () => NOW;
  g.setupSheets();
  const ss = SpreadsheetApp.ss;
  // 실제 시트처럼 체크박스 칸(2~)에 FALSE 가 미리 들어 있음
  for (let i = 0; i < 5; i++) ss.sheets['계약목록'].appendRow(g.COLS.map((c, j) => (j >= 1 && j <= 3 ? false : '')));
  const t = ss.sheets['양식'];
  t.appendRow(['기장계약서', '세무기장대리계약서', 'v1', '<p>{{상호}}</p>', '상호, 사업자번호, 대표자, 월보수, 기장개시월, 업무범위', '소재지', 'contract', '예']);
  t.appendRow(['CMS동의서', 'CMS 출금동의서', 'v1', '<p>{{예금주}}</p>', '상호, 대표자, 월보수', '예금주', 'cms', '예']);
  t.appendRow(['용역계약서', '용역계약서', 'v0', '', '', '', 'service', '아니오']);
  t.appendRow(['개인정보동의', '개인정보 수집·이용 동의', 'v1', '<p>x</p>', '', '', 'privacy', '예']);
  return { g, ss, props: Props.props, cache: Cache.cache };
}

const call = (g, body) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());

function login(g) {
  g.setStaffPassword_(PW);
  const r = call(g, { action: 'staffLogin', password: PW });
  assert.equal(r.ok, true);
  return r.session;
}

const FORM = {
  docs: ['기장계약서', 'CMS동의서'], method: '대면', staff: '박경준',
  values: { 상호: '한빛상사', 사업자번호: '1234567890', 대표자: '홍길동', 휴대폰: '01011112222',
    월보수: '200000', 기장개시월: '2027-01', 업무범위: '①원천세' },
};

test('password is stored hashed, never in plain text', () => {
  const { g, props } = setup();
  g.setStaffPassword_(PW);
  const all = JSON.stringify(props.getProperties());
  assert.ok(!all.includes(PW));
  assert.ok(props.getProperty('staffPw'));
});

test('short password is refused', () => {
  const { g } = setup();
  assert.throws(() => g.setStaffPassword_('12345'), /6자/);
  g.setStaffPassword_('123456');
  assert.equal(call(g, { action: 'staffLogin', password: '123456' }).ok, true);
});

test('login fails before a password is set', () => {
  const { g } = setup();
  assert.equal(call(g, { action: 'staffLogin', password: 'anything1' }).code, 'NO_PASSWORD');
});

test('wrong password fails; 5 wrong tries lock login for the hour', () => {
  const { g } = setup();
  g.setStaffPassword_(PW);
  for (let i = 0; i < 4; i++) assert.equal(call(g, { action: 'staffLogin', password: 'wrong-pass' }).code, 'WRONG_PASSWORD');
  assert.equal(call(g, { action: 'staffLogin', password: 'wrong-pass' }).code, 'LOCKED');
  assert.equal(call(g, { action: 'staffLogin', password: PW }).code, 'LOCKED');
});

test('staff actions need a valid session', () => {
  const { g } = setup();
  assert.equal(call(g, { action: 'staffForm' }).code, 'STAFF_AUTH');
  assert.equal(call(g, { action: 'staffCreate', session: 'nope', ...FORM }).code, 'STAFF_AUTH');
  assert.equal(call(g, { action: 'staffList', session: 'nope' }).code, 'STAFF_AUTH');
});

test('session expires after 12 hours', () => {
  const { g } = setup();
  const s = login(g);
  assert.equal(call(g, { action: 'staffForm', session: s }).ok, true);
  g.now_ = () => new Date(NOW.getTime() + 12 * 3600000 + 1000);
  assert.equal(call(g, { action: 'staffForm', session: s }).code, 'STAFF_AUTH');
});

test('changing the password ends old sessions', () => {
  const { g } = setup();
  const s = login(g);
  g.setStaffPassword_('another-pass-2');
  assert.equal(call(g, { action: 'staffForm', session: s }).code, 'STAFF_AUTH');
});

test('logout ends the session', () => {
  const { g } = setup();
  const s = login(g);
  assert.equal(call(g, { action: 'staffLogout', session: s }).ok, true);
  assert.equal(call(g, { action: 'staffForm', session: s }).code, 'STAFF_AUTH');
});

test('staffForm lists documents with the fields staff must fill', () => {
  const { g } = setup();
  const r = call(g, { action: 'staffForm', session: login(g) });
  const byId = Object.fromEntries(r.docs.map((d) => [d.id, d]));
  assert.deepEqual(byId['기장계약서'].staffFields, ['상호', '사업자번호', '대표자', '월보수', '기장개시월', '업무범위']);
  assert.equal(byId['기장계약서'].enabled, true);
  assert.equal(byId['용역계약서'].enabled, false);
  assert.ok(!byId['개인정보동의']);
});

test('staffCreate fills the first empty row and returns the link', () => {
  const { g, ss } = setup();
  const r = call(g, { action: 'staffCreate', session: login(g), ...FORM });
  assert.equal(r.ok, true, r.message);
  assert.match(r.url, /&f=1$/);
  assert.match(r.message, /한빛상사/);
  const rows = ss.sheets['계약목록'].data;
  const row = rows[1];
  const col = (k) => row[g.COLS.indexOf(k)];
  assert.equal(col('계약번호'), r.no);
  assert.equal(col('기장계약서'), true);
  assert.equal(col('용역계약서'), false);
  assert.equal(col('휴대폰'), '010-1111-2222');
  assert.equal(col('사업자번호'), '123-45-67890');
  assert.equal(col('담당직원'), '박경준');
  assert.equal(col('작성방식'), '대면');
  assert.equal(col('상태'), '발송대기');
  assert.equal(rows.length, 6); // 새 줄을 끝에 붙이지 않음
});

test('second create goes to the next empty row', () => {
  const { g, ss } = setup();
  const s = login(g);
  const a = call(g, { action: 'staffCreate', session: s, ...FORM });
  const b = call(g, { action: 'staffCreate', session: s, ...FORM, method: '비대면' });
  assert.notEqual(a.no, b.no);
  assert.equal(ss.sheets['계약목록'].data[2][g.COLS.indexOf('계약번호')], b.no);
  assert.doesNotMatch(b.url, /f=1/);
});

test('staffCreate accepts all-blank info (no business number)', () => {
  const { g } = setup();
  const r = call(g, { action: 'staffCreate', session: login(g), ...FORM, staff: '', values: { 상호: '', 사업자번호: '', 대표자: '', 휴대폰: '', 월보수: '', 기장개시월: '', 업무범위: '' } });
  assert.equal(r.ok, true, r.message);
});

test('staffCreate still checks a phone number that was typed', () => {
  const { g, ss } = setup();
  const r = call(g, { action: 'staffCreate', session: login(g), ...FORM, values: { ...FORM.values, 휴대폰: '1234' } });
  assert.equal(r.code, 'INVALID');
  assert.match(r.message, /휴대폰/);
  assert.equal(ss.sheets['계약목록'].data[1][g.COLS.indexOf('상호')], '');
});

test('staffCreate refuses unknown documents and bad method', () => {
  const { g } = setup();
  const s = login(g);
  assert.equal(call(g, { action: 'staffCreate', session: s, ...FORM, docs: [] }).code, 'INVALID');
  assert.equal(call(g, { action: 'staffCreate', session: s, ...FORM, method: '우편' }).code, 'INVALID');
});

test('staffList shows newest contracts first', () => {
  const { g } = setup();
  const s = login(g);
  const a = call(g, { action: 'staffCreate', session: s, ...FORM });
  g.now_ = () => new Date(NOW.getTime() + 60000);
  const b = call(g, { action: 'staffCreate', session: s, ...FORM, values: { ...FORM.values, 상호: '두번째상사' } });
  const r = call(g, { action: 'staffList', session: s });
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.items.map((x) => x.no)), [b.no, a.no]);
  assert.equal(r.items[0].company, '두번째상사');
  assert.equal(r.items[0].status, '발송대기');
  assert.ok(!('token' in r.items[0]));
});

test('staffCreate for 카카오톡 without a phone is refused and writes nothing', () => {
  const { g, ss } = setup();
  const r = call(g, { action: 'staffCreate', session: login(g), ...FORM, method: '비대면', values: { ...FORM.values, 휴대폰: '' } });
  assert.equal(r.code, 'INVALID');
  assert.match(r.message, /휴대폰/);
  assert.equal(ss.sheets['계약목록'].data[1][g.COLS.indexOf('상호')], '');
});

test('writeRow_ keeps a contract number starting with 0', () => {
  const { g, ss } = setup();
  const row = g.writeRow_({ 계약번호: '040274', 상호: '한빛상사' });
  assert.equal(ss.sheets['계약목록'].data[row - 1][0], '040274');
});
