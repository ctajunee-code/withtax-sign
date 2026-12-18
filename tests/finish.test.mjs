import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet, fakeUtilities, fakeMail, fakeDrive, fakeBlob } from './fakes.mjs';

const NOW = new Date('2026-12-18T01:00:05Z'); // 2026-12-18 10:00:05 KST
const SNAP = {
  values: { 상호: 'A/B상사', 사업자번호: '123-45-67890', 대표자: '홍길동', 월보수: '200000', 기장개시월: '2027-01', 업무범위: '①원천세' },
  templates: {
    기장계약서: { name: '세무기장대리계약서', version: 'v1', html: '<p>{{상호}} {{월보수}} {{소재지}} {{계약일}} {{서명이미지}} {{직인이미지}}</p>', customerFields: ['소재지'], consents: ['contract'] },
    CMS동의서: { name: 'CMS 출금동의서', version: 'v1', html: '<p>{{예금주}} {{계좌번호}} {{계약일}} {{서명이미지}}</p>', customerFields: ['예금주', '계좌번호'], consents: ['cms'] },
    개인정보동의: { name: '개인정보 수집·이용 동의', version: 'v1', html: '<p>개인정보 {{CMS업체}}</p>', customerFields: [], consents: ['privacy'] },
  },
};

function setup({ email = '', method = '비대면' } = {}) {
  const SpreadsheetApp = fakeSpreadsheet({});
  const Mail = fakeMail();
  const DriveApp = fakeDrive();
  DriveApp.files.SEAL = { getBlob: () => fakeBlob(Buffer.from('SEALPNG'), 'image/png', 'seal.png') };
  const g = loadBackend(['core.js', 'sheet.js', 'finish.js'], { SpreadsheetApp, Utilities: fakeUtilities(), MailApp: Mail, DriveApp });
  g.setupSheets();
  const st = SpreadsheetApp.ss.sheets['설정'];
  st.appendRow(['pdfFolderId', 'ROOT']);
  st.appendRow(['sealFileId', 'SEAL']);
  st.appendRow(['notifyEmails', 'office@x.com']);
  st.appendRow(['CMS업체', '효성CMS']);
  const r = { 계약번호: '123456', 기장계약서: true, CMS동의서: true, 상호: 'A/B상사', 대표자: '홍길동', 휴대폰: '010-1111-2222',
    작성방식: method, 담당직원: '김직원', 상태: '열람', 토큰: 'T', 스냅샷: JSON.stringify(SNAP) };
  SpreadsheetApp.ss.sheets['계약목록'].appendRow(g.COLS.map((c) => (c in r ? r[c] : '')));
  const c = g.getContractBy('no', '123456');
  const res = g.finishContract(c, { 소재지: '서울 강남', 예금주: '홍길동', 계좌번호: '110-123-456789' },
    'data:image/png;base64,' + 'Q'.repeat(200), email, 'Mozilla iPhone', NOW);
  return { g, res, mail: Mail.sent, DriveApp, ss: SpreadsheetApp.ss };
}

