// ===== core.js — 순수 로직 (구글 서비스 사용 안 함) =====

var KST_MS = 9 * 3600 * 1000;
var DAY_MS = 24 * 3600 * 1000;
var DOC_ORDER = ['기장계약서', 'CMS동의서', '용역계약서'];
var OPEN_STATUSES = ['발송대기', '열람'];
var DOC_NAMES_FALLBACK = { 기장계약서: '세무기장대리계약서', CMS동의서: 'CMS 출금동의서', 용역계약서: '용역계약서' };

function newContractNo(existing, rand) {
  for (var i = 0; i < 1000; i++) {
    var n = String(Math.floor(rand() * 1000000));
    while (n.length < 6) n = '0' + n;
    if (!existing.has(n)) return n;
  }
  throw new Error('계약번호를 만들 수 없습니다');
}

function newToken(randBytes) {
  var bytes = randBytes(32);
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var out = '';
  var bits = 0, acc = 0;
  for (var i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | (bytes[i] & 255);
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += chars[(acc >> bits) & 63];
    }
  }
  if (bits > 0) out += chars[(acc << (6 - bits)) & 63];
  return out;
}

// 시트 칸 값 → 글자. 구글시트가 「2027-01」을 날짜로 바꿔도 원래 모양으로 되돌린다 (한국시간 기준)
function cellText(v, field) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var d = new Date(v.getTime() + KST_MS);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    if (/월$/.test(String(field || ''))) return d.getUTCFullYear() + '년 ' + (d.getUTCMonth() + 1) + '월';
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }
  var s = v == null ? '' : String(v).trim();
  var m = /월$/.test(String(field || '')) && /^(\d{4})-(\d{1,2})$/.exec(s);
  return m ? m[1] + '년 ' + Number(m[2]) + '월' : s;
}

function normName(s) {
  return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
}

function last4(phone) {
  var d = String(phone == null ? '' : phone).replace(/\D/g, '');
  return d.slice(-4);
}

function maskAccount(acct) {
  var s = String(acct == null ? '' : acct);
  var total = s.replace(/\D/g, '').length;
  var seen = 0;
  return s.replace(/\d/g, function (ch) {
    seen++;
    return seen > total - 4 ? ch : '*';
  });
}

function expiryFor(method, now) {
  if (method === '대면') {
    var k = new Date(now.getTime() + KST_MS);
    var endKst = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 23, 59, 59);
    return new Date(endKst - KST_MS);
  }
  return new Date(now.getTime() + 7 * DAY_MS);
}

function isOpen(c, now) {
  if (!c || c.locked) return false;
  if (OPEN_STATUSES.indexOf(c.status) < 0) return false;
  return new Date(c.expiresAt).getTime() > now.getTime();
}

function findByNameAndLast4(list, name, l4, now) {
  var n = normName(name);
  return list.filter(function (c) {
    return c.method === '비대면' && isOpen(c, now) &&
      normName(c.name) === n && last4(c.phone) === String(l4);
  });
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fillTemplate(html, values, opts) {
  opts = opts || {};
  var raw = opts.raw || [], keep = opts.keep || [];
  return html.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (m, key) {
    if (keep.indexOf(key) >= 0) return m;
    if (!Object.prototype.hasOwnProperty.call(values, key)) {
      throw new Error('양식 칸 값이 없습니다: ' + key);
    }
    return raw.indexOf(key) >= 0 ? String(values[key]) : escapeHtml(values[key]);
  });
}

function fmtMoney(v) {
  var d = String(v == null ? '' : v).replace(/[^\d]/g, '');
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : String(v || '');
}

function fmtKst(d) {
  var k = new Date(d.getTime() + KST_MS);
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return k.getUTCFullYear() + '-' + p(k.getUTCMonth() + 1) + '-' + p(k.getUTCDate()) + ' ' +
    p(k.getUTCHours()) + ':' + p(k.getUTCMinutes()) + ':' + p(k.getUTCSeconds());
}

function kakaoMessage(c, url) {
  return [
    '[세무법인 위드택스] 전자계약 안내',
    '',
    c.company + ' 대표님, 안녕하세요.',
    '아래 링크에서 계약서를 확인하시고 서명해 주세요.',
    '',
    url,
    '',
    '링크가 열리지 않으면 sign.withtax.co.kr 에서 대표자 이름과 휴대폰 뒷자리로 들어오실 수 있습니다.',
  ].join('\n');
}
