/* 로컬 미리보기용 가짜 서버. /web/index.html?mock=1 (?t=demo 이면 링크 접속, &f=1 이면 대면) */
(function () {
  function get(p) { return fetch(p).then(function (r) { return r.text(); }); }
  var tpl = Promise.all([get('../templates/기장계약서_v1.html'), get('../templates/CMS동의서_v1.html'), get('../templates/개인정보동의_v1.html')]);
  var vals = { 상호: '한빛상사', 사업자번호: '123-45-67890', 대표자: '홍길동', 월보수: '200,000', 기장개시월: '2027년 1월',
    업무범위: '①원천세 신고 ②연말정산 신고 ③부가가치세 신고', 계약일: '(서명하는 날짜가 자동으로 들어갑니다)',
    서명이미지: '<span class="sig-placeholder">(서명)</span>', 직인이미지: '<span class="sig-placeholder">(인)</span>', CMS업체: '효성CMS' };
  var keepK = ['월보수', '소재지', '예금주', '금융기관', '계좌번호', 'CMS사업자번호', '수금시작연월'];
  function fill(h) { return h.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (m, k) { return keepK.indexOf(k) >= 0 ? m : (vals[k] != null ? vals[k] : m); }); }
  function view() {
    return tpl.then(function (t) {
      return { no: '123456', company: '한빛상사', method: '비대면', prefill: { CMS사업자번호: '123-45-67890', 수금시작연월: '2027년 1월', 월보수: '200,000' }, self: !!window.__mockSelf,
        docs: [
          { id: '기장계약서', name: '세무기장대리계약서', html: fill(t[0]), customerFields: ['월보수', '소재지'], consents: ['contract'] },
          { id: 'CMS동의서', name: 'CMS 출금동의서', html: fill(t[1]), customerFields: ['월보수', '예금주', '금융기관', '계좌번호', 'CMS사업자번호', '수금시작연월'], consents: ['cms'] },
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
      if (b.action === 'selfStart') { window.__mockSelf = true; return view().then(function (v) { return wait({ ok: true, selfTicket: 'self1', view: v }); }); }
      if (b.action === 'submit' && (b.selfTicket || String((b.inputs || {}).월보수 || '200000').replace(/\D/g, '') !== '200000')) {
        window.__lastSubmit = b;
        if (!b.email) return wait({ ok: false, code: 'EMAIL_REQUIRED', message: '담당자 확인 후 계약서를 보내 드릴 이메일 주소를 적어 주세요.' });
        return wait({ ok: true, pending: true, no: '654321' });
      }
      if (b.action === 'staffLogin') return wait(b.password === 'test-pass-1' ? { ok: true, session: 'S1' } : { ok: false, code: 'WRONG_PASSWORD', message: '비밀번호가 맞지 않습니다. (4번 더 틀리면 1시간 동안 막힙니다)' });
      if (b.action === 'staffLogout') return wait({ ok: true });
      if (b.action === 'staffForm') return wait({ ok: true, docs: [
        { id: '기장계약서', name: '세무기장대리계약서', enabled: true, staffFields: ['상호', '사업자번호', '대표자', '월보수', '기장개시월', '업무범위'] },
        { id: 'CMS동의서', name: 'CMS 출금동의서', enabled: true, staffFields: ['상호', '대표자', '월보수'] },
        { id: '용역계약서', name: '용역계약서', enabled: false, staffFields: [] }] });
      if (b.action === 'staffCreate') return wait({ ok: true, no: '777001', company: b.values.상호, method: b.method,
        url: 'https://sign.withtax.co.kr/?t=MOCKTOKEN' + (b.method === '대면' ? '&f=1' : ''),
        message: '[세무법인 위드택스] 전자계약 안내\n\n' + b.values.상호 + ' 대표님, 안녕하세요.\n아래 링크에서 계약서를 확인하시고 서명해 주세요.' });
      if (b.action === 'staffList') return wait({ ok: true, items: [
        { no: '654321', company: '새싹상회', name: '김새싹', phone: '010-3333-4444', bizNo: '222-33-34444', status: '확인대기', method: '고객작성', fee: '150,000', feeBefore: '150,000', scope: '①원천세 신고 ②부가가치세 신고', signedAt: '2026-12-19 14:02:11', sentAt: '2026-12-19 14:02:11' },
        { no: '111222', company: '한빛상사', name: '홍길동', phone: '010-1111-2222', bizNo: '123-45-67890', status: '확인대기', method: '비대면', fee: '180,000', feeBefore: '200,000', scope: '①원천세', signedAt: '2026-12-19 11:20:00', sentAt: '2026-12-18 10:00:00' },
        { no: '940569', company: '테스트상사', name: '박경준', status: '서명완료', method: '비대면', sentAt: '2026-12-18 23:10:00' },
        { no: '333444', company: '오늘상회', name: '이오늘', status: '발송대기', method: '대면', sentAt: '2026-12-19 09:00:00' }] });
      if (b.action === 'staffConfirm' || b.action === 'staffReject') return wait({ ok: true });
      if (b.action === 'staffPreview' || b.action === 'staffPreviewNew') {
        return tpl.then(function (t) {
          var pv = function (h) { return h.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (m, k) { return vals[k] != null ? vals[k] : '(고객 입력)'; }); };
          return wait({ ok: true, no: b.no || '', company: '한빛상사', status: b.no ? '확인대기' : '', docs: [
            { id: '기장계약서', name: '세무기장대리계약서', html: pv(t[0]) }, { id: '개인정보동의', name: '개인정보 수집·이용 동의', html: pv(t[2]) }] });
        });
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
