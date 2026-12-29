// ===== api.js — 공개 웹앱 API (doPost) =====

var MSG_NOT_FOUND = '진행 중인 계약을 찾지 못했습니다. 이름과 번호를 확인하시거나 담당자에게 문의해 주세요.';
var MAX_TOKEN_FAILS = 5;
var GLOBAL_FAIL_LIMIT = 50;      // 1시간 안 직접 입력 조회 실패 허용 수
var TICKET_SECONDS = 3600;       // 직접 입력 조회 후 제출 허용 시간 (60분)
var DOWNLOAD_DAYS = 30;
var PRIVACY_DOC = '개인정보동의';
var SITE_URL = 'https://sign.withtax.co.kr/';
var SIG_PREFIX = 'data:image/png;base64,';
var SIG_MAX_CHARS = 500000;
var EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

// 서명 이미지: 순수 base64 PNG만 허용 (따옴표·HTML 삽입 차단)
function validSignature_(png) {
  if (typeof png !== 'string' || png.indexOf(SIG_PREFIX) !== 0 || png.length > SIG_MAX_CHARS) return false;
  var b64 = png.slice(SIG_PREFIX.length);
  if (b64.length < 100 || !/^[A-Za-z0-9+\/]+=*$/.test(b64)) return false;
  var head = Utilities.base64Decode(b64.slice(0, 12));
  var sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (var i = 0; i < sig.length; i++) if (((head[i] + 256) % 256) !== sig[i]) return false;
  return true;
}

function cleanDownloads_() {
  var p = PropertiesService.getScriptProperties();
  var all = p.getProperties();
  var t = now_().getTime();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('dl:') !== 0) return;
    try { if (JSON.parse(all[k]).exp < t) p.deleteProperty(k); } catch (e) { p.deleteProperty(k); }
  });
}

function now_() { return new Date(); }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function fail_(code, message, extra) {
  var o = { ok: false, code: code, message: message || '' };
  if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
  return o;
}

function gsRandBytes(n) {
  var hex = '';
  while (hex.length < n * 2) hex += Utilities.getUuid().replace(/-/g, '');
  var out = [];
  for (var i = 0; i < n; i++) out.push(parseInt(hex.substr(i * 2, 2), 16));
  return out;
}

function doGet() { return json_({ ok: true, service: 'withtax-sign' }); }

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_(fail_('BAD_REQUEST', '잘못된 요청입니다.')); }
  try {
    var h = {
      open: apiOpen_, lookup: apiLookup_, submit: apiSubmit_, download: apiDownload_,
      // 직원 기능은 staff.js 에 있음 (부를 때 찾음)
      staffLogin: function (r) { return apiStaffLogin_(r); }, staffLogout: function (r) { return apiStaffLogout_(r); },
      staffForm: function (r) { return apiStaffForm_(r); }, staffCreate: function (r) { return apiStaffCreate_(r); },
      staffList: function (r) { return apiStaffList_(r); },
      staffConfirm: function (r) { return apiStaffConfirm_(r); }, staffReject: function (r) { return apiStaffReject_(r); },
      staffPreview: function (r) { return apiStaffPreview_(r); }, staffPreviewNew: function (r) { return apiStaffPreviewNew_(r); },
      selfStart: function (r) { return apiSelfStart_(r); },
    }[req && req.action];
    if (!h) return json_(fail_('BAD_REQUEST', '잘못된 요청입니다.'));
    return json_(h(req));
  } catch (err) {
    try { logEvent('오류', '', { action: req.action, error: String(err && err.message || err) }, now_()); } catch (e2) {}
    return json_(fail_('ERROR', '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'));
  }
}

// 계약 상태 확인 (서명 가능 여부)
function checkOpen_(c) {
  if (!c) return fail_('NOT_FOUND', '계약을 찾을 수 없습니다. 담당자에게 문의해 주세요.');
  if (c.status === '서명완료') return fail_('ALREADY_SIGNED', '이미 서명된 계약입니다.');
  if (c.locked) return fail_('LOCKED', '보안을 위해 잠긴 링크입니다. 담당자에게 다시 보내 달라고 요청해 주세요.');
  if (!isOpen(c, now_())) return fail_('EXPIRED', '유효기간이 지난 링크입니다. 담당자에게 다시 보내 달라고 요청해 주세요.');
  return null;
}

