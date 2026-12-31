// 테스트용 가짜 구글 서비스. 실제 API 중 이 프로젝트가 쓰는 부분만.
import crypto from 'node:crypto';

export function fakeSpreadsheet(tabs = {}) {
  const sheets = {};
  function makeSheet(name, data) {
    const formats = {}; // '행,열' → 표시 형식
    // 실제 시트처럼: 「040274」는 숫자 40274가 된다. 칸이 텍스트('@')이거나 '로 시작하면 글자 그대로
    const typed = (v, r, c) => {
      if (typeof v !== 'string') return v;
      if (v[0] === "'") return v.slice(1);
      return /^0\d+$/.test(v) && formats[r + ',' + c] !== '@' ? Number(v) : v;
    };
    const s = {
      name, data,
      insertedCheckboxes: [],
      getName: () => name,
      getLastRow: () => s.data.length,
      getLastColumn: () => Math.max(0, ...s.data.map((r) => r.length)),
      getDataRange: () => ({ getValues: () => s.data.map((r) => r.slice()) }),
      getRange: (r, c, h = 1, w = 1) => ({
        getValues: () => Array.from({ length: h }, (_, i) =>
          Array.from({ length: w }, (_, j) => ((s.data[r - 1 + i] || [])[c - 1 + j] ?? ''))),
        setValues: (vals) => vals.forEach((row, i) => row.forEach((v, j) => {
          while (s.data.length < r + i) s.data.push([]);
          s.data[r - 1 + i][c - 1 + j] = typed(v, r + i, c + j);
        })),
        setValue: (v) => { while (s.data.length < r) s.data.push([]); s.data[r - 1][c - 1] = typed(v, r, c); },
        setNumberFormat: (f) => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) formats[(r + i) + ',' + (c + j)] = f; },
        insertCheckboxes: () => { s.insertedCheckboxes.push([r, c, h, w]); },
      }),
      appendRow: (row) => { s.data.push(row.map((v, j) => typed(v, s.data.length + 1, j + 1))); },
      deleteRow: (r) => { s.data.splice(r - 1, 1); },
      setFrozenRows: () => {},
      hideColumns: () => {},
    };
    return s;
  }
  for (const [n, d] of Object.entries(tabs)) sheets[n] = makeSheet(n, d);
  const ss = {
    sheets,
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = makeSheet(n, [])),
  };
  const api = { getActiveSpreadsheet: () => ss, ss, flushes: 0 };
  api.flush = () => { api.flushes++; };
  return api;
}

export function fakeUtilities() {
  return {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, data) => {
      const buf = crypto.createHash('sha256').update(Buffer.from(typeof data === 'string' ? Buffer.from(data, 'utf8') : data)).digest();
      return Array.from(buf).map((b) => (b > 127 ? b - 256 : b)); // Apps Script는 부호 있는 바이트
    },
    getUuid: () => crypto.randomUUID(),
    base64Encode: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString('base64'),
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')).map((b) => (b > 127 ? b - 256 : b)),
    newBlob: (data, mime, name) => fakeBlob(typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data.map((b) => b & 255)), mime, name),
    formatDate: () => { throw new Error('use fmtKst'); },
  };
}

export function fakeBlob(buf, mime, name) {
  const b = {
    buf, mime, name,
    getBytes: () => Array.from(b.buf).map((x) => (x > 127 ? x - 256 : x)),
    getDataAsString: () => b.buf.toString('utf8'),
    getContentType: () => b.mime,
    getName: () => b.name,
    setName: (n) => { b.name = n; return b; },
    // 가짜 PDF 변환: 'PDF:' 접두사 + 원본 HTML
    getAs: (m) => fakeBlob(Buffer.concat([Buffer.from('PDF:'), b.buf]), m, b.name),
  };
  return b;
}

export function fakeCache() {
  const store = new Map();
  const cache = {
    store,
    get: (k) => (store.has(k) ? store.get(k) : null),
    put: (k, v) => { store.set(k, String(v)); },
    remove: (k) => { store.delete(k); },
  };
  return { getScriptCache: () => cache, cache };
}

export function fakeMail() {
  const sent = [];
  return { sent, sendEmail: (o) => { sent.push(o); } };
}

export function fakeLock() {
  return { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) };
}

export function fakeDrive() {
  const folders = {};
  let seq = 0;
  function makeFolder(id, name) {
    const f = {
      id, name, files: [], children: {},
      getId: () => id,
      getFoldersByName: (n) => {
        const list = f.children[n] ? [f.children[n]] : [];
        let i = 0;
        return { hasNext: () => i < list.length, next: () => list[i++] };
      },
      createFolder: (n) => { const c = makeFolder('F' + ++seq, n); f.children[n] = c; folders[c.id] = c; return c; },
      createFile: (blob) => {
        const file = { id: 'D' + ++seq, blob, trashed: false, setTrashed: (v) => { file.trashed = v; }, getId: () => file.id, getUrl: () => 'https://drive/' + file.id, getName: () => blob.getName(), getBlob: () => blob };
        f.files.push(file); files[file.id] = file; return file;
      },
    };
    return f;
  }
  const files = {};
  folders.ROOT = makeFolder('ROOT', '전자계약');
  return {
    folders, files,
    getFolderById: (id) => { if (!folders[id]) throw new Error('no folder ' + id); return folders[id]; },
    getFileById: (id) => { if (!files[id]) throw new Error('no file ' + id); return files[id]; },
  };
}

export function fakeProps() {
  const store = new Map();
  const p = {
    store,
    getProperty: (k) => (store.has(k) ? store.get(k) : null),
    setProperty: (k, v) => { store.set(k, String(v)); return p; },
    deleteProperty: (k) => { store.delete(k); return p; },
    getProperties: () => Object.fromEntries(store),
  };
  return { getScriptProperties: () => p, props: p };
}

export function fakeContent() {
  return {
    MimeType: { JSON: 'json' },
    createTextOutput: (s) => ({ body: s, setMimeType() { return this; }, getContent() { return s; } }),
  };
}
