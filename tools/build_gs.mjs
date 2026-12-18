// backend/*.js + templates/*.html → dist/Code.gs (Apps Script 편집기에 붙여넣을 한 파일)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const TEMPLATES = [
  { id: '기장계약서', name: '세무기장대리계약서', version: 'v1', file: '기장계약서_v1.html',
    staff: '상호, 사업자번호, 대표자, 월보수, 기장개시월, 업무범위', customer: '소재지', consents: 'contract', enabled: '예' },
  { id: 'CMS동의서', name: 'CMS 출금동의서', version: 'v1', file: 'CMS동의서_v1.html',
    staff: '상호, 대표자, 월보수', customer: '예금주, 금융기관, 계좌번호, CMS사업자번호, 수금시작연월', consents: 'cms', enabled: '예' },
  { id: '용역계약서', name: '용역계약서', version: 'v0', file: null, staff: '', customer: '', consents: 'service', enabled: '아니오' },
  { id: '개인정보동의', name: '개인정보 수집·이용 동의', version: 'v1', file: '개인정보동의_v1.html',
    staff: '', customer: '', consents: 'privacy', enabled: '예' },
];

const parts = ['core.js', 'sheet.js', 'api.js', 'finish.js', 'admin.js', 'staff.js', 'self.js', 'install.js'].map((f) => rd('backend/' + f));
const defaults = TEMPLATES.map(({ file, ...t }) => ({ ...t, html: file ? rd('templates/' + file) : '' }));

const out = [
  '// withtax-sign — 빌드 ' + new Date().toISOString() + ' — 직접 고치지 말고 저장소에서 고친 뒤 npm run build',
  ...parts,
  '// ===== 기본 양식 (templates/*.html 에서 생성) =====',
  'var DEFAULT_TEMPLATES = ' + JSON.stringify(defaults, null, 1) + ';',
  '',
].join('\n\n');

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'Code.gs'), out);
fs.copyFileSync(path.join(root, 'backend', 'admin_dialog.html'), path.join(root, 'dist', 'admin_dialog.html'));
console.log('dist/Code.gs ' + out.length + ' chars');
