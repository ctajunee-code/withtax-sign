// ===== finish.js — 서명 완료 처리: 최종 문서, 서명 기록, PDF, 해시, 저장, 메일 =====

var PDF_CSS = [
  '@page { size: A4; margin: 18mm; }',
  // 색은 위드택스 공통 디자인(withtax.css)과 같은 값: 남색 #1f3a5f, 글자 #14181f, 선 #c9ced6, 머리칸 #f6f7f9
  'body { font-family: "Malgun Gothic", "Noto Sans KR", sans-serif; font-size: 10.5pt; line-height: 1.6; color: #14181f; }',
  '.doc-kicker { color: #5c636e; font-size: 9pt; margin: 0; }',
  '.doc-title { text-align: center; font-size: 18pt; letter-spacing: 4px; color: #1f3a5f; margin: 6px 0 18px; padding-bottom: 8px; border-bottom: 2px solid #1f3a5f; }',
  'h2 { font-size: 11pt; color: #1f3a5f; margin: 12px 0 2px; }',
  'p { margin: 2px 0 6px; }',
  '.doc-list { margin: 2px 0 6px 18px; padding: 0; }',
  '.doc-date { text-align: center; margin: 18px 0; font-weight: bold; }',
  'table { border-collapse: collapse; width: 100%; margin: 8px 0; }',
  'th, td { border: 1px solid #c9ced6; padding: 6px 8px; vertical-align: middle; text-align: left; }',
  'th { background: #f6f7f9; color: #3d4450; width: 28%; }',
  '.doc-parties th { text-align: center; width: auto; background: #e8eef6; color: #1f3a5f; }',
  '.sig img { height: 44px; vertical-align: middle; margin-left: 8px; }',
  '.seal img { height: 56px; }',
  '.page-break { page-break-before: always; }',
  '.audit th { width: 30%; }',
  '.consent-ok { color: #1f7a4d; font-weight: bold; }',
].join('\n');


function sha256Hex(bytes) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  return d.map(function (b) { var v = (b + 256) % 256; return (v < 16 ? '0' : '') + v.toString(16); }).join('');
}

function utf8Bytes_(s) {
  return Utilities.newBlob(s, 'text/plain').getBytes();
}

