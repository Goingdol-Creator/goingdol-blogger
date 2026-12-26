import type { PostType } from '../types';

export const POST_TYPES: {
  value: PostType;
  label: string;
  desc: string;
  memoHint: string;
}[] = [
  {
    value: 'store',
    label: '맛집 후기',
    desc: '주소, 영업시간 등은 GPT가 찾아 씁니다.',
    memoHint: '가게 이름과 지점, 먹은 것, 좋았던 점과 아쉬운 점을 자유롭게 적습니다.',
  },
  {
    value: 'place',
    label: '장소 후기',
    desc: '위치, 운영 시간, 이용 요금 등은 GPT가 찾아 씁니다.',
    memoHint: '장소 이름, 간 날짜, 한 것, 좋았던 점과 아쉬운 점을 자유롭게 적습니다.',
  },
  {
    value: 'product',
    label: '제품 후기',
    desc: '필요한 정보는 메모에 적어 주세요.',
    memoHint: '제품명, 산 이유, 써 보니 어땠는지 자유롭게 적습니다.',
  },
  {
    value: 'culture',
    label: '문화생활',
    desc: '기간, 위치, 운영 시간은 GPT가 찾아 씁니다.',
    memoHint: '본 것이나 간 곳의 이름, 날짜, 인상 깊었던 점을 자유롭게 적습니다.',
  },
  {
    value: 'story',
    label: '개인썰',
    desc: '필요한 정보는 메모에 적어 주세요.',
    memoHint: '무슨 일이 있었는지 겪은 순서대로 자유롭게 적습니다.',
  },
  {
    value: 'life',
    label: '생활정보',
    desc: '필요한 정보는 메모에 적어 주세요.',
    memoHint: '알려 주고 싶은 정보와 직접 해 본 경험을 자유롭게 적습니다.',
  },
  {
    value: 'recipe',
    label: '레시피',
    desc: '필요한 정보는 메모에 적어 주세요.',
    memoHint: '요리 이름, 재료와 분량, 만든 순서, 팁을 자유롭게 적습니다.',
  },
];

export const postTypeInfo = (type: PostType) => POST_TYPES.find((t) => t.value === type)!;

export function defaultProjectName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `블로그_${two(now.getMonth() + 1)}${two(now.getDate())}`;
}