// 링크(토큰) 접속 시 뒷자리 확인. 성공이면 null.
function verifyTokenLast4_(c, l4, device) {
  if (c.method === '대면') return null;
  var want = last4(c.phone);
  if (want.length === 4 && String(l4 || '') === want) {
    if (c.failCount) updateContract(c.no, { 실패횟수: 0 });
    return null;
  }
  var n = c.failCount + 1;
  if (n >= MAX_TOKEN_FAILS) {
    updateContract(c.no, { 실패횟수: n, 잠금: true });
    logEvent('잠김', c.no, { device: device }, now_());
    notifyStaff_('잠김', c, '휴대폰 뒷자리를 ' + n + '번 틀려 링크가 잠겼습니다. 시트에서 「다시 보내기」로 새 링크를 보내 주세요.');
    return fail_('LOCKED', '보안을 위해 잠긴 링크입니다. 담당자에게 다시 보내 달라고 요청해 주세요.');
  }
  updateContract(c.no, { 실패횟수: n });
  logEvent('뒷자리오류', c.no, { device: device, count: n }, now_());
  return fail_('WRONG_LAST4', '휴대폰 뒷자리가 맞지 않습니다. (' + (MAX_TOKEN_FAILS - n) + '번 더 틀리면 링크가 잠깁니다)');
}

function buildView_(c) {
  var snap = c.snapshot || {};
  var vals = snap.values || {};
  var tpls = snap.templates || {};
  var settings = readSettings();
  var shown = {};
  Object.keys(vals).forEach(function (k) { shown[k] = vals[k]; });
  shown['월보수'] = fmtMoney(vals['월보수']);
  shown['계약일'] = '(서명하는 날짜가 자동으로 들어갑니다)';
  shown['서명이미지'] = '<span class="sig-placeholder">(서명)</span>';
  shown['직인이미지'] = '<span class="sig-placeholder">(인)</span>';
  shown['CMS업체'] = settings.cmsCompany || 'CMS 업체';
  var docs = c.docs.filter(function (d) { return tpls[d]; }).map(function (d) {
    var t = tpls[d];
    // 보수는 바뀔 수 있어 고객도 고칠 수 있게 입력칸으로 보여 줌 (바꾸면 직원 확인 후 확정)
    var fields = (t.customerFields || []).slice();
    if (/\{\{\s*월보수\s*\}\}/.test(t.html) && fields.indexOf('월보수') < 0) fields.unshift('월보수');
    return {
      id: d, name: t.name, consents: t.consents || [], customerFields: fields,
      html: fillTemplate(t.html, shown, { raw: ['서명이미지', '직인이미지'], keep: fields }),
    };
  });
  var p = tpls[PRIVACY_DOC];
  return {
    no: c.no, company: c.company, method: c.method, docs: docs, self: c.method === '고객작성',
    privacyHtml: p ? fillTemplate(p.html, shown) : '',
    prefill: { CMS사업자번호: vals['사업자번호'] || '', 수금시작연월: vals['기장개시월'] || '', 예금주: '', 월보수: fmtMoney(vals['월보수']) },
  };
}

function markOpened_(c, device, via) {
  if (c.status === '발송대기') updateContract(c.no, { 상태: '열람' });
  logEvent('열람', c.no, { device: device, via: via }, now_());
}

function apiOpen_(req) {
  var c = getContractBy('token', req.token);
  var bad = checkOpen_(c);
  if (bad) {
    if (c) logEvent('열람거절', c.no, { code: bad.code, device: req.device }, now_());
    return bad;
  }
  var wrong = verifyTokenLast4_(c, req.last4, req.device);
  if (wrong) return wrong;
  markOpened_(c, req.device, c.method === '대면' ? '대면링크' : '링크');
  return { ok: true, view: buildView_(c) };
}

function hourKey_() { return 'fail:' + Math.floor(now_().getTime() / 3600000); }