function safeFileName(company, no, doc) {
  return (String(company) + '_' + no + '_' + doc).replace(/[\\\/:*?"<>|]/g, '_') + '.pdf';
}

function koreanDate_(now) {
  var s = fmtKst(now); // YYYY-MM-DD HH:mm:ss
  return Number(s.substr(0, 4)) + '년 ' + Number(s.substr(5, 2)) + '월 ' + Number(s.substr(8, 2)) + '일';
}

function auditPageHtml(o) {
  var verify = o.method === '대면' ? '대면 (담당 ' + o.staff + ')'
    : o.method === '고객작성' ? '고객 직접 작성 (위드택스 담당자 확인 후 확정)' : '휴대폰 뒷자리 확인 (비대면)';
  var rows = [
    ['계약번호', o.no], ['문서', o.docName + ' (' + o.version + ')'], ['서명 일시 (한국시간)', o.signedAt],
    ['작성 방식 / 본인확인', verify], ['기기 정보', o.device || '-'], ['본문 확인값 (SHA-256)', o.bodyHash],
    ['서명 처리', '세무법인 위드택스 전자계약 (sign.withtax.co.kr)'],
  ];
  return '<div class="page-break audit"><h2>서명 기록</h2><table>' +
    rows.map(function (r) { return '<tr><th>' + escapeHtml(r[0]) + '</th><td>' + escapeHtml(r[1]) + '</td></tr>'; }).join('') +
    '</table><p>이 페이지는 전자서명 시점의 기록입니다. 본문 확인값은 서명 이미지를 뺀 계약 본문의 SHA-256 값입니다.</p></div>';
}

function wrapPdf_(title, inner) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHtml(title) + '</title><style>' +
    PDF_CSS + '</style></head><body>' + inner + '</body></html>';
}

function yearFolder_(rootId, now) {
  var root = DriveApp.getFolderById(rootId);
  var y = fmtKst(now).substr(0, 4);
  var it = root.getFoldersByName(y);
  return it.hasNext() ? it.next() : root.createFolder(y);
}

// 서명은 이미 끝났으므로 메일 실패가 고객 화면 오류가 되지 않게 기록만 남긴다
function sendMailSafe_(no, opts, now) {
  try { MailApp.sendEmail(opts); }
  catch (e) { logEvent('메일실패', no, { to: opts.to, error: String(e && e.message || e) }, now); }
}

function finishContract(c, inputs, signaturePng, email, device, now) {
  var settings = readSettings();
  if (!settings.pdfFolderId) throw new Error('설정 탭에 pdfFolderId가 없습니다');
  if (!settings.sealFileId) throw new Error('설정 탭에 sealFileId(직인 이미지)가 없습니다');
  var sealB64 = Utilities.base64Encode(DriveApp.getFileById(settings.sealFileId).getBlob().getBytes());
  var snap = c.snapshot || {};
  var tpls = snap.templates || {};
  var signedAt = fmtKst(now);

  var vals = {};
  Object.keys(snap.values || {}).forEach(function (k) { vals[k] = snap.values[k]; });
  Object.keys(inputs).forEach(function (k) { vals[k] = inputs[k]; });
  vals['월보수'] = fmtMoney(vals['월보수']);
  vals['계약일'] = koreanDate_(now);
  vals['CMS업체'] = settings.cmsCompany || 'CMS 업체';
  var sigImg = '<img src="' + signaturePng + '" alt="서명">';
  var sealImg = '<span class="seal"><img src="data:image/png;base64,' + sealB64 + '" alt="직인"></span>';

  var privacy = tpls['개인정보동의']
    ? '<div class="page-break">' + fillTemplate(tpls['개인정보동의'].html, vals) +
      '<p class="consent-ok">☑ 위 개인정보 수집·이용에 동의함 (' + escapeHtml(signedAt) + ')</p></div>'
    : '';

  var folder = yearFolder_(settings.pdfFolderId, now);
  var files = c.docs.filter(function (d) { return tpls[d]; }).map(function (d, i) {
    var t = tpls[d];
    var plainVals = Object.assign({}, vals, { 서명이미지: '', 직인이미지: '' });
    var bodyHash = sha256Hex(utf8Bytes_(fillTemplate(t.html, plainVals)));
    var body = fillTemplate(t.html, Object.assign({}, vals, { 서명이미지: sigImg, 직인이미지: sealImg }),
      { raw: ['서명이미지', '직인이미지'] });
    var html = wrapPdf_(t.name, body + (i === 0 ? privacy : '') + auditPageHtml({
      no: c.no, docName: t.name || DOC_NAMES_FALLBACK[d], version: t.version, signedAt: signedAt,
      method: c.method, staff: c.staff, device: device, bodyHash: bodyHash,
    }));
    var filename = safeFileName(c.company, c.no, d);
    var pdf = Utilities.newBlob(html, 'text/html', filename.replace(/\.pdf$/, '.html')).getAs('application/pdf').setName(filename);
    var file = folder.createFile(pdf);
    return { doc: d, fileId: file.getId(), pdfUrl: file.getUrl(), hash: sha256Hex(pdf.getBytes()), filename: filename, blob: pdf };
  });

  var patch = {
    상태: '서명완료', 서명일시: signedAt,
    PDF링크: files.map(function (f) { return f.doc + ': ' + f.pdfUrl; }).join('\n'),
    문서해시: files.map(function (f) { return f.doc + ': ' + f.hash; }).join('\n'),
  };
  if (inputs['계좌번호']) patch['계좌'] = maskAccount(inputs['계좌번호']);
  if (inputs['소재지']) patch['소재지'] = inputs['소재지'];
  updateContract(c.no, patch);
  logEvent('서명완료', c.no, { device: device, files: files.map(function (f) { return f.filename; }) }, now);

  if (email) sendMailSafe_(c.no, {
      to: email, name: '세무법인 위드택스',
      subject: '[세무법인 위드택스] 전자계약 사본 (' + c.company + ')',
      body: c.company + ' 대표님, 전자계약 서명이 완료되었습니다.\n서명한 문서 사본을 첨부해 드립니다.\n\n서명 일시: ' + signedAt +
        '\n계약번호: ' + c.no + '\n\n세무법인 위드택스',
      attachments: files.map(function (f) { return f.blob; }),
  }, now);
  if (settings.notifyEmails.length) {
    sendMailSafe_(c.no, {
      to: settings.notifyEmails.join(','), name: '세무법인 위드택스',
      subject: '[전자계약] 서명완료 - ' + c.company + ' (' + c.no + ')',
      body: '서명이 완료되었습니다.\n\n상호: ' + c.company + '\n계약번호: ' + c.no + '\n서명 일시: ' + signedAt +
        '\n작성 방식: ' + c.method + (c.method === '대면' ? ' (담당 ' + c.staff + ')' : '') + '\n\n' + patch.PDF링크,
    }, now);
  }
  return { files: files.map(function (f) { return { doc: f.doc, fileId: f.fileId, pdfUrl: f.pdfUrl, hash: f.hash, filename: f.filename }; }) };
}
