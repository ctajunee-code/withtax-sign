/* 로컬 미리보기용 가짜 서버. /web/index.html?mock=1 (?t=demo 이면 링크 접속, &f=1 이면 대면) */
(function () {
  function get(p) { return fetch(p).then(function (r) { return r.text(); }); }
  var tpl = Promise.all([get('../templates/기장계약서_v1.html'), get('../templates/CMS동의서_v1.html'), get('../templates/개인정보동의_v1.html')]);
  var vals = { 상호: '한빛상사', 사업자번호: '123-45-67890', 대표자: '홍길동', 월보수: '200,000', 기장개시월: '2027년 1월',
    업무범위: '①원천세 신고 ②연말정산 신고 ③부가가치세 신고', 계약일: '(서명하는 날짜가 자동으로 들어갑니다)',
    서명이미지: '<span class="sig-placeholder">(서명)</span>', 직인이미지: '<span class="sig-placeholder">(인)</span>', CMS업체: '효성CMS' };
  var keepK = ['소재지', '예금주', '금융기관', '계좌번호', 'CMS사업자번호', '수금시작연월'];
  function fill(h) { return h.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (m, k) { return keepK.indexOf(k) >= 0 ? m : (vals[k] != null ? vals[k] : m); }); }
  function view() {
    return tpl.then(function (t) {
      return { no: '123456', company: '한빛상사', method: '비대면', prefill: { CMS사업자번호: '123-45-67890', 수금시작연월: '2027년 1월' },
        docs: [
          { id: '기장계약서', name: '세무기장대리계약서', html: fill(t[0]), customerFields: ['소재지'], consents: ['contract'] },
          { id: 'CMS동의서', name: 'CMS 출금동의서', html: fill(t[1]), customerFields: ['예금주', '금융기관', '계좌번호', 'CMS사업자번호', '수금시작연월'], consents: ['cms'] },
        ], privacyHtml: fill(t[2]) };
    });
  }
  function wait(v) { return new Promise(function (res) { setTimeout(function () { res(v); }, 400); }); }
  window.SignMock = {
    call: function (b) {
      if (b.action === 'open') {
        if (b.last4 !== '2222' && new URLSearchParams(location.search).get('f') !== '1') return wait({ ok: false, code: 'WRONG_LAST4', message: '휴대폰 뒷자리가 맞지 않습니다. (4번 더 틀리면 링크가 잠깁니다)' });
        return view().then(function (v) { return wait({ ok: true, view: v }); });
      }
      if (b.action === 'lookup') {
        if (b.last4 !== '2222') return wait({ ok: false, code: 'NOT_FOUND', message: '진행 중인 계약을 찾지 못했습니다. 이름과 번호를 확인하시거나 담당자에게 문의해 주세요.' });
        return view().then(function (v) { return wait({ ok: true, ticket: 'mockticket', view: v }); });
      }
      if (b.action === 'submit') {
        window.__lastSubmit = b;
        return wait({ ok: true, downloadToken: 'dl', files: [{ doc: '기장계약서', filename: 'a.pdf' }, { doc: 'CMS동의서', filename: 'b.pdf' }] });
      }
      if (b.action === 'download') return wait({ ok: true, filename: 'sample.pdf', base64: btoa('%PDF-1.4 mock') });
      return wait({ ok: false, code: 'BAD_REQUEST', message: '?' });
    },
  };
})();