function apiLookup_(req) {
  var cache = CacheService.getScriptCache();
  var key = hourKey_();
  var fails = Number(cache.get(key)) || 0;
  if (fails >= GLOBAL_FAIL_LIMIT) {
    return fail_('PAUSED', '조회가 잠시 중지되었습니다. 받으신 링크로 들어오시거나 담당자에게 문의해 주세요.');
  }
  var all = readContracts();
  var list = findByNameAndLast4(all, req.name, req.last4, now_());
  if (req.no) list = list.filter(function (c) { return c.no === String(req.no); });
  if (!list.length) {
    var done = doneStatus_(all, req.name, req.last4);
    if (done) return done;
    cache.put(key, String(fails + 1), 3600);
    logEvent('조회실패', '', { device: req.device }, now_());
    return fail_('NOT_FOUND', MSG_NOT_FOUND);
  }
  if (list.length > 1) {
    return { ok: true, choices: list.map(function (c) { return { no: c.no, company: c.company }; }) };
  }
  var c = list[0];
  var ticket = newToken(gsRandBytes);
  cache.put('ticket:' + ticket, c.no, TICKET_SECONDS);
  markOpened_(c, req.device, '직접입력');
  return { ok: true, ticket: ticket, view: buildView_(c) };
}

// 열 수 있는 계약은 없지만 이미 서명했거나 처리된 계약이 있으면 상태를 알려 줌 (조회 실패로 세지 않음)
var DONE_MESSAGES = {
  확인대기: ['PENDING_REVIEW', '이미 서명하신 계약이 있습니다. 지금 담당자가 확인하고 있으며, 확인이 끝나면 적어 주신 이메일로 계약서를 보내 드립니다.'],
  서명완료: ['ALREADY_SIGNED', '이미 서명이 끝난 계약입니다. 계약서 사본이 필요하시면 담당자에게 문의해 주세요.'],
  반려: ['REJECTED', '담당자가 다시 확인이 필요하다고 표시한 계약입니다. 담당자에게 문의해 주세요.'],
};
function doneStatus_(all, name, l4) {
  var n = normName(name);
  var hit = all.filter(function (c) {
    return DONE_MESSAGES[c.status] && n && normName(c.name) === n && last4(c.phone) === String(l4);
  });
  if (!hit.length) return null;
  var order = ['확인대기', '반려', '서명완료'];
  hit.sort(function (a, b) { return order.indexOf(a.status) - order.indexOf(b.status); });
  var m = DONE_MESSAGES[hit[0].status];
  return fail_(m[0], m[1]);
}

function requiredConsents_(c) {
  var tpls = (c.snapshot && c.snapshot.templates) || {};
  var out = [];
  c.docs.concat([PRIVACY_DOC]).forEach(function (d) {
    ((tpls[d] && tpls[d].consents) || []).forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
  });
  return out;
}

// 고객 입력칸 중 비워도 되는 것 (사업장이 없는 고객)
var OPTIONAL_FIELDS = ['소재지'];

function requiredFields_(c) {
  return customerFields_(c).filter(function (k) { return OPTIONAL_FIELDS.indexOf(k) < 0; });
}

function customerFields_(c) {
  var tpls = (c.snapshot && c.snapshot.templates) || {};
  var out = [];
  c.docs.forEach(function (d) {
    ((tpls[d] && tpls[d].customerFields) || []).forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
  });
  return out;
}

