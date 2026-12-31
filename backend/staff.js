// ===== staff.js — 직원 화면(sign.withtax.co.kr/staff): 비밀번호 로그인, 계약 작성, 최근 목록 =====

var STAFF_SESSION_MS = 12 * 3600000;   // 로그인 유지 12시간
var STAFF_FAIL_LIMIT = 5;              // 1시간 안 비밀번호 오류 허용 수
var STAFF_HASH_ROUNDS = 2000;
var STAFF_LIST_SIZE = 10;

function staffHash_(salt, pw) {
  var h = salt + ':' + pw;
  for (var i = 0; i < STAFF_HASH_ROUNDS; i++) {
    h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + h, Utilities.Charset.UTF_8)
      .map(function (b) { var x = (b + 256) % 256; return (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }
  return h;
}

// 비밀번호 저장 (원문은 저장하지 않음). 바꾸면 기존 로그인은 모두 끝남.
function setStaffPassword_(pw) {
  pw = String(pw || '');
  if (pw.length < 6) throw new Error('비밀번호는 6자 이상으로 정해 주세요. (숫자 6자리도 됩니다)');
  var p = PropertiesService.getScriptProperties();
  var salt = newToken(gsRandBytes);
  var ver = (Number(JSON.parse(p.getProperty('staffPw') || '{}').ver) || 0) + 1;
  p.setProperty('staffPw', JSON.stringify({ salt: salt, hash: staffHash_(salt, pw), ver: ver }));
  clearStaffSessions_(true);
}

// 시트 메뉴: 직원 비밀번호 정하기
function setStaffPasswordMenu() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('직원 비밀번호 정하기', 'sign.withtax.co.kr/staff 에 들어갈 때 쓸 비밀번호 (6자 이상, 숫자 6자리도 됨)', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  try {
    setStaffPassword_(r.getResponseText());
    ui.alert('비밀번호를 정했습니다. 이전에 로그인한 기기는 모두 로그아웃됩니다.');
  } catch (e) {
    ui.alert(String(e.message || e));
  }
}

function clearStaffSessions_(all) {
  var p = PropertiesService.getScriptProperties();
  var props = p.getProperties();
  var t = now_().getTime();
  Object.keys(props).forEach(function (k) {
    if (k.indexOf('ss:') !== 0) return;
    var exp = 0;
    try { exp = JSON.parse(props[k]).exp; } catch (e) {}
    if (all || exp < t) p.deleteProperty(k);
  });
}

function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function apiStaffLogin_(req) {
  var p = PropertiesService.getScriptProperties();
  var raw = p.getProperty('staffPw');
  if (!raw) return fail_('NO_PASSWORD', '아직 비밀번호가 없습니다. 시트 메뉴 「전자계약 → 직원 비밀번호 정하기」에서 먼저 정해 주세요.');
  var cache = CacheService.getScriptCache();
  var key = 'staffFail:' + Math.floor(now_().getTime() / 3600000);
  var fails = Number(cache.get(key)) || 0;
  if (fails >= STAFF_FAIL_LIMIT) return fail_('LOCKED', '비밀번호를 여러 번 틀려 1시간 동안 로그인이 막혔습니다.');
  var pw = JSON.parse(raw);
  if (!sameText_(staffHash_(pw.salt, String(req.password || '')), pw.hash)) {
    cache.put(key, String(fails + 1), 3600);
    logEvent('직원로그인실패', '', { device: req.device }, now_());
    if (fails + 1 >= STAFF_FAIL_LIMIT) return fail_('LOCKED', '비밀번호를 여러 번 틀려 1시간 동안 로그인이 막혔습니다.');
    return fail_('WRONG_PASSWORD', '비밀번호가 맞지 않습니다. (' + (STAFF_FAIL_LIMIT - fails - 1) + '번 더 틀리면 1시간 동안 막힙니다)');
  }
  clearStaffSessions_(false);
  var s = newToken(gsRandBytes);
  p.setProperty('ss:' + s, JSON.stringify({ exp: now_().getTime() + STAFF_SESSION_MS, ver: pw.ver }));
  logEvent('직원로그인', '', { device: req.device }, now_());
  return { ok: true, session: s };
}

// 로그인 확인. 맞으면 null
function staffAuth_(req) {
  var no = fail_('STAFF_AUTH', '로그인이 필요합니다.');
  if (!req.session) return no;
  var p = PropertiesService.getScriptProperties();
  var raw = p.getProperty('ss:' + req.session);
  if (!raw) return no;
  var s = JSON.parse(raw);
  var pw = JSON.parse(p.getProperty('staffPw') || '{}');
  if (s.exp < now_().getTime() || s.ver !== pw.ver) { p.deleteProperty('ss:' + req.session); return no; }
  return null;
}

function apiStaffLogout_(req) {
  if (req.session) PropertiesService.getScriptProperties().deleteProperty('ss:' + req.session);
  return { ok: true };
}

function apiStaffForm_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var docs = DOC_ORDER.map(function (d) {
    var t = readTemplate(d);
    return { id: d, name: (t && t.name) || DOC_NAMES_FALLBACK[d] || d, enabled: !!(t && t.enabled && t.html), staffFields: t ? t.staffFields : [] };
  });
  return { ok: true, docs: docs };
}

function dashed_(v, kind) {
  var s = String(v == null ? '' : v).trim();
  var d = s.replace(/\D/g, '');
  if (kind === 'phone' && d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  if (kind === 'phone' && d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
  if (kind === 'biz' && d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5);
  return s;
}

function firstEmptyRow_() {
  var vals = tab_(TAB_CONTRACTS).getDataRange().getValues();
  var iNo = COLS.indexOf('계약번호'), iCo = COLS.indexOf('상호');
  for (var i = 1; i < vals.length; i++) {
    if (!str_(vals[i][iNo]).trim() && !str_(vals[i][iCo]).trim()) return i + 1;
  }
  return Math.max(vals.length, 1) + 1;
}

// 화면에서 받은 값 → 계약목록 한 줄(열 이름 → 값). 직원 화면과 고객 직접 작성이 같이 씀
function rowFromInput_(req, method, staff) {
  var docs = Array.isArray(req.docs) ? req.docs : [];
  var v = req.values || {};
  var o = {};
  COLS.forEach(function (c) { o[c] = ''; });
  DOC_ORDER.forEach(function (d) { o[d] = docs.indexOf(d) >= 0; });
  Object.keys(v).forEach(function (k) {
    if (COLS.indexOf(k) >= 0 && DOC_ORDER.indexOf(k) < 0 && BASE_STAFF_FIELDS.indexOf(k) < 0) o[k] = String(v[k] == null ? '' : v[k]).trim();
  });
  o['휴대폰'] = dashed_(v['휴대폰'], 'phone');
  if (o['사업자번호']) o['사업자번호'] = dashed_(o['사업자번호'], 'biz');
  o['작성방식'] = method;
  o['담당직원'] = staff;
  return o;
}

function writeRow_(o) {
  var row = firstEmptyRow_();
  keepNoText_(row);
  tab_(TAB_CONTRACTS).getRange(row, 1, 1, COLS.length).setValues([COLS.map(function (c) { return o[c] === undefined ? '' : o[c]; })]);
  SpreadsheetApp.flush();
  return row;
}

function apiStaffCreate_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var o = rowFromInput_(req, String(req.method || '').trim(), String(req.staff || '').trim());
  try {
    buildSnapshot_(o); // 쓰기 전에 검사 (빈 칸, 문서, 방식, 휴대폰)
  } catch (e) {
    return fail_('INVALID', String(e.message || e));
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var r = createLinkForRow(writeRow_(o), now_());
    logEvent('직원화면작성', r.no, { method: r.method }, now_());
    return { ok: true, no: r.no, url: r.url, method: r.method, company: r.company, message: r.message };
  } finally {
    lock.releaseLock();
  }
}

function apiStaffList_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var list = readContracts().slice().sort(function (a, b) { return a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : 0; });
  return {
    ok: true,
    items: list.slice(0, STAFF_LIST_SIZE).map(function (c) {
      var before = ((c.snapshot || {}).values || {})['월보수'];
      return {
        no: c.no, company: c.company, name: c.name, status: c.status, method: c.method, sentAt: c.sentAt, signedAt: c.signedAt,
        link: c.link, fee: fmtMoney(c.fee), feeBefore: fmtMoney(before), scope: c.scope, bizNo: c.bizNo, phone: c.phone, staff: c.staff,
      };
    }),
  };
}

// ---------- 확인대기 계약: 확정 / 반려 ----------

function pendingOf_(req) {
  var c = getContractBy('no', String(req.no || ''));
  if (!c || c.status !== '확인대기' || !c.pendingFile) return { bad: fail_('INVALID', '확인대기 중인 계약이 아닙니다. 목록을 새로 고쳐 주세요.') };
  var file = DriveApp.getFileById(c.pendingFile);
  return { c: c, file: file, data: JSON.parse(file.getBlob().getDataAsString()) };
}

function apiStaffConfirm_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var p = pendingOf_(req);
    if (p.bad) return p.bad;
    var d = p.data;
    p.c.snapshot = p.c.snapshot || {};
    p.c.snapshot.values = p.c.snapshot.values || {};
    if (d.inputs['월보수']) p.c.snapshot.values['월보수'] = d.inputs['월보수'];
    finishContract(p.c, d.inputs, d.png, d.email, d.device, new Date(d.signedAt));
    p.file.setTrashed(true);
    updateContract(p.c.no, { 대기파일: '' });
    logEvent('확정', p.c.no, {}, now_());
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function apiStaffReject_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var p = pendingOf_(req);
  if (p.bad) return p.bad;
  var reason = String(req.reason || '').trim().slice(0, 500);
  updateContract(p.c.no, { 상태: '반려', 대기파일: '' });
  p.file.setTrashed(true);
  logEvent('반려', p.c.no, { reason: reason }, now_());
  if (p.data.email) sendMailSafe_(p.c.no, {
    to: p.data.email, name: '세무법인 위드택스',
    subject: '[세무법인 위드택스] 전자계약 확인 결과 (' + p.c.company + ')',
    body: p.c.company + ' 대표님, 작성해 주신 계약서를 확인했습니다.\n아래 사유로 이번 계약은 확정하지 못했습니다.\n\n' +
      (reason || '(사유 없음)') + '\n\n담당자가 다시 연락드리겠습니다.\n\n세무법인 위드택스',
  }, now_());
  return { ok: true };
}

