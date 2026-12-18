/* staff.js — 직원 화면: 로그인 → 새 계약 만들기 / 확인 대기 확정·반려 / 최근 계약 */
(function () {
  var L = window.SignLib;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock') === '1';
  var store = (function () { try { return window.localStorage; } catch (e) { return {}; } })() || {};
  var KEY = 'withtax_staff_session';
  var FIELD = {
    상호: { label: '상호' }, 사업자번호: { label: '사업자등록번호', mode: 'numeric', ph: '000-00-00000' },
    대표자: { label: '대표자 이름' }, 월보수: { label: '월 보수 (원, 부가세 별도)', mode: 'numeric' },
    기장개시월: { label: '기장 시작월', type: 'month' },
  };
  var form = null;   // staffForm 결과 (문서별 직원 입력칸)

  function busy(on, t) { $('loading').hidden = !on; $('loading-text').textContent = t || '처리 중입니다…'; }
  function session() { return store[KEY] || ''; }
  function setSession(s) { if (s) store[KEY] = s; else { try { delete store[KEY]; } catch (e) { store[KEY] = ''; } } }

  function api(body) {
    if (session()) body.session = session();
    if (MOCK) return window.SignMock.call(body);
    return fetch(window.SIGN_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body),
    }).then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, code: 'NETWORK', message: '인터넷 연결을 확인하고 다시 시도해 주세요.' }; })
      .then(function (r) { if (r.code === 'STAFF_AUTH') { setSession(''); showLogin('로그인이 끝났습니다. 다시 로그인해 주세요.'); } return r; });
  }

  // ---------- 로그인 ----------
  function showLogin(msg) {
    $('v-main').hidden = true; $('logout').hidden = true; $('v-login').hidden = false;
    $('pw-err').textContent = msg || '';
    $('pw').value = '';
    $('pw').focus();
  }
  $('pw-go').onclick = function () {
    var pw = $('pw').value;
    if (!pw) { $('pw-err').textContent = '비밀번호를 입력해 주세요.'; return; }
    busy(true, '로그인 중…');
    api({ action: 'staffLogin', password: pw, device: navigator.userAgent.slice(0, 300) }).then(function (r) {
      busy(false);
      $('pw').value = '';
      if (!r.ok) { $('pw-err').textContent = r.message; return; }
      setSession(r.session);
      enter();
    });
  };
  $('pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('pw-go').click(); });
  $('logout').onclick = function () { api({ action: 'staffLogout' }); setSession(''); showLogin('로그아웃했습니다.'); };

  function enter() {
    busy(true, '불러오는 중…');
    api({ action: 'staffForm' }).then(function (r) {
      busy(false);
      if (!r.ok) return;
      form = r;
      $('v-login').hidden = true; $('v-main').hidden = false; $('logout').hidden = false;
      buildForm();
      loadList();
    });
  }

  // ---------- 새 계약 ----------
  function buildForm() {
    $('n-docs').innerHTML = form.docs.map(function (d) {
      return '<label class="check' + (d.enabled ? '' : ' off') + '"><input type="checkbox" name="ndoc" value="' + L.esc(d.id) + '"' +
        (d.enabled ? (d.id !== '용역계약서' ? ' checked' : '') : ' disabled') + '><span>' + L.esc(d.name) +
        (d.enabled ? '' : ' <small class="muted">(양식 준비 중)</small>') + '</span></label>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('input[name=ndoc]'), function (c) { c.onchange = renderFields; });
    $('n-staff').value = store.withtax_staff_name || '박경준';
    renderFields();
  }
  function chosenDocs() {
    return Array.prototype.filter.call(document.querySelectorAll('input[name=ndoc]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
  }
  function renderFields() {
    var keep = {};
    Array.prototype.forEach.call(document.querySelectorAll('#n-fields [data-nf]'), function (i) { keep[i.dataset.nf] = i.value; });
    var need = [];
    form.docs.forEach(function (d) {
      if (chosenDocs().indexOf(d.id) < 0) return;
      d.staffFields.forEach(function (f) { if (need.indexOf(f) < 0) need.push(f); });
    });
    var fields = need.filter(function (f) { return f !== '업무범위'; });
    fields.splice(Math.min(3, fields.length), 0, '휴대폰');
    $('n-fields').innerHTML = fields.map(function (f) {
      var m = f === '휴대폰' ? { label: '고객 휴대폰', mode: 'tel', ph: '010-0000-0000' } : (FIELD[f] || { label: f });
      return '<label class="field">' + L.esc(m.label) + '<input data-nf="' + L.esc(f) + '"' + (m.type ? ' type="' + m.type + '"' : '') +
        (m.mode ? ' inputmode="' + m.mode + '"' : '') + (m.ph ? ' placeholder="' + L.esc(m.ph) + '"' : '') +
        ' value="' + L.esc(keep[f] || '') + '" autocomplete="off"></label>';
    }).join('');
    $('n-scope-box').hidden = need.indexOf('업무범위') < 0;
  }
  $('n-go').onclick = function () {
    var docs = chosenDocs();
    if (!docs.length) { $('n-err').textContent = '보낼 문서를 1개 이상 골라 주세요.'; return; }
    var values = {}, missing = [];
    Array.prototype.forEach.call(document.querySelectorAll('#n-fields [data-nf]'), function (i) {
      values[i.dataset.nf] = i.value.trim();
      i.classList.toggle('bad', !values[i.dataset.nf]);
      if (!values[i.dataset.nf]) missing.push(i.parentNode.firstChild.textContent.trim());
    });
    if (!$('n-scope-box').hidden) {
      var scope = Array.prototype.filter.call(document.querySelectorAll('input[name=nscope]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
      if (!scope.length) missing.push('업무 범위');
      values['업무범위'] = L.scopeText(scope);
    }
    var staff = $('n-staff').value.trim();
    if (!staff) missing.push('담당 직원');
    if (missing.length) { $('n-err').textContent = '빈 칸을 채워 주세요: ' + missing.join(', '); return; }
    var method = document.querySelector('input[name=nmethod]:checked').value;
    store.withtax_staff_name = staff;
    $('n-err').textContent = '';
    busy(true, '계약을 만드는 중…');
    api({ action: 'staffCreate', docs: docs, values: values, method: method, staff: staff }).then(function (r) {
      busy(false);
      if (!r.ok) { $('n-err').textContent = r.message; return; }
      showResult(r);
      Array.prototype.forEach.call(document.querySelectorAll('#n-fields [data-nf]'), function (i) { i.value = ''; });
      loadList();
    });
  };

  // ---------- 결과 ----------
  var lastUrl = '';
  function showResult(r) {
    lastUrl = r.url;
    $('res-t').textContent = r.company + ' · 계약번호 ' + r.no;
    $('res-d').textContent = r.method === '대면'
      ? '오늘 자정까지 열 수 있습니다. 고객이 QR을 찍거나, 이 기기를 고객에게 건네주세요.'
      : '7일 동안 열 수 있습니다. 안내문을 복사해 카카오톡으로 보내 주세요. 고객은 sign.withtax.co.kr 에서 대표자 이름과 휴대폰 뒷자리로도 열 수 있습니다.';
    $('res-kakao').hidden = r.method === '대면';
    $('res-msg').value = r.message;
    $('res-copied').textContent = '';
    $('res-here').hidden = $('res-here-note').hidden = r.method !== '대면';
    try {
      var qr = window.qrcode(0, 'M'); qr.addData(r.url); qr.make();
      $('res-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) { $('res-qr').textContent = 'QR을 그릴 수 없습니다.'; }
    $('new-box').hidden = true; $('res-box').hidden = false;
    $('res-box').scrollIntoView({ block: 'start' });
  }
  $('res-copy').onclick = function () {
    var t = $('res-msg');
    var done = function () { $('res-copied').textContent = '복사했습니다. 카카오톡 대화창에 붙여넣어 보내 주세요.'; };
    if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(done, function () { t.select(); document.execCommand('copy'); done(); });
    else { t.select(); document.execCommand('copy'); done(); }
  };
  $('res-here').onclick = function () {
    api({ action: 'staffLogout' });
    setSession('');
    location.href = lastUrl;
  };
  $('res-new').onclick = function () { $('res-box').hidden = true; $('new-box').hidden = false; window.scrollTo(0, 0); };

  // ---------- 목록 ----------
  var TAG = { 확인대기: 'warn', 서명완료: 'ok', 반려: 'bad', 발송대기: '', 열람: 'on' };
  function loadList() {
    api({ action: 'staffList' }).then(function (r) {
      if (!r.ok) return;
      var pend = r.items.filter(function (x) { return x.status === '확인대기'; });
      $('pend-box').hidden = !pend.length;
      $('pend-n').textContent = pend.length + '건';
      $('pend-list').innerHTML = pend.map(function (x) {
        var feeLine = x.method === '고객작성' ? L.esc(x.fee) + '원 <small class="muted">(고객 입력)</small>'
          : L.esc(x.fee) + '원 <small class="chg">(보낸 금액 ' + L.esc(x.feeBefore) + '원에서 변경)</small>';
        return '<div class="card pitem" data-no="' + L.esc(x.no) + '">' +
          '<div class="pi-h"><b>' + L.esc(x.company) + '</b><span class="muted">' + L.esc(x.no) + ' · ' + L.esc(x.method) + '</span></div>' +
          '<dl class="pi-d"><dt>대표자</dt><dd>' + L.esc(x.name) + ' · ' + L.esc(x.phone) + '</dd>' +
          '<dt>사업자번호</dt><dd>' + L.esc(x.bizNo) + '</dd><dt>월 보수</dt><dd>' + feeLine + '</dd>' +
          '<dt>업무 범위</dt><dd>' + L.esc(x.scope || '-') + '</dd><dt>서명</dt><dd>' + L.esc(x.signedAt) + '</dd></dl>' +
          '<div class="nav"><button class="btn danger" data-act="reject" type="button">반려</button>' +
          '<button class="btn primary" data-act="confirm" type="button">확정하고 계약서 보내기</button></div></div>';
      }).join('');
      $('recent').innerHTML = r.items.length ? r.items.map(function (x) {
        return '<div class="ritem"><div><b>' + L.esc(x.company) + '</b> <span class="muted">' + L.esc(x.name) + '</span>' +
          '<div class="muted small-t">' + L.esc(x.no) + ' · ' + L.esc(x.method) + ' · ' + L.esc((x.sentAt || '').slice(0, 16)) + '</div></div>' +
          '<span class="tag ' + (TAG[x.status] || '') + '">' + L.esc(x.status || '-') + '</span></div>';
      }).join('') : '<p class="muted">아직 계약이 없습니다.</p>';
    });
  }
  $('reload').onclick = loadList;
  $('pend-list').onclick = function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var no = b.closest('.pitem').dataset.no;
    if (b.dataset.act === 'confirm') {
      if (!window.confirm('이 계약을 확정할까요? 직인이 찍힌 계약서가 만들어지고 고객에게 메일로 갑니다.')) return;
      busy(true, '계약서를 만드는 중… (10초 정도 걸려요)');
      api({ action: 'staffConfirm', no: no }).then(function (r) { busy(false); if (!r.ok) alert(r.message); loadList(); });
    } else {
      var reason = window.prompt('반려 사유 (고객에게 메일로 보냅니다)', '');
      if (reason === null) return;
      busy(true);
      api({ action: 'staffReject', no: no, reason: reason }).then(function (r) { busy(false); if (!r.ok) alert(r.message); loadList(); });
    }
  };

  function start() { if (session()) enter(); else showLogin(); }
  if (MOCK) {
    var sc = document.createElement('script');
    sc.src = '../tools/mock.js';
    sc.onload = start;
    document.body.appendChild(sc);
  } else start();
})();
