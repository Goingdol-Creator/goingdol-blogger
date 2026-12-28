/**
 * 작성요청.md에 넣는 결과물 규격 문구.
 * ChatGPT 프로젝트에 넣는 docs/GPT_통합지침.md, docs/제작기_연동규칙.txt와 같은 내용이어야 한다.
 * 규격을 바꾸면 두 문서도 함께 고친다(tests/docs.test.ts가 어긋남을 잡아낸다).
 */

export const PLACEHOLDER_SPEC_MD = `### 사진 자리표시자

본문에서 사진이 들어갈 자리는 아래 세 가지 형식만 사용합니다. 한 자리표시자는 한 줄을 단독으로 차지합니다.

| 용도 | 형식 | 예 |
|---|---|---|
| 한 장 | \`[사진 N 삽입]\` | \`[사진 23 삽입]\` |
| 슬라이드(2장 이상) | \`[사진 A, B, C 슬라이드로 삽입]\` | \`[사진 2, 1, 5 슬라이드로 삽입]\` |
| 나란히(2장 이상) | \`[사진 A, B 나란히 삽입]\` | \`[사진 7, 8 나란히 삽입]\` |

- N은 사진 파일명 끝의 번호입니다. 앞자리 0은 빼고 씁니다(\`린온베이크_014.jpg\` → 14).
- 번호를 새로 매기거나 바꾸지 않습니다. 받은 목록에 없는 번호는 쓰지 않습니다.
- 같은 사진을 두 번 넣지 않습니다. 쓰지 않는 사진이 있어도 괜찮습니다.
- guide/ 폴더의 자료는 사진 번호에 포함하지 않으며 본문에 삽입하지 않습니다.`;

export const METADATA_EXAMPLE = {
  schemaVersion: 1,
  packageType: 'going-studio-result',
  projectId: '(request.json의 projectId 그대로)',
  requestId: '(request.json의 requestId 그대로)',
  projectName: '린온베이크',
  titleCandidates: ['제목 후보 1', '제목 후보 2', '제목 후보 3'],
  recommendedTitleIndex: 0,
  category: '맛집',
  tagSets: [
    ['린온베이크', '서울숲브런치카페', '소금빵'],
    ['서울숲맛집', '성수동카페', '린온베이크'],
    ['브런치데이트', '빵지순례', '혼밥'],
  ],
  photoNumbersUsed: [1, 2, 14, 31],
  verificationNotes: ['메뉴 가격 확인', '타인 얼굴 모자이크 권장'],
  sourceUrls: [],
  campaignChecklist: [
    { label: '필수 키워드 제목 사용', status: 'pass', note: '' },
    { label: '공정위 이미지 삽입', status: 'manual', note: '발행 시 직접 삽입' },
  ],
  thumbnailSuggestion: {
    photoNumber: 14,
    titleLines: ['빵부터 소시지까지', '한곳에서 즐기는', '브런치카페'],
    accentText: '린온베이크',
  },
};

export const RESULT_SPEC_MD = `### 결과 파일

결과 파일은 바로 만들지 않습니다. 먼저 대화창에서 본문 초안을 함께 다듬습니다.

- 다듬는 동안에는 본문 이야기만 합니다. 제목, 태그, 주제, 확인 사항은 적지 않습니다.
- 고쳐 달라고 한 부분만 바꿔서 보여 줍니다.

사용자가 "확정"이라고 하면 아래 두 파일을 \`{게시글이름}_작성완료.zip\` 하나로 묶어 다운로드 링크로 반환합니다.

\`\`\`text
{게시글이름}_작성완료.zip
├── blog.html
└── metadata.json
\`\`\`

- \`blog.html\` — 본문 HTML. 기존 고잉돌 블로그 작성 지침의 서식을 그대로 따릅니다. 이미지 태그는 넣지 않고 사진 자리표시자만 넣습니다. 스크립트, iframe, 외부 리소스는 넣지 않습니다.
- \`metadata.json\` — 제목 후보, 태그 후보, 주제, 확인 사항, 썸네일 추천을 담습니다.
- 두 파일은 ZIP 최상위에 두고, 사진은 ZIP에 넣지 않습니다. 모든 파일은 UTF-8입니다.
- ZIP을 만들 수 없으면 두 파일을 각각 첨부하고, 파일 첨부도 안 되면 각각 코드 블록으로 출력합니다.
- "확정" 뒤에는 대화창에도 제목 후보, 태그, 확인 사항을 함께 보여 줍니다.

${PLACEHOLDER_SPEC_MD}

### metadata.json

\`\`\`json
${JSON.stringify(METADATA_EXAMPLE, null, 2)}
\`\`\`

- 유효한 표준 JSON이어야 합니다(주석, 끝 쉼표 금지).
- 필수: \`schemaVersion\`(1), \`packageType\`("going-studio-result"), \`projectId\`, \`requestId\`, \`titleCandidates\`, \`tagSets\`.
- \`projectId\`와 \`requestId\`는 request.json의 값을 글자 그대로 옮깁니다. 글을 다시 써서 반환할 때도 같은 값을 유지합니다.
- \`titleCandidates\`는 3개를 권장합니다. 부족하면 빈 문자열로 채우지 않습니다. \`recommendedTitleIndex\`는 0부터 시작하며 추천이 없으면 null입니다.
- \`tagSets\`는 태그 후보 3세트입니다. 각 세트는 # 없는 문자열 배열이며, #과 공백을 붙여 이었을 때 100자를 넘지 않습니다. 첫 번째가 추천입니다.
- \`photoNumbersUsed\`는 blog.html의 자리표시자에 실제로 쓴 번호와 정확히 일치해야 합니다.
- \`verificationNotes\`와 \`sourceUrls\`: 발행 전 확인할 사항과 참고한 출처는 본문이 아니라 여기에 적습니다.
- \`campaignChecklist\`의 \`status\`는 pass / fail / manual / unknown 중 하나입니다. 공정위 문구 이미지나 지도처럼 발행할 때 직접 넣어야 하는 항목은 pass가 아니라 manual로 적습니다. 체험단 글이 아니면 빈 배열입니다.
- \`thumbnailSuggestion\`은 추천일 뿐이며 생략하거나 null로 둘 수 있습니다. \`titleLines\`는 흰색 제목(줄 단위), \`accentText\`는 분홍색 강조 문구입니다.`;
