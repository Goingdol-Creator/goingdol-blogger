import type { MemoMode, PostType, RequestManifest, RequestMemo } from '../../types';
import { missingNumbers } from '../photos/naming';
import { postTypeInfo } from '../../services/post-type';
import { RESULT_SPEC_MD } from './spec-text';

const MODE_LABEL: Record<MemoMode, string> = {
  'in-app': '제작기에서 입력(이 파일에 모두 담김)',
  'in-chat': '대화에서 직접 전달',
  mixed: '혼용(이 파일의 메모 + 대화에서 추가 전달)',
};

const START_TEXT: Record<MemoMode, string> = {
  'in-app':
    '**바로 작성 시작** — 사진 수와 누락 번호를 확인한 뒤, 첨부 자료와 아래 메모를 토대로 본문 초안을 대화창에 써 주세요.',
  'in-chat':
    '**대기** — 추가 메모를 대화에서 전달할 예정입니다. 사진 수와 누락 번호 확인 결과만 알려 주고, 작성 지시가 올 때까지 기다려 주세요.',
  mixed:
    '**대기** — 아래 메모에 더해 대화에서 추가 메모를 전달할 예정입니다. 사진 수와 누락 번호 확인 결과만 알려 주고, 작성 지시가 올 때까지 기다려 주세요.',
};

/** 글 주제에 따라 GPT가 알아서 찾아 쓸 정보. 없는 주제는 메모에 적은 것만 쓴다. */
const RESEARCH: Partial<Record<PostType, { title: string; items: string; identify: string }>> = {
  store: {
    title: '가게 정보 조사',
    items: '주소, 영업시간, 휴무일, 주차, 대표 메뉴 가격',
    identify: '가게 이름과 지점은 메모, 대화, 사진으로 확인합니다. 어느 지점인지 확실하지 않으면 먼저 물어봅니다.',
  },
  place: {
    title: '장소 정보 조사',
    items: '위치, 운영 시간, 휴무일, 이용 요금, 주차, 가는 방법',
    identify: '장소 이름과 지점은 메모, 대화, 사진으로 확인합니다. 어느 곳인지 확실하지 않으면 먼저 물어봅니다.',
  },
  culture: {
    title: '행사 정보 조사',
    items: '기간, 위치, 운영 시간',
    identify: '전시·공연·행사의 이름과 장소는 메모, 대화, 사진으로 확인합니다. 어느 행사인지 확실하지 않으면 먼저 물어봅니다.',
  },
};

export function numberRanges(numbers: number[]): string {
  if (numbers.length === 0) return '없음';
  const sorted = [...numbers].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const n of sorted.slice(1)) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}~${prev}`);
    start = prev = n;
  }
  parts.push(start === prev ? `${start}` : `${start}~${prev}`);
  return parts.join(', ');
}

export function buildRequestMd(manifest: RequestManifest, memo: RequestMemo): string {
  const numbers = manifest.photos.map((p) => p.number);
  const missing = missingNumbers(numbers);
  const lines: string[] = [];

  lines.push(`# 고잉돌 블로그 작성 요청 — ${manifest.projectName}`, '');
  lines.push(
    '이 파일은 고잉돌 블로그 제작기(Goingdol Blogger)의 작성 요청입니다. 기존 고잉돌 블로그 프로젝트의 작성 지침과 예시 글을 우선 적용해 주세요. 모든 사진을 확인하고, 파일명 끝의 번호를 본문의 사진 자리표시자와 연결해 주세요. 작성이 끝나면 아래 결과물 규격대로 결과 ZIP을 반환해 주세요.',
    '',
  );

  lines.push('## 작업 정보', '');
  lines.push(`- projectId: \`${manifest.projectId}\``);
  lines.push(`- requestId: \`${manifest.requestId}\``);
  lines.push(`- 사진: ${manifest.photoCount}장 (번호 ${numberRanges(numbers)})`);
  if (missing.length > 0) {
    lines.push(`- 처음부터 없는 번호: ${numberRanges(missing)} — 사용자가 제외한 사진이므로 누락이 아닙니다.`);
  }
  if (manifest.part) {
    lines.push(
      `- 분할 전달: ${manifest.part.total}개 중 ${manifest.part.index}번째 파일 (이 파일의 사진 번호 ${numberRanges(manifest.part.photoNumbers)}). 모든 분할 파일을 받은 뒤 작성해 주세요.`,
    );
  }
  if (manifest.guideFiles.length > 0) {
    lines.push(`- 참고 자료(guide/): ${manifest.guideFiles.join(', ')} — 사진 번호에 포함하지 않습니다.`);
  }
  lines.push(`- 글 주제: ${postTypeInfo(memo.postType).label}`);
  lines.push(`- 메모 방식: ${MODE_LABEL[manifest.memoMode]}`, '');

  lines.push('## 작성 시작 방식', '', START_TEXT[manifest.memoMode], '');
  lines.push('대화에서 사용자가 나중에 말한 내용이 이 파일의 메모보다 우선합니다. 비어 있는 항목은 임의로 채우지 않습니다.', '');

  const research = RESEARCH[memo.postType];
  if (research) {
    lines.push(`## ${research.title}`, '');
    lines.push(`- ${research.items}을 직접 찾아 정보 목록에 넣습니다.`);
    lines.push(`- ${research.identify}`);
    lines.push('- 공식 출처를 우선합니다. 확인하지 못한 항목은 지어내지 말고 뺀 뒤 "확인할 것"에 적습니다.');
    lines.push('- 메모나 대화에 적은 내용이 검색 결과보다 우선합니다.', '');
  }

  lines.push('## 메모', '');
  if (manifest.memoMode === 'in-chat') {
    lines.push('추가 메모를 대화에서 전달할 예정입니다.', '');
  } else {
    lines.push(memo.memo.trim() || '(입력 없음)', '');
    // 체험단 항목은 적었을 때만 싣는다. 일상 글에는 흔적이 남지 않는다.
    if (memo.campaignGuide.trim()) lines.push('### 체험단 가이드', '', memo.campaignGuide.trim(), '');
    if (memo.keywords.trim()) lines.push('### 필수 검색 키워드', '', memo.keywords.trim(), '');
  }

  lines.push('## 사진 목록', '', '| 번호 | 파일명 |', '|---|---|');
  for (const p of manifest.photos) lines.push(`| ${p.number} | ${p.fileName} |`);
  lines.push('');

  lines.push('## 결과물 규격', '', RESULT_SPEC_MD, '');
  return lines.join('\n');
}
