/* app.js — 화면 흐름: 입장 → 문서 확인·입력 → 동의·서명 → 완료 */
(function () {
  var L = window.SignLib;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock') === '1';
  var store = (function () { try { return window.localStorage; } catch (e) { return {}; } })() || {};

  var CONSENT_LABELS = {
    contract: '세무기장대리계약서 내용을 확인했으며 이에 동의합니다.',
    cms: 'CMS 자동이체 출금에 동의합니다.',
    privacy: '개인정보 수집·이용(및 CMS 업체 제공)에 동의합니다.',
    service: '용역계약서 내용을 확인했으며 이에 동의합니다.',
  };

  var state = { token: params.get('t') || '', last4: '', ticket: '', selfTicket: '', view: null, step: 0, inputs: {}, pad: null };

  // ---------- 공통 ----------
  function show(id) {
    ['s-home', 's-self', 's-token', 's-lookup', 's-doc', 's-sign', 's-done', 's-msg'].forEach(function (s) { $(s).hidden = s !== id; });
    window.scrollTo(0, 0);
  }
  function busy(on, text) { $('loading').hidden = !on; $('loading-text').textContent = text || '처리 중입니다…'; }
  function message(title, text) { $('m-title').textContent = title; $('m-text').textContent = text; show('s-msg'); }
  function device() { return navigator.userAgent.slice(0, 300); }

  function api(body) {
    if (MOCK) return window.SignMock.call(body);
    if (!window.SIGN_ENDPOINT) return Promise.resolve({ ok: false, code: 'ERROR', message: '서버가 아직 연결되지 않았습니다.' });
    return fetch(window.SIGN_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body),
    }).then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, code: 'NETWORK', message: '인터넷 연결을 확인하고 다시 시도해 주세요.' }; });
  }

  var FINAL_CODES = { ALREADY_SIGNED: '이미 서명된 계약입니다', LOCKED: '잠긴 링크입니다', EXPIRED: '유효기간이 지났습니다', NOT_FOUND: '계약을 찾을 수 없습니다' };

  // ---------- 1. 입장 ----------
  function startToken() {
    show('s-token');
    if (params.get('f') === '1') { openToken(''); return; } // 대면 링크: 바로 열기 (서버가 다시 확인)
    $('t-last4').focus();
  }
  function openToken(l4) {
    if (L.deviceKeyBlocked(store, Date.now())) { $('t-err').textContent = '여러 번 틀려 10분 동안 입력이 제한됩니다.'; return; }
    busy(true, '계약서를 불러오는 중…');
    api({ action: 'open', token: state.token, last4: l4, device: device() }).then(function (r) {
      busy(false);
      if (r.ok) { L.clearFails(store); state.last4 = l4; begin(r.view); return; }
      if (r.code === 'WRONG_LAST4') { L.recordFail(store, Date.now()); $('t-err').textContent = r.message; show('s-token'); return; }
      message(FINAL_CODES[r.code] || '안내', r.message);
    });
  }
  $('t-go').onclick = function () {
    var v = $('t-last4').value.trim();
    if (!L.validLast4(v)) { $('t-err').textContent = '숫자 4자리를 입력해 주세요.'; return; }
    $('t-err').textContent = '';
    openToken(v);
  };
  $('t-last4').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('t-go').click(); });

  function lookup(no) {
    var name = $('l-name').value.trim(), l4 = $('l-last4').value.trim();
    if (!name) { $('l-err').textContent = '대표자 이름을 입력해 주세요.'; return; }
    if (!L.validLast4(l4)) { $('l-err').textContent = '휴대폰 뒷자리 숫자 4자리를 입력해 주세요.'; return; }
    if (L.deviceKeyBlocked(store, Date.now())) { $('l-err').textContent = '여러 번 틀려 10분 동안 입력이 제한됩니다.'; return; }
    $('l-err').textContent = '';
    busy(true, '계약서를 찾는 중…');
    api({ action: 'lookup', name: name, last4: l4, no: no || '', device: device() }).then(function (r) {
      busy(false);
      if (r.ok && r.choices) {
        var box = $('l-choices'); box.innerHTML = '<p class="lead">계약을 선택해 주세요.</p>'; box.hidden = false;
        r.choices.forEach(function (c) {
          var b = document.createElement('button'); b.className = 'btn'; b.textContent = c.company;
          b.onclick = function () { lookup(c.no); }; box.appendChild(b);
        });
        return;
      }
      if (r.ok) { L.clearFails(store); state.ticket = r.ticket; begin(r.view); return; }
      if (r.code === 'NOT_FOUND') L.recordFail(store, Date.now());
      $('l-err').textContent = r.message;
    });
  }
  $('l-go').onclick = function () { lookup(''); };
  $('l-last4').addEventListener('keydown', function (e) { if (e.key === 'Enter') lookup(''); });

  // ---------- 0. 첫 화면 · 고객 직접 작성 ----------
  $('h-self').onclick = function () { show('s-self'); };
  $('h-find').onclick = function () { show('s-lookup'); $('l-name').focus(); };
  $('l-back').onclick = function () { show('s-home'); };
  $('sf-back').onclick = function () { show('s-home'); };
  $('sf-go').onclick = function () {
    var values = {}, missing = [];
    Array.prototype.forEach.call(document.querySelectorAll('#s-self [data-sv]'), function (i) {
      values[i.dataset.sv] = i.value.trim();
      var empty = !values[i.dataset.sv];
      i.classList.toggle('bad', empty);
      if (empty) missing.push(i.parentNode.firstChild.textContent.trim());
    });
    var docs = Array.prototype.filter.call(document.querySelectorAll('input[name=sdoc]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
    var scope = Array.prototype.filter.call(document.querySelectorAll('input[name=scope]'), function (c) { return c.checked; }).map(function (c) { return c.value; });
    if (!docs.length) { $('sf-err').textContent = '작성할 문서를 1개 이상 골라 주세요.'; return; }
    if (missing.length) { $('sf-err').textContent = '빈 칸을 채워 주세요: ' + missing.join(', '); return; }
    if (docs.indexOf('기장계약서') >= 0 && !scope.length) { $('sf-err').textContent = '맡길 업무를 1개 이상 골라 주세요.'; return; }
    values['업무범위'] = L.scopeText(scope);
    $('sf-err').textContent = '';
    busy(true, '계약서를 준비하는 중…');
    api({ action: 'selfStart', docs: docs, values: values, device: device() }).then(function (r) {
      busy(false);
      if (!r.ok) { $('sf-err').textContent = r.message; return; }
      state.selfTicket = r.selfTicket;
      begin(r.view);
    });
  };

  // ---------- 2. 문서 ----------
  function begin(view) {
    state.view = view;
    state.step = 0;
    var p = view.prefill || {};
    Object.keys(p).forEach(function (k) { if (p[k] && state.inputs[k] == null) state.inputs[k] = p[k]; });
    renderDoc();
  }
  function stepsHtml(active) {
    var names = state.view.docs.map(function (d) { return d.name; }).concat(['동의 및 서명']);
    var bar = names.map(function (n, i) { return '<i class="' + (i === active ? 'on' : i < active ? 'done' : '') + '"></i>'; }).join('');
    return '<div class="bar" aria-hidden="true">' + bar + '</div>' +
      '<p class="now"><b>' + L.esc(names[active]) + '</b><span>' + (active + 1) + ' / ' + names.length + ' 단계</span></p>';
  }

  // 甲·乙 표를 두 개의 카드로 (폰에서 「상호」가 누구 것인지 헷갈리지 않게). 입력칸은 그대로 옮김
  function partyCards(root) {
    Array.prototype.forEach.call(root.querySelectorAll('table.doc-parties'), function (t) {
      var rows = t.querySelectorAll('tr');
      if (rows.length < 2) return;
      var heads = rows[0].querySelectorAll('th');
      var wrap = document.createElement('div'); wrap.className = 'parties';
      [0, 1].forEach(function (side) {
        var card = document.createElement('div'); card.className = 'party';
        var h = document.createElement('div'); h.className = 'party-h';
        h.textContent = heads[side] ? heads[side].textContent : '';
        var dl = document.createElement('dl');
        for (var r = 1; r < rows.length; r++) {
          var cells = rows[r].querySelectorAll('td');
          var label = cells[side * 2], val = cells[side * 2 + 1];
          if (!label || !val) continue;
          var dt = document.createElement('dt'); dt.textContent = label.textContent;
          var dd = document.createElement('dd');
          while (val.firstChild) dd.appendChild(val.firstChild);
          dl.appendChild(dt); dl.appendChild(dd);
        }
        card.appendChild(h); card.appendChild(dl); wrap.appendChild(card);
      });
      t.parentNode.replaceChild(wrap, t);
    });
  }
  function renderDoc() {
    var d = state.view.docs[state.step];
    $('steps').innerHTML = stepsHtml(state.step);
    $('doc-body').innerHTML = L.fieldInputHtml(d.html, d.customerFields, state.inputs);
    partyCards($('doc-body'));
    $('doc-hint').hidden = !$('doc-body').querySelector('input.fill');
    $('d-err').textContent = '';
    $('d-prev').hidden = state.step === 0;
    $('d-next').textContent = state.step === state.view.docs.length - 1 ? '동의하고 서명하기' : '다음 문서 보기';
    Array.prototype.forEach.call($('doc-body').querySelectorAll('input.fill'), function (inp) {
      inp.addEventListener('input', function () {
        state.inputs[inp.dataset.field] = inp.value;
        inp.classList.remove('bad');
        Array.prototype.forEach.call($('doc-body').querySelectorAll('[data-mirror="' + inp.dataset.field + '"]'),
          function (m) { m.textContent = inp.value; });
      });
    });
    show('s-doc');
  }
  $('d-prev').onclick = function () { if (state.step > 0) { state.step--; renderDoc(); } };
  $('d-next').onclick = function () {
    var d = state.view.docs[state.step];
    var missing = L.validateInputs(d.customerFields, state.inputs);
    if (missing.length) {
      $('d-err').textContent = '입력하지 않은 칸이 있습니다: ' + missing.map(function (f) { return L.LABELS[f] || f; }).join(', ');
      missing.forEach(function (f) { var el = $('doc-body').querySelector('[data-field="' + f + '"]'); if (el) el.classList.add('bad'); });
      var first = $('doc-body').querySelector('input.bad'); if (first) first.focus();
      return;
    }
    if (state.step < state.view.docs.length - 1) { state.step++; renderDoc(); } else renderSign();
  };

  // ---------- 3. 동의·서명 ----------
  function consentKeys() {
    var keys = [];
    state.view.docs.forEach(function (d) { (d.consents || []).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
    if (state.view.privacyHtml && keys.indexOf('privacy') < 0) keys.push('privacy');
    return keys;
  }
  function renderSign() {
    $('steps2').innerHTML = stepsHtml(state.view.docs.length);
    var box = $('consents');
    if (!box.dataset.built) {
      box.innerHTML = consentKeys().map(function (k) {
        return '<label><input type="checkbox" data-consent="' + k + '"><span>' + L.esc(CONSENT_LABELS[k] || k) + '</span></label>';
      }).join('');
      box.dataset.built = '1';
      var all = $('agree-all'), boxes = box.querySelectorAll('input');
      var sync = function () {
        all.checked = Array.prototype.every.call(boxes, function (c) { return c.checked; });
        Array.prototype.forEach.call(boxes, function (c) { if (c.checked) c.parentNode.classList.remove('bad'); });
      };
      all.onchange = function () {
        Array.prototype.forEach.call(boxes, function (c) { c.checked = all.checked; });
        sync();
      };
      Array.prototype.forEach.call(boxes, function (c) { c.onchange = sync; });
      $('privacy-body').innerHTML = state.view.privacyHtml || '';
    }
    $('s-err').textContent = '';
    var need = needsReview();
    $('pend-note').hidden = !need;
    $('email-opt').textContent = need ? '(필수)' : '(선택)';
    show('s-sign');
    if (!state.pad) state.pad = window.SignaturePad.createPad($('sig'), function () {
      $('s-err').textContent = '';
      $('sig-hint').hidden = state.pad && state.pad.strokes().length > 0;
    });
    else state.pad.resize();
  }
  // 고객이 직접 작성했거나 보수를 바꾸면 담당자 확인 후 확정 → 이메일 필요
  function needsReview() {
    var before = String((state.view.prefill || {})['월보수'] || '').replace(/\D/g, '');
    var now = String(state.inputs['월보수'] == null ? before : state.inputs['월보수']).replace(/\D/g, '');
    return !!state.view.self || (now !== before);
  }
  $('sig-clear').onclick = function () { state.pad.clear(); };
  $('s-prev').onclick = function () { state.step = state.view.docs.length - 1; renderDoc(); };
  $('s-go').onclick = function () {
    var consents = {}, missing = [];
    Array.prototype.forEach.call($('consents').querySelectorAll('input'), function (c) {
      consents[c.dataset.consent] = c.checked;
      c.parentNode.classList.toggle('bad', !c.checked);
      if (!c.checked) missing.push(c);
    });
    if (missing.length) { $('s-err').textContent = '모든 동의 항목에 체크해 주세요.'; return; }
    if (L.isSignatureEmpty(state.pad.strokes())) { $('s-err').textContent = '서명을 해 주세요.'; return; }
    if (needsReview() && !$('email').value.trim()) { $('s-err').textContent = '확정된 계약서를 받으실 이메일을 적어 주세요.'; $('email').focus(); return; }
    state.consents = consents;
    $('confirm').hidden = false;
    $('c-yes').focus();
  };
  $('c-no').onclick = function () { $('confirm').hidden = true; };
  $('c-yes').onclick = function () {
    $('confirm').hidden = true;
    if (!state.consents) return;
    busy(true, '서명한 계약서를 만들고 있습니다… (10초 정도 걸릴 수 있어요)');
    var body = {
      action: 'submit', inputs: state.inputs, consents: state.consents,
      signaturePng: state.pad.toDataURL(), email: $('email').value.trim(), device: device(),
    };
    if (state.selfTicket) body.selfTicket = state.selfTicket;
    else if (state.ticket) body.ticket = state.ticket; else { body.token = state.token; body.last4 = state.last4; }
    api(body).then(function (r) {
      busy(false);
      if (r.ok) { renderDone(r); return; }
      if (r.code === 'INVALID_EMAIL' || r.code === 'EMAIL_REQUIRED' || r.code === 'FIELD_REQUIRED' || r.code === 'CONSENT_REQUIRED' || r.code === 'SIGNATURE_REQUIRED' || r.code === 'NETWORK' || r.code === 'ERROR') {
        $('s-err').textContent = r.message; return;
      }
      message(FINAL_CODES[r.code] || '안내', r.message);
    });
  };

  // ---------- 4. 완료 ----------
  function renderDone(r) {
    if (r.pending) {
      $('done-title').textContent = '서명이 접수되었습니다';
      $('done-text').textContent = '담당자가 내용을 확인한 뒤 계약을 확정하고, 확정된 계약서(PDF)를 이메일로 보내 드립니다.';
      $('downloads').innerHTML = '';
      show('s-done');
      return;
    }
    var names = {};
    state.view.docs.forEach(function (d) { names[d.id] = d.name; });
    var box = $('downloads'); box.innerHTML = '';
    r.files.forEach(function (f) {
      var b = document.createElement('button'); b.className = 'btn';
      b.textContent = (names[f.doc] || f.doc) + ' 내려받기';
      b.onclick = function () { download(r.downloadToken, f.doc, b); };
      box.appendChild(b);
    });
    show('s-done');
  }
  function download(dl, doc, btn) {
    btn.disabled = true;
    api({ action: 'download', downloadToken: dl, doc: doc }).then(function (r) {
      btn.disabled = false;
      if (!r.ok) { alert(r.message); return; }
      var bin = atob(r.base64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      var a = document.createElement('a'); a.href = url; a.download = r.filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    });
  }

  // ---------- 시작 ----------
  function start() { if (state.token) startToken(); else show('s-home'); }
  if (MOCK) {
    // 로컬 미리보기 전용 (tools/mock.js 는 공개 사이트에 올라가지 않음)
    var sc = document.createElement('script');
    sc.src = '../tools/mock.js';
    sc.onload = start;
    sc.onerror = function () { message('안내', '미리보기 모드는 사무실 PC에서만 열 수 있습니다.'); };
    document.body.appendChild(sc);
  } else start();
})();