test('sha256Hex abc', () => {
  const g = loadBackend(['core.js', 'sheet.js', 'finish.js'], { Utilities: fakeUtilities() });
  assert.equal(g.sha256Hex([97, 98, 99]), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('safeFileName', () => {
  const g = loadBackend(['core.js', 'sheet.js', 'finish.js'], {});
  assert.equal(g.safeFileName('A/B상사', '123456', '기장계약서'), 'A_B상사_123456_기장계약서.pdf');
});

test('auditPageHtml content', () => {
  const g = loadBackend(['core.js', 'sheet.js', 'finish.js'], {});
  const h = g.auditPageHtml({ no: '123456', docName: '세무기장대리계약서', version: 'v1', signedAt: '2026-12-18 10:00:05',
    method: '대면', staff: '김직원', device: 'Mozilla', bodyHash: 'abc' });
  for (const w of ['123456', '2026-12-18 10:00:05', '대면 (담당 김직원)', 'Mozilla', 'abc', 'v1']) assert.ok(h.includes(w), w);
});

test('finish makes one PDF per doc in year folder', () => {
  const { res, DriveApp } = setup();
  assert.deepEqual(plain(res.files.map((f) => f.doc)), ['기장계약서', 'CMS동의서']);
  const year = DriveApp.folders.ROOT.children['2026'];
  assert.ok(year);
  assert.deepEqual(year.files.map((f) => f.getName()), ['A_B상사_123456_기장계약서.pdf', 'A_B상사_123456_CMS동의서.pdf']);
  assert.match(res.files[0].hash, /^[0-9a-f]{64}$/);
});

test('PDF html has seal, signature, full account, date, audit and privacy only in first doc', () => {
  const { DriveApp } = setup();
  const [f1, f2] = DriveApp.folders.ROOT.children['2026'].files.map((f) => f.blob.getDataAsString());
  assert.ok(f1.includes('data:image/png;base64,' + Buffer.from('SEALPNG').toString('base64')));
  assert.ok(f1.includes('2026년 12월 18일'));
  assert.ok(f1.includes('서울 강남'));
  assert.ok(f1.includes('200,000'));
  assert.ok(f1.includes('서명 기록'));
  assert.ok(f1.includes('개인정보 효성CMS'));
  assert.ok(!f2.includes('개인정보 효성CMS'));
  assert.ok(f2.includes('110-123-456789'));
  assert.ok(f2.includes('QQQQ'));
});

test('sheet updated with masked account and hashes', () => {
  const { g, res } = setup();
  const sh = g.readContracts()[0];
  assert.equal(sh.status, '서명완료');
  assert.equal(sh.signedAt, '2026-12-18 10:00:05');
  const vals = g.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('계약목록').getDataRange().getValues()[1];
  const col = (n) => vals[g.COLS.indexOf(n)];
  assert.equal(col('계좌'), '***-***-**6789');
  assert.equal(col('소재지'), '서울 강남');
  assert.equal(col('문서해시').split('\n').length, 2);
  assert.ok(col('문서해시').includes(res.files[0].hash));
  assert.equal(col('PDF링크').split('\n').length, 2);
});

test('no email → only staff mail; with email → customer gets all PDFs', () => {
  const a = setup();
  assert.equal(a.mail.length, 1);
  assert.equal(a.mail[0].to, 'office@x.com');
  const b = setup({ email: 'c@x.com' });
  const cust = b.mail.find((m) => m.to === 'c@x.com');
  assert.ok(cust);
  assert.equal(cust.attachments.length, 2);
  assert.equal(cust.name, '세무법인 위드택스');
});

test('mail failure after signing does not throw and is logged', () => {
  const SpreadsheetApp = fakeSpreadsheet({});
  const DriveApp = fakeDrive();
  DriveApp.files.SEAL = { getBlob: () => fakeBlob(Buffer.from('S'), 'image/png', 's.png') };
  const MailApp = { sendEmail: () => { throw new Error('quota'); } };
  const g = loadBackend(['core.js', 'sheet.js', 'finish.js'], { SpreadsheetApp, Utilities: fakeUtilities(), MailApp, DriveApp });
  g.setupSheets();
  const st = SpreadsheetApp.ss.sheets['설정'];
  st.getRange(2, 2).setValue('ROOT'); st.getRange(3, 2).setValue('SEAL'); st.getRange(4, 2).setValue('office@x.com');
  const r = { 계약번호: '123456', 기장계약서: true, 상호: 'A', 대표자: '홍', 휴대폰: '010-1111-2222', 작성방식: '비대면', 상태: '열람', 토큰: 'T', 스냅샷: JSON.stringify(SNAP) };
  SpreadsheetApp.ss.sheets['계약목록'].appendRow(g.COLS.map((c) => (c in r ? r[c] : '')));
  const res = g.finishContract(g.getContractBy('no', '123456'), { 소재지: '서울' }, 'data:image/png;base64,QQ', 'c@x.com', 'ua', NOW);
  assert.equal(res.files.length, 1);
  assert.ok(SpreadsheetApp.ss.sheets['기록'].data.some((row) => row[2] === '메일실패'));
});
