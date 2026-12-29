/* staff.js — 직원 화면: 로그인 → 새 계약 만들기 / 확인 대기 확정·반려 / 최근 계약 */
(function () {
  var L = window.SignLib;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock') === '1';
  var store = (function () { try { return window.localStorage; } catch (e) { return {}; } })() || {};
  var KEY = 'withtax_staff_session';
  var FIELD = {
    상호: { label: '상호' }, 사업자번호: { label: '사업자등록번호', mode: 'numeric', ph: '없으면 비워 두세요' },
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
      return '<label class="field">' + L.esc(m.label) + '<input data-nf="' + L.esc(f) + '"' + (m.type ? ' type="' + m.type + '"' + (m.type === 'month' ? ' min="2000-01" max="2099-12"' : '') : '') +
        (m.mode ? ' inputmode="' + m.mode + '"' : '') + (m.ph ? ' placeholder="' + L.esc(m.ph) + '"' : '') +
        ' value="' + L.esc(keep[f] || '') + '" autocomplete="off"></label>';
    }).join('');
    $('n-scope-box').hidden = need.indexOf('업무범위') < 0;
  }
  // 입력한 내용 → 요청 (잘못된 칸이 있으면 null)
  function newRequest(preview) {
    var docs = chosenDocs();
    if (!docs.length) { $('n-err').textContent = '보낼 문서를 1개 이상 골라 주세요.'; return null; }
    var values = {};
    Array.prototype.forEach.call(document.querySelectorAll('#n-fields [data-nf]'), function (i) { values[i.dataset.nf] = i.value.trim(); });
    if (!$('n-scope-box').hidden) {
      var scope = Array.prototype.filter.call(document.querySelectorAll('input[name=nscope]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
      values['업무범위'] = L.scopeText(scope);
    }
    var staff = $('n-staff').value.trim();
    var phone = (values['휴대폰'] || '').replace(/\D/g, '');
    var method = document.querySelector('input[name=nmethod]:checked').value;
    var phoneBox = document.querySelector('#n-fields [data-nf="휴대폰"]');
    var phoneErr = '';
    if (!phone && method === '비대면' && !preview) phoneErr = '카카오톡으로 보내려면 고객 휴대폰 번호를 넣어 주세요. 고객이 번호 뒷자리로 계약서를 엽니다. (번호를 모르면 「만나서 바로 서명」을 골라 주세요)';
    else if (phone && (phone.length < 10 || phone.length > 11)) phoneErr = '휴대폰 번호를 확인해 주세요.';
    phoneBox.classList.toggle('bad', !!phoneErr);
    $('n-err').textContent = phoneErr;
    if (phoneErr) { phoneBox.focus(); return null; }
    return { docs: docs, values: values, method: method, staff: staff };
  }
  $('n-preview').onclick = function () {
    var q = newRequest(true);
    if (!q) return;
    q.action = 'staffPreviewNew';
    busy(true, '미리보기를 만드는 중…');
    api(q).then(function (r) {
      busy(false);
      if (!r.ok) { $('n-err').textContent = r.message; return; }
      showPreview('보내기 전 미리보기', '고객이 볼 계약서입니다. 「(고객 입력)」 칸은 고객이 채우고, 서명·날짜는 서명할 때 들어갑니다.', r.docs);
    });
  };
  $('n-go').onclick = function () {
    var q = newRequest();
    if (!q) return;
    store.withtax_staff_name = q.staff;
    q.action = 'staffCreate';
    busy(true, '계약을 만드는 중…');
    api(q).then(function (r) {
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

  // ---------- 미리보기 ----------
  var prevY = 0;
  function showPreview(title, desc, docs) {
    prevY = window.scrollY;
    $('prev-t').textContent = title;
    $('prev-d').textContent = desc;
    $('prev-docs').innerHTML = docs.map(function (d) {
      return '<div class="card doc-card"><p class="prev-name">' + L.esc(d.name) + '</p><div class="doc-view">' + d.html + '</div></div>';
    }).join('');
    $('v-main').hidden = true;
    $('prev-box').hidden = false;
    window.scrollTo(0, 0);
  }
  function closePreview() {
    $('prev-box').hidden = true;
    $('v-main').hidden = false;
    window.scrollTo(0, prevY);
  }
  $('prev-close').onclick = closePreview;
  $('prev-close2').onclick = closePreview;
  function previewNo(no) {
    busy(true, '계약서를 불러오는 중…');
    api({ action: 'staffPreview', no: no }).then(function (r) {
      busy(false);
      if (!r.ok) { alert(r.message); return; }
      var desc = r.status === '확인대기' ? '고객이 입력하고 서명한 그대로입니다. 직인은 확정할 때 찍힙니다.'
        : '현재 상태: ' + r.status + ' · 고객이 입력할 칸은 「(고객 입력)」으로 보입니다.';
      showPreview((r.company || '(상호 없음)') + ' · ' + r.no, desc, r.docs);
    });
  }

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
          '<button class="btn wide" data-act="view" type="button">계약서 보기</button>' +
          '<div class="nav"><button class="btn danger" data-act="reject" type="button">반려</button>' +
          '<button class="btn primary" data-act="confirm" type="button">확정하고 계약서 보내기</button></div></div>';
      }).join('');
      $('recent').innerHTML = r.items.length ? r.items.map(function (x) {
        return '<div class="ritem"><div><b>' + L.esc(x.company) + '</b> <span class="muted">' + L.esc(x.name) + '</span>' +
          '<div class="muted small-t">' + L.esc(x.no) + ' · ' + L.esc(x.method) + ' · ' + L.esc((x.sentAt || '').slice(0, 16)) + '</div></div>' +
          '<span class="r-r"><button class="link" data-view="' + L.esc(x.no) + '" type="button">보기</button>' +
          '<span class="tag ' + (TAG[x.status] || '') + '">' + L.esc(x.status || '-') + '</span></span></div>';
      }).join('') : '<p class="muted">아직 계약이 없습니다.</p>';
    });
  }
  $('reload').onclick = loadList;
  $('recent').onclick = function (e) {
    var b = e.target.closest('button[data-view]');
    if (b) previewNo(b.dataset.view);
  };
  $('pend-list').onclick = function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var no = b.closest('.pitem').dataset.no;
    if (b.dataset.act === 'view') { previewNo(no); return; }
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