function apiSubmit_(req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var c, selfTicket = '';
    if (req.selfTicket) {
      selfTicket = String(req.selfTicket);
      c = getSelfContract_(selfTicket);
      if (!c) return fail_('EXPIRED', '시간이 지나 다시 작성이 필요합니다. 처음부터 다시 들어와 주세요.');
    } else if (req.ticket) {
      var no = CacheService.getScriptCache().get('ticket:' + req.ticket);
      if (!no) return fail_('EXPIRED', '시간이 지나 다시 확인이 필요합니다. 처음부터 다시 들어와 주세요.');
      c = getContractBy('no', no);
    } else {
      c = getContractBy('token', req.token);
    }
    var bad = selfTicket ? null : checkOpen_(c);
    if (bad) return bad;
    if (!req.ticket && !selfTicket) {
      var wrong = verifyTokenLast4_(c, req.last4, req.device);
      if (wrong) return wrong;
    }
    var consents = req.consents || {};
    var missingC = requiredConsents_(c).filter(function (k) { return consents[k] !== true; });
    if (missingC.length) return fail_('CONSENT_REQUIRED', '모든 동의 항목에 체크해 주세요.', { consents: missingC });
    var inputs = req.inputs || {};
    var missingF = requiredFields_(c).filter(function (k) { return !String(inputs[k] == null ? '' : inputs[k]).trim(); });
    if (missingF.length) return fail_('FIELD_REQUIRED', '입력하지 않은 칸이 있습니다: ' + missingF.join(', '), { fields: missingF });
    var png = String(req.signaturePng || '');
    if (!validSignature_(png)) return fail_('SIGNATURE_REQUIRED', '서명을 해 주세요.');
    var email = String(req.email || '').trim();
    if (email && !EMAIL_RE.test(email)) return fail_('INVALID_EMAIL', '이메일 주소를 확인해 주세요. (받지 않으시려면 비워 두세요)');
    var clean = {};
    customerFields_(c).forEach(function (k) { clean[k] = String(inputs[k] == null ? '' : inputs[k]).trim(); });
    // 보수: 고객이 고쳤으면 직원 확인 후 확정
    var feeBefore = String(((c.snapshot || {}).values || {})['월보수'] || '').replace(/\D/g, '');
    var changed = false;
    if (inputs['월보수'] != null && String(inputs['월보수']).trim() !== '') {
      var fee = String(inputs['월보수']).replace(/\D/g, '');
      if (!fee || Number(fee) <= 0) return fail_('FIELD_REQUIRED', '월 보수 금액을 확인해 주세요.', { fields: ['월보수'] });
      clean['월보수'] = fee;
      changed = fee !== feeBefore;
    }
    if (selfTicket || changed) {
      if (!email) return fail_('EMAIL_REQUIRED', '담당자 확인 후 계약서를 보내 드릴 이메일 주소를 적어 주세요.');
      return savePending_(c, clean, png, email, String(req.device || ''), selfTicket);
    }
    try { cleanDownloads_(); } catch (e) { logEvent('정리실패', c.no, { error: String(e) }, now_()); }
    var res = finishContract(c, clean, png, email, String(req.device || ''), now_());
    var dl = newToken(gsRandBytes);
    PropertiesService.getScriptProperties().setProperty('dl:' + dl, JSON.stringify({
      no: c.no, exp: now_().getTime() + DOWNLOAD_DAYS * 86400000,
      files: res.files.map(function (f) { return { doc: f.doc, fileId: f.fileId, filename: f.filename }; }),
    }));
    return { ok: true, downloadToken: dl, files: res.files.map(function (f) { return { doc: f.doc, filename: f.filename }; }) };
  } finally {
    lock.releaseLock();
  }
}

function apiDownload_(req) {
  var raw = PropertiesService.getScriptProperties().getProperty('dl:' + (req.downloadToken || ''));
  if (!raw) return fail_('NOT_FOUND', '내려받을 파일을 찾을 수 없습니다.');
  var d = JSON.parse(raw);
  if (now_().getTime() > d.exp) return fail_('EXPIRED', '내려받기 기간(30일)이 지났습니다. 담당자에게 요청해 주세요.');
  var f = d.files.filter(function (x) { return x.doc === req.doc; })[0];
  if (!f) return fail_('NOT_FOUND', '내려받을 파일을 찾을 수 없습니다.');
  var blob = DriveApp.getFileById(f.fileId).getBlob();
  return { ok: true, filename: f.filename, base64: Utilities.base64Encode(blob.getBytes()) };
}

function notifyStaff_(kind, c, text) {
  var to = readSettings().notifyEmails;
  if (!to.length) return;
  MailApp.sendEmail({
    to: to.join(','), name: '세무법인 위드택스',
    subject: '[전자계약] ' + kind + ' - ' + c.company + ' (' + c.no + ')',
    body: text + '\n\n상호: ' + c.company + '\n계약번호: ' + c.no + '\n담당: ' + c.staff,
  });
}