// ---------- 미리보기 (확인대기 계약 / 보내기 전 새 계약) ----------

function previewDocs_(c, inputs, png, when) {
  var snap = c.snapshot || {};
  var tpls = snap.templates || {};
  var vals = {};
  Object.keys(snap.values || {}).forEach(function (k) { vals[k] = snap.values[k]; });
  c.docs.forEach(function (d) {
    ((tpls[d] && tpls[d].customerFields) || []).forEach(function (k) { vals[k] = '(고객 입력)'; });
  });
  Object.keys(inputs || {}).forEach(function (k) { if (inputs[k] != null) vals[k] = inputs[k]; });
  vals['월보수'] = fmtMoney(vals['월보수']);
  vals['계약일'] = when ? koreanDate_(when) : '(서명하는 날짜)';
  vals['CMS업체'] = readSettings().cmsCompany || 'CMS 업체';
  vals['서명이미지'] = png ? '<img src="' + escapeHtml(png) + '" alt="서명">' : '<span class="sig-placeholder">(서명)</span>';
  vals['직인이미지'] = '<span class="sig-placeholder">(인)</span>';
  var opts = { raw: ['서명이미지', '직인이미지'] };
  var docs = c.docs.filter(function (d) { return tpls[d]; }).map(function (d) {
    return { id: d, name: tpls[d].name, html: fillTemplate(tpls[d].html, vals, opts) };
  });
  if (tpls[PRIVACY_DOC]) docs.push({ id: PRIVACY_DOC, name: tpls[PRIVACY_DOC].name, html: fillTemplate(tpls[PRIVACY_DOC].html, vals, opts) });
  return docs;
}

function apiStaffPreview_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var c = getContractBy('no', String(req.no || ''));
  if (!c || !c.snapshot) return fail_('INVALID', '계약을 찾을 수 없습니다. 목록을 새로 고쳐 주세요.');
  var inputs = null, png = '', when = null;
  if (c.status === '확인대기' && c.pendingFile) {
    var d = pendingOf_(req).data;
    inputs = d.inputs; png = d.png; when = new Date(d.signedAt);
  }
  return { ok: true, no: c.no, company: c.company, status: c.status, docs: previewDocs_(c, inputs, png, when) };
}

function apiStaffPreviewNew_(req) {
  var bad = staffAuth_(req);
  if (bad) return bad;
  var o = rowFromInput_(req, String(req.method || '').trim(), String(req.staff || '').trim());
  var built;
  try {
    built = buildSnapshot_(o, { preview: true });
    return { ok: true, docs: previewDocs_({ docs: built.docs, snapshot: built.snapshot }, null, '', null) };
  } catch (e) {
    return fail_('INVALID', String(e.message || e));
  }
}
