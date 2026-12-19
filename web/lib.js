/* lib.js — 화면에서 쓰는 순수 함수 (브라우저: window.SignLib, Node: module.exports) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SignLib = factory();
})(this, function () {
  var BLOCK_FAILS = 5;
  var BLOCK_MS = 10 * 60 * 1000;
  var KEY = 'sign_fails';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function validLast4(s) { return /^\d{4}$/.test(String(s == null ? '' : s).trim()); }

  var OPTIONAL = ['소재지', '월보수']; // 사업장·보수가 정해지지 않은 고객도 진행 가능
  function validateInputs(fields, inputs) {
    return fields.filter(function (f) { return OPTIONAL.indexOf(f) < 0 && !String(inputs[f] == null ? '' : inputs[f]).trim(); });
  }

  function isSignatureEmpty(strokes) {
    var n = 0;
    (strokes || []).forEach(function (s) { n += s.length; });
    return n < 10;
  }

  function readFails(store) {
    try { return JSON.parse(store[KEY] || '[]'); } catch (e) { return []; }
  }

  function recordFail(store, now) {
    var list = readFails(store).filter(function (t) { return now - t < BLOCK_MS; });
    list.push(now);
    store[KEY] = JSON.stringify(list);
  }

  function deviceKeyBlocked(store, now) {
    var recent = readFails(store).filter(function (t) { return now - t < BLOCK_MS; });
    return recent.length >= BLOCK_FAILS;
  }

  function clearFails(store) { store[KEY] = '[]'; }

  var LABELS = {
    소재지: '사업장 주소', 예금주: '예금주', 금융기관: '은행', 계좌번호: '계좌번호',
    CMS사업자번호: '사업자등록번호(또는 생년월일)', 수금시작연월: '수금 시작월', 월보수: '월 보수(원)',
  };
  var MODES = { 계좌번호: 'numeric', CMS사업자번호: 'numeric', 월보수: 'numeric' };
  var NUMS = '①②③④⑤⑥⑦⑧⑨⑩';

  // ['원천세 신고','부가가치세 신고'] → '①원천세 신고 ②부가가치세 신고'
  function scopeText(items) {
    return items.map(function (t, i) { return (NUMS[i] || (i + 1) + '.') + t; }).join(' ');
  }

  // 고객 입력 칸 {{칸}} 을 입력창으로 바꾼다. 같은 칸이 또 나오면 입력값을 따라 쓰는 글자로.
  function fieldInputHtml(html, fields, values) {
    var used = {};
    return html.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (m, key) {
      if (fields.indexOf(key) < 0) return m;
      var v = values && values[key] != null ? values[key] : '';
      if (used[key]) return '<span class="mirror" data-mirror="' + esc(key) + '">' + esc(v) + '</span>';
      used[key] = true;
      return '<input class="fill" type="text" data-field="' + esc(key) + '" value="' + esc(v) + '"' +
        ' placeholder="' + esc(LABELS[key] || key) + '" aria-label="' + esc(LABELS[key] || key) + '"' +
        (MODES[key] ? ' inputmode="' + MODES[key] + '"' : '') + ' autocomplete="off">';
    });
  }

  return {
    esc: esc, validLast4: validLast4, validateInputs: validateInputs, isSignatureEmpty: isSignatureEmpty,
    recordFail: recordFail, deviceKeyBlocked: deviceKeyBlocked, clearFails: clearFails,
    fieldInputHtml: fieldInputHtml, LABELS: LABELS, scopeText: scopeText,
  };
});
