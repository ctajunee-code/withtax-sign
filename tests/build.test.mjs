import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, loadBackend, plain } from './load.mjs';
import { fakeSpreadsheet } from './fakes.mjs';

test('installDefaultTemplates writes 4 rows and is idempotent', () => {
  const SpreadsheetApp = fakeSpreadsheet({});
  const DEFAULT_TEMPLATES = [
    { id: '기장계약서', name: '세무기장대리계약서', version: 'v1', html: '<p>A</p>', staff: '상호', customer: '소재지', consents: 'contract', enabled: '예' },
    { id: '개인정보동의', name: '개인정보', version: 'v1', html: '<p>B</p>', staff: '', customer: '', consents: 'privacy', enabled: '예' },
  ];
  const g = loadBackend(['core.js', 'sheet.js', 'install.js'], { SpreadsheetApp, DEFAULT_TEMPLATES });
  g.setupSheets();
  const t = SpreadsheetApp.ss.sheets['양식'];
  t.appendRow(['기장계약서', 'old', 'v0', 'x', '', '', '', '예']);
  g.installDefaultTemplates();
  g.installDefaultTemplates();
  assert.equal(t.data.length, 3);
  assert.equal(g.readTemplate('기장계약서').version, 'v1');
  assert.deepEqual(plain(g.readTemplate('기장계약서').customerFields), ['소재지']);
});

test('build produces syntactically valid Code.gs with all parts', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build_gs.mjs')], { cwd: ROOT });
  const code = fs.readFileSync(path.join(ROOT, 'dist', 'Code.gs'), 'utf8');
  new vm.Script(code); // 문법 검사
  for (const fn of ['function doPost', 'function finishContract', 'function onOpen', 'function installDefaultTemplates', 'var DEFAULT_TEMPLATES']) {
    assert.ok(code.includes(fn), fn);
  }
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx);
  const ids = vm.runInContext('DEFAULT_TEMPLATES.map(function(t){return t.id})', ctx);
  assert.deepEqual(plain(ids), ['기장계약서', 'CMS동의서', '용역계약서', '개인정보동의']);
  const gj = vm.runInContext('DEFAULT_TEMPLATES[0]', ctx);
  assert.ok(gj.html.includes('제9조【기타】'));
  assert.equal(gj.staff, '상호, 사업자번호, 대표자, 월보수, 기장개시월, 업무범위');
  assert.ok(fs.existsSync(path.join(ROOT, 'dist', 'admin_dialog.html')));
});

test('staff dialog loads QR library with integrity hash', () => {
  const h = fs.readFileSync(path.join(ROOT, 'backend', 'admin_dialog.html'), 'utf8');
  assert.match(h, /qrcode-generator@1\.4\.4\/qrcode\.js" integrity="sha384-8FWZA6BGMXhsfO\+BLtrJK0We6gg5o1JyO8xQm6peWDEUs17ACA5ziE\/NIAkl9z2k" crossorigin="anonymous"/);
});
