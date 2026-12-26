import { describe, expect, it } from 'vitest';
import { clampView, linesFromSuggestion, photoRect } from '../src/features/thumbnail/render';

describe('썸네일', () => {
  it('GPT 추천을 흰색 제목 줄과 분홍 강조 줄로 바꾼다', () => {
    expect(
      linesFromSuggestion({ photoNumber: 14, titleLines: ['빵부터 소시지까지', '한곳에서 즐기는'], accentText: '린온베이크' }),
    ).toEqual([
      { text: '빵부터 소시지까지', color: 'white', size: 'large' },
      { text: '한곳에서 즐기는', color: 'white', size: 'large' },
      { text: '린온베이크', color: 'pink', size: 'large' },
    ]);
  });

  it('추천이 없으면 빈 줄로 시작한다', () => {
    const lines = linesFromSuggestion(null);
    expect(lines.map((l) => l.text)).toEqual(['', '', '']);
    expect(lines.map((l) => l.color)).toEqual(['white', 'white', 'pink']);
  });

  it('사진이 항상 테두리 안쪽을 가득 채운다', () => {
    // 가로 사진: 세로가 딱 맞고 좌우로만 움직일 수 있다.
    const v = clampView(4000, 3000, { scale: 0.5, offsetX: 5, offsetY: 5 });
    expect(v.scale).toBe(1);
    expect(v.offsetY).toBe(0);
    expect(v.offsetX).toBeCloseTo(1 / 6);
    const r = photoRect(4000, 3000, 1000, { scale: 1, offsetX: 5, offsetY: -5 });
    expect(r.h).toBeCloseTo(1000);
    expect(r.x).toBeCloseTo(0);
    expect(r.x + r.w).toBeGreaterThanOrEqual(1000);
    expect(r.y).toBeCloseTo(0);
    // 확대하면 그만큼 더 움직일 수 있다.
    const z = photoRect(3000, 3000, 1000, { scale: 2, offsetX: -9, offsetY: 9 });
    expect(z.w).toBeCloseTo(2000);
    expect(z.x).toBeCloseTo(-1000);
    expect(z.y).toBeCloseTo(0);
  });
});
