// backend/*.js 를 하나의 vm 컨텍스트에 싣고 전역(함수들)을 돌려준다.
// Apps Script 처럼 모든 파일이 같은 전역을 공유한다.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadBackend(files, globals = {}) {
  const ctx = vm.createContext({ console, Date, Math, JSON, ...globals });
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, 'backend', f), 'utf8');
    vm.runInContext(src, ctx, { filename: f });
  }
  return ctx;
}

export const ROOT = root;

export const plain = (x) => JSON.parse(JSON.stringify(x));
