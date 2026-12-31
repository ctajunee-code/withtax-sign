// ===== sheet.js — 구글시트「전자계약 관리」읽기/쓰기 =====

var TAB_CONTRACTS = '계약목록';
var TAB_TEMPLATES = '양식';
var TAB_SETTINGS = '설정';
var TAB_LOG = '기록';

var COLS = ['계약번호', '기장계약서', 'CMS동의서', '용역계약서', '상호', '사업자번호', '대표자', '휴대폰',
  '월보수', '기장개시월', '업무범위', '작성방식', '담당직원', '상태', '링크', '발송일', '만료일', '서명일시',
  'PDF링크', '문서해시', '계좌', '소재지', '토큰', '스냅샷', '실패횟수', '잠금', '대기파일'];
var HIDDEN_FROM = '토큰'; // 이 열부터 끝까지 숨김 (내부용)
var TEMPLATE_COLS = ['양식ID', '이름', '버전', '본문HTML', '직원입력칸', '고객입력칸', '동의', '사용여부'];
var SETTING_COLS = ['키', '값'];
var LOG_COLS = ['시각', '계약번호', '종류', '내용'];

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function tab_(name) {
  var s = ss_().getSheetByName(name);
  if (!s) throw new Error('시트 탭이 없습니다: ' + name + ' (메뉴 「시트 준비」를 먼저 실행하세요)');
  return s;
}

function setupSheets() {
  var defs = [[TAB_CONTRACTS, COLS], [TAB_TEMPLATES, TEMPLATE_COLS], [TAB_SETTINGS, SETTING_COLS], [TAB_LOG, LOG_COLS]];
  defs.forEach(function (d) {
    var s = ss_().getSheetByName(d[0]) || ss_().insertSheet(d[0]);
    if (s.getLastRow() === 0) {
      s.getRange(1, 1, 1, d[1].length).setValues([d[1]]);
      s.setFrozenRows(1);
    } else if (s.getLastColumn() < d[1].length) {
      // 열이 새로 생긴 경우 머리줄만 채움 (기존 내용은 그대로)
      s.getRange(1, 1, 1, d[1].length).setValues([d[1]]);
    }
    if (d[0] === TAB_SETTINGS && s.getLastRow() === 1) {
      [['pdfFolderId', ''], ['sealFileId', ''], ['notifyEmails', ''], ['validDays', 7], ['CMS업체', '']]
        .forEach(function (r) { s.appendRow(r); });
    }
    if (d[0] === TAB_CONTRACTS) {
      // 문서 체크박스 3열 (2~1000행)
      s.getRange(2, 2, 999, 3).insertCheckboxes();
      var hid = COLS.indexOf(HIDDEN_FROM) + 1;
      s.hideColumns(hid, COLS.length - hid + 1);
    }
  });
}

function str_(v) { return v == null ? '' : String(v); }
function bool_(v) { return v === true || v === 'TRUE' || v === 'true'; }

function rowToContract_(r, rowNo) {
  var o = {};
  COLS.forEach(function (c, i) { o[c] = r[i]; });
  var no = str_(o['계약번호']).trim();
  if (/^\d+$/.test(no)) while (no.length < 6) no = '0' + no;
  var snap = {};
  try { snap = o['스냅샷'] ? JSON.parse(o['스냅샷']) : {}; } catch (e) { snap = {}; }
  return {
    row: rowNo,
    no: no,
    docs: DOC_ORDER.filter(function (d) { return bool_(o[d]); }),
    company: str_(o['상호']),
    bizNo: str_(o['사업자번호']),
    name: str_(o['대표자']),
    phone: str_(o['휴대폰']),
    fee: str_(o['월보수']),
    startMonth: str_(o['기장개시월']),
    scope: str_(o['업무범위']),
    method: str_(o['작성방식']),
    staff: str_(o['담당직원']),
    status: str_(o['상태']),
    link: str_(o['링크']),
    sentAt: str_(o['발송일']),
    expiresAt: o['만료일'] instanceof Date ? o['만료일'].toISOString() : str_(o['만료일']),
    signedAt: str_(o['서명일시']),
    token: str_(o['토큰']),
    snapshot: snap,
    failCount: Number(o['실패횟수']) || 0,
    locked: bool_(o['잠금']),
    pendingFile: str_(o['대기파일']),
  };
}

function readContracts() {
  var vals = tab_(TAB_CONTRACTS).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var c = rowToContract_(vals[i], i + 1);
    if (c.no) out.push(c);
  }
  return out;
}

function getContractBy(field, value) {
  if (!value) return null;
  var list = readContracts();
  for (var i = 0; i < list.length; i++) if (list[i][field] === String(value)) return list[i];
  return null;
}

function updateContract(no, patch) {
  var c = getContractBy('no', no);
  if (!c) throw new Error('계약번호를 찾을 수 없습니다: ' + no);
  var s = tab_(TAB_CONTRACTS);
  Object.keys(patch).forEach(function (k) {
    var col = COLS.indexOf(k);
    if (col < 0) throw new Error('없는 열: ' + k);
    s.getRange(c.row, col + 1).setValue(patch[k]);
  });
  // Apps Script는 쓰기를 모아 두므로, 잠금을 풀기 전에 다른 요청이 새 값을 읽도록 바로 반영
  SpreadsheetApp.flush();
}

function splitList_(v) {
  return str_(v).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}

function readTemplate(id) {
  var vals = tab_(TAB_TEMPLATES).getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i];
    if (str_(r[0]).trim() !== id) continue;
    return {
      id: id, name: str_(r[1]), version: str_(r[2]), html: str_(r[3]),
      staffFields: splitList_(r[4]), customerFields: splitList_(r[5]), consents: splitList_(r[6]),
      enabled: ['예', 'Y', 'TRUE', 'true', true].indexOf(r[7]) >= 0,
    };
  }
  return null;
}

function readSettings() {
  var vals = tab_(TAB_SETTINGS).getDataRange().getValues();
  var m = {};
  for (var i = 1; i < vals.length; i++) m[str_(vals[i][0]).trim()] = str_(vals[i][1]).trim();
  return {
    pdfFolderId: m.pdfFolderId || '',
    sealFileId: m.sealFileId || '',
    notifyEmails: splitList_(m.notifyEmails),
    validDays: Number(m.validDays) || 7,
    cmsCompany: m['CMS업체'] || '',
  };
}

// 계약번호 칸을 텍스트로: 「040274」의 앞 0이 빠지지 않게
function keepNoText_(rowNo) {
  tab_(TAB_CONTRACTS).getRange(rowNo, COLS.indexOf('계약번호') + 1).setNumberFormat('@');
}

function logEvent(kind, no, detail, now) {
  tab_(TAB_LOG).appendRow([fmtKst(now || new Date()), no ? "'" + no : '', kind, JSON.stringify(detail || {})]);
}
