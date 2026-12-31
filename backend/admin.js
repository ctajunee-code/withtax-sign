// ===== admin.js — 시트 메뉴: 계약 링크 만들기, 다시 보내기 =====

var METHODS = ['비대면', '대면'];
var BASE_STAFF_FIELDS = ['작성방식', '담당직원', '휴대폰'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('전자계약')
    .addItem('계약 링크 만들기', 'createLinkForActiveRow')
    .addItem('다시 보내기 (새 링크)', 'resendActiveRow')
    .addSeparator()
    .addItem('직원 비밀번호 정하기', 'setStaffPasswordMenu')
    .addItem('시트 준비 (처음 1회)', 'setupSheets')
    .addItem('기본 양식 넣기 / 업데이트', 'installDefaultTemplates')
    .addToUi();
}

function linkFor(token, method) {
  return SITE_URL + '?t=' + token + (method === '대면' ? '&f=1' : '');
}

function rowObject_(rowNo) {
  var s = tab_(TAB_CONTRACTS);
  if (rowNo < 2) throw new Error('계약목록의 고객 행(2행부터)을 선택해 주세요.');
  var vals = s.getRange(rowNo, 1, 1, COLS.length).getValues()[0];
  var o = {};
  COLS.forEach(function (c, i) { o[c] = vals[i]; });
  return o;
}

function setRow_(rowNo, patch) {
  var s = tab_(TAB_CONTRACTS);
  if ('계약번호' in patch) keepNoText_(rowNo);
  Object.keys(patch).forEach(function (k) { s.getRange(rowNo, COLS.indexOf(k) + 1).setValue(patch[k]); });
}

// 행 검증 + 스냅샷 만들기. 문제가 있으면 직원이 고칠 수 있는 문장으로 예외.
function buildSnapshot_(o, opts) {
  var docs = DOC_ORDER.filter(function (d) { return bool_(o[d]); });
  if (!docs.length) throw new Error('작성할 문서를 1개 이상 체크해 주세요.');
  var templates = {};
  var staffFields = BASE_STAFF_FIELDS.slice();
  docs.concat([PRIVACY_DOC]).forEach(function (d) {
    var t = readTemplate(d);
    if (!t || !t.enabled || !t.html) throw new Error((DOC_NAMES_FALLBACK[d] || d) + ' 양식이 아직 등록되지 않았습니다. 「양식」 탭을 확인해 주세요.');
    templates[d] = { name: t.name, version: t.version, html: t.html, customerFields: t.customerFields, consents: t.consents };
    t.staffFields.forEach(function (f) { if (staffFields.indexOf(f) < 0) staffFields.push(f); });
  });
  // 정보 칸은 빈칸 허용 (사업자등록이 없는 고객도 있음). 단, 비대면은 휴대폰 뒷자리로 열기 때문에 휴대폰 필수
  if (((opts && opts.methods) || METHODS).indexOf(str_(o['작성방식']).trim()) < 0) throw new Error('작성방식은 「비대면」 또는 「대면」으로 적어 주세요.');
  var digits = str_(o['휴대폰']).replace(/\D/g, '');
  if (!digits && str_(o['작성방식']).trim() === '비대면' && !(opts && opts.preview)) {
    throw new Error('카카오톡으로 보내는(비대면) 계약은 고객 휴대폰 번호가 꼭 필요합니다. 고객이 번호 뒷자리로 계약서를 엽니다.');
  }
  if (digits && (digits.length < 10 || digits.length > 11)) throw new Error('휴대폰 번호를 확인해 주세요: ' + o['휴대폰']);
  var values = {};
  staffFields.forEach(function (f) { if (BASE_STAFF_FIELDS.indexOf(f) < 0) values[f] = cellText(o[f], f); });
  return { docs: docs, snapshot: { values: values, templates: templates } };
}

function issue_(rowNo, o, no, now) {
  var built = buildSnapshot_(o);
  var method = str_(o['작성방식']).trim();
  var token = newToken(gsRandBytes);
  var url = linkFor(token, method);
  setRow_(rowNo, {
    계약번호: no, 상태: '발송대기', 링크: url, 발송일: fmtKst(now), 만료일: expiryFor(method, now).toISOString(),
    토큰: token, 스냅샷: JSON.stringify(built.snapshot), 실패횟수: 0, 잠금: false,
  });
  logEvent('링크생성', no, { method: method, docs: built.docs }, now);
  return { no: no, url: url, method: method, company: str_(o['상호']), message: kakaoMessage({ company: str_(o['상호']) }, url) };
}

function createLinkForRow(rowNo, now) {
  var o = rowObject_(rowNo);
  if (str_(o['상태']) === '서명완료') throw new Error('이미 서명이 끝난 계약입니다.');
  if (str_(o['계약번호']).trim()) throw new Error('이미 링크가 있는 행입니다. 새 링크가 필요하면 「다시 보내기」를 눌러 주세요.');
  var existing = new Set(readContracts().map(function (c) { return c.no; }));
  return issue_(rowNo, o, newContractNo(existing, Math.random), now);
}

function resendRow(rowNo, now) {
  var o = rowObject_(rowNo);
  if (str_(o['상태']) === '서명완료') throw new Error('이미 서명이 끝난 계약은 다시 보낼 수 없습니다.');
  var no = str_(o['계약번호']).trim();
  if (!no) throw new Error('아직 링크를 만들지 않은 행입니다. 「계약 링크 만들기」를 눌러 주세요.');
  if (/^\d+$/.test(no)) while (no.length < 6) no = '0' + no;
  return issue_(rowNo, o, no, now);
}

function runOnActiveRow_(fn) {
  var ui = SpreadsheetApp.getUi();
  var sheet = SpreadsheetApp.getActiveSheet();
  if (sheet.getName() !== TAB_CONTRACTS) { ui.alert('「계약목록」 탭에서 고객 행을 선택한 뒤 실행해 주세요.'); return; }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var r;
  try {
    r = fn(sheet.getActiveRange().getRow(), new Date());
  } catch (e) {
    ui.alert(String(e.message || e));
    return;
  } finally {
    lock.releaseLock();
  }
  var t = HtmlService.createTemplateFromFile('admin_dialog');
  t.data = JSON.stringify(r);
  ui.showModalDialog(t.evaluate().setWidth(460).setHeight(620), r.company + ' 계약 링크');
}

function createLinkForActiveRow() { runOnActiveRow_(createLinkForRow); }
function resendActiveRow() { runOnActiveRow_(resendRow); }
