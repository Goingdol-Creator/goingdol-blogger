# Goingdol Blogger

네이버 블로그 ‘고잉고잉 고잉돌’ 제작기. 사진 정리 → ChatGPT 전달 → 결과 수신 → 썸네일 → 발행 준비를 하나의 웹앱으로 묶는다.

로그인은 Supabase(Goingdol-todo와 같은 프로젝트)를 쓴다.

사진과 메모는 브라우저 안(IndexedDB)에만 저장되며 외부로 전송하지 않는다.

## 진행 상황

- [x] Phase A — 사진 관리, 번호 고정, GPT 작성 요청 ZIP, 발행용 사진 ZIP
- [x] Phase 0 — ChatGPT(랩탑 웹)가 ZIP 안의 사진 48장을 모두 읽고 결과 ZIP을 규격대로 반환함. iPad 첨부·저장은 미확인
- [x] Phase B — 결과 ZIP 불러오기, 본문 정화·미리보기, 제목·태그 편집과 복사, 사진 번호 검사
- [ ] 네이버 붙여넣기 실기기 확인
- [x] Phase C — 썸네일 (기존 썸네일 3장을 재서 만든 템플릿, 줄마다 색·크기 선택, 사용자 확정 후 PNG)
- [x] Phase D(화면) — 발행 준비 탭
- [x] GitHub Pages 배포

## 명령

```bash
npm install
npm run dev            # PC에서 개발 (http://localhost:5173)
npm run dev:host       # 같은 와이파이의 iPad·갤럭시에서 접속할 주소를 함께 보여 준다
npm test               # 번호·파일명·요청 규격·ZIP 테스트
npm run build          # 타입 검사 후 dist/ 에 빌드
npm run make:test-zip  # phase0-test/ 에 검증용 ZIP 48장 + 정답표 생성 (macOS)
```

## ChatGPT 프로젝트 지침

ChatGPT ‘고잉돌 블로그’ 프로젝트에 두 가지를 넣는다.
두 파일은 저장소에 올리지 않고 이 컴퓨터에만 둔다.

1. 프로젝트 지침 칸: `docs/GPT_통합지침.md` 전체 (기존 지침을 대체, 8,000자 이내)
2. 프로젝트 소스(파일): `docs/제작기_연동규칙.txt`

결과물 규격을 바꿀 때는 `src/features/gpt-handoff/spec-text.ts`와
위 두 문서를 함께 고친다. `npm test`가 서로 어긋난 곳을 알려 준다.

## 구조

```text
src/
  features/
    projects/      작업 목록, 작업 상세(단계 탭)
    photos/        사진 가져오기, 번호·파일명, 형식 판별, 변환
    gpt-handoff/   작성요청.md, request.json, ZIP 생성, 규격 문구
    draft-import/  결과 ZIP 검사, metadata.json 검증, 본문 정화, 본문·제목·태그 화면
    thumbnail/     썸네일 템플릿과 그리기, 사진·문구 편집 화면
    publish/       발행 준비 화면
    shared/
  services/        IndexedDB 저장, ZIP, 요청/결과 규격, 클립보드
  types/
scripts/           Phase 0 테스트 ZIP 생성
tests/
docs/
```
