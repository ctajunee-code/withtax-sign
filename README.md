# 위드택스 전자계약 (sign.withtax.co.kr)

세무법인 위드택스가 한국인 사업자 고객과 **기장계약서 / CMS 출금동의서 / (나중에) 용역계약서**를 전자로 작성·서명·보관하는 시스템.

- 고객 화면: `web/` → GitHub Pages(`ctajunee-code/withtax-sign`) → https://sign.withtax.co.kr
- 서버: `backend/*.js` → 빌드해서 `dist/Code.gs` 한 파일 → 구글시트 「전자계약 관리」의 Apps Script
- 설계: `docs/superpowers/specs/2026-12-18-전자계약-design.md`

## 개발
```bash
npm test          # 테스트 (Node 20+)
npm run build     # dist/Code.gs, dist/admin_dialog.html 생성
python -m http.server 8765   # 그리고 http://localhost:8765/web/index.html?mock=1&t=demo (뒷자리 2222)
```
`web/` 이외 폴더는 공개 사이트에 올라가지 않는다(`.github/workflows/pages.yml`).

---

## 처음 배포 (직원 PC에서 ctajunee 구글 계정으로)

### 1. 시트와 스크립트 만들기
1. 구글 드라이브에서 새 구글시트 → 이름 **전자계약 관리**
2. 메뉴 **확장 프로그램 → Apps Script**
3. 왼쪽 `Code.gs` 내용을 모두 지우고 `dist/Code.gs` 내용을 붙여넣기
4. 왼쪽 **+ → HTML** → 이름 `admin_dialog` → `dist/admin_dialog.html` 내용 붙여넣기
5. 저장(Ctrl+S), 프로젝트 이름 `withtax-sign`
6. (권장) 톱니(프로젝트 설정) → 시간대 **(GMT+09:00) 서울**

### 2. 시트 준비
1. 편집기 위쪽 함수 선택에서 `setupSheets` → ▶ 실행 → 권한 승인(고급 → 이동 → 허용)
2. 시트를 새로고침하면 메뉴 **전자계약**이 생김
3. 메뉴 **전자계약 → 기본 양식 넣기 / 업데이트**

### 3. 「설정」 탭 채우기
| 키 | 값 |
|---|---|
| pdfFolderId | 서명된 PDF를 모을 드라이브 폴더 ID (폴더 주소 `.../folders/여기`) |
| sealFileId | 직인 PNG(배경 투명) 파일 ID (파일 주소 `.../d/여기/view`) |
| notifyEmails | 완료·잠김 알림 받을 메일 (쉼표로 여러 개) |
| validDays | 7 |
| CMS업체 | 예: 효성CMS |

### 4. 웹앱 배포
1. Apps Script 오른쪽 위 **배포 → 새 배포 → 유형: 웹 앱**
2. 실행 사용자 **나**, 액세스 권한 **모든 사용자** → 배포
3. 웹 앱 URL(`https://script.google.com/macros/s/…/exec`)을 `web/config.js` 에 넣고 GitHub에 올림(Claude에게 URL만 주면 됨)

### 코드 고친 뒤
`npm run build` → `dist/Code.gs` 다시 붙여넣기 → **배포 → 배포 관리 → 연필 → 버전: 새 버전 → 배포** (URL 그대로).
양식 문구를 고쳤으면 메뉴 **기본 양식 넣기 / 업데이트**도 한 번. 이미 보낸 링크는 보낼 때의 내용 그대로 유지된다.

---

## 직원 사용법
1. 「계약목록」에 한 줄 입력: 받을 문서 체크(기장계약서/CMS동의서/용역계약서), 상호, 사업자번호, 대표자, 휴대폰, 월보수, 기장개시월, 업무범위, 작성방식(비대면/대면), 담당직원
2. 그 행을 클릭 → 메뉴 **전자계약 → 계약 링크 만들기**
3. 창에서
   - 비대면: **안내문 복사** → 카카오톡에 붙여넣기 (7일 유효)
   - 대면: 고객 폰으로 **QR** 찍기, 또는 태블릿·노트북에서 **이 기기에서 바로 열기** (당일 자정까지)
4. 고객이 서명하면 상태가 **서명완료**로 바뀌고, PDF 링크·확인값이 시트에, 알림 메일이 옴
5. 만료·잠김·내용 수정이 필요하면 행 선택 → **다시 보내기** (이전 링크는 못 씀)

고객이 주소창으로 들어올 때: **sign.withtax.co.kr** → 대표자 이름 + 휴대폰 뒷자리.

## 확인이 필요한 것
- 개인정보 동의 문구(`templates/개인정보동의_v1.html`)와 CMS 출금동의서(`templates/CMS동의서_v1.html`)는 **초안**. 문구 확정 필요.
- CMS 업체가 전자서명 출금동의를 인정하는지 확인. 인정 안 되면 「계약목록」에서 CMS동의서를 체크하지 않으면 된다.
- 「별첨 보수표」 파일이 있으면 양식에 붙일 수 있음.
- 용역계약서 양식 파일을 받으면 `templates/용역계약서_v1.html` 추가 후 빌드.
