// ===== self.js — 고객 직접 작성 (sign.withtax.co.kr 첫 화면) 과 확인대기 저장 =====

var SELF_LIMIT = 30;          // 1시간 안 새 작성 시작 허용 수 (장난 방지)
var SELF_TICKET_SECONDS = 7200;
var SELF_METHOD = '고객작성';

function selfKey_() { return 'selfCount:' + Math.floor(now_().getTime() / 3600000); }

function apiSelfStart_(req) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get(selfKey_())) || 0;
  if (n >= SELF_LIMIT) return fail_('PAUSED', '지금은 새 계약 작성이 잠시 중지되었습니다. 담당자에게 문의해 주세요.');
  var o = rowFromInput_(req, SELF_METHOD, '(고객작성)');
  var built;
  try {
    built = buildSnapshot_(o, { methods: [SELF_METHOD] });
  } catch (e) {
    return fail_('INVALID', String(e.message || e));
  }
  cache.put(selfKey_(), String(n + 1), 3600);
  var ticket = newToken(gsRandBytes);
  cache.put('selfT:' + ticket, JSON.stringify({ row: o, docs: built.docs, snapshot: built.snapshot }), SELF_TICKET_SECONDS);
  return { ok: true, selfTicket: ticket, view: buildView_(getSelfContract_(ticket)) };
}

// 아직 시트에 없는 고객 작성 계약
function getSelfContract_(ticket) {
  var raw = CacheService.getScriptCache().get('selfT:' + ticket);
  if (!raw) return null;
  var d = JSON.parse(raw);
  return {
    no: '', docs: d.docs, snapshot: d.snapshot, method: SELF_METHOD, status: '작성중', row: d.row,
    company: str_(d.row['상호']), name: str_(d.row['대표자']), phone: str_(d.row['휴대폰']), staff: '', self: true,
  };
}

function pendingFolder_() {
  var settings = readSettings();
  if (!settings.pdfFolderId) throw new Error('설정 탭에 pdfFolderId가 없습니다');
  var root = DriveApp.getFolderById(settings.pdfFolderId);
  var it = root.getFoldersByName('확인대기');
  return it.hasNext() ? it.next() : root.createFolder('확인대기');
}

// 서명은 받았지만 직원 확인 전: 전체 입력값·서명은 드라이브 파일로만 두고 시트에는 가린 값만
function savePending_(c, inputs, png, email, device, selfTicket) {
  var now = now_();
  var no = c.no;
  if (selfTicket) {
    var existing = new Set(readContracts().map(function (x) { return x.no; }));
    no = newContractNo(existing, Math.random);
  }
  var file = pendingFolder_().createFile(Utilities.newBlob(JSON.stringify({
    no: no, inputs: inputs, png: png, email: email, device: device, signedAt: now.toISOString(),
  }), 'application/json', no + '_확인대기.json'));
  var patch = { 상태: '확인대기', 서명일시: fmtKst(now), 대기파일: file.getId() };
  if (inputs['월보수']) patch['월보수'] = inputs['월보수'];
  if (inputs['소재지']) patch['소재지'] = inputs['소재지'];
  if (inputs['계좌번호']) patch['계좌'] = maskAccount(inputs['계좌번호']);
  if (selfTicket) {
    var o = c.row;
    o['계약번호'] = no;
    o['발송일'] = fmtKst(now);
    o['스냅샷'] = JSON.stringify(c.snapshot);
    o['실패횟수'] = 0;
    o['잠금'] = false;
    Object.keys(patch).forEach(function (k) { o[k] = patch[k]; });
    writeRow_(o);
    CacheService.getScriptCache().remove('selfT:' + selfTicket);
  } else {
    updateContract(no, patch);
  }
  logEvent('확인요청', no, { self: !!selfTicket, device: device }, now);
  var to = readSettings().notifyEmails;
  var before = ((c.snapshot || {}).values || {})['월보수'];
  if (to.length) sendMailSafe_(no, {
    to: to.join(','), name: '세무법인 위드택스',
    subject: '[전자계약] 확인 요청 - ' + c.company + ' (' + no + ')',
    body: (selfTicket ? '고객이 직접 작성하고 서명했습니다.' : '고객이 보수를 바꿔 서명했습니다.') +
      '\n직원 화면(sign.withtax.co.kr/staff)에서 확인한 뒤 「확정」 또는 「반려」를 눌러 주세요.\n\n상호: ' + c.company +
      '\n계약번호: ' + no + '\n월 보수: ' + fmtMoney(inputs['월보수'] || before) + '원' +
      (!selfTicket ? ' (보낸 금액 ' + fmtMoney(before) + '원)' : '') + '\n고객 이메일: ' + email,
  }, now);
  return { ok: true, pending: true, no: no };
}
