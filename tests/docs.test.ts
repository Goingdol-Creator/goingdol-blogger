import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { METADATA_EXAMPLE } from '../src/features/gpt-handoff/spec-text';
import { parsePlaceholders } from '../src/services/package-schema';

const guide = readFileSync('docs/GPT_통합지침.md', 'utf-8');
const rules = readFileSync('docs/제작기_연동규칙.txt', 'utf-8');

describe('ChatGPT에 넣는 문서', () => {
  it('통합 지침은 프로젝트 지침 칸에 들어가도록 8,000자를 넘지 않는다', () => {
    expect(guide.length).toBeLessThanOrEqual(8000);
  });

  it('통합 지침의 사진 표시 예시를 제작기가 그대로 읽는다', () => {
    const kinds = parsePlaceholders(guide).filter((p) => p.valid).map((p) => p.kind);
    expect(new Set(kinds)).toEqual(new Set(['single', 'slide', 'side']));
    expect(guide).toContain('제작기_연동규칙.txt');
  });

  it('연동 규칙의 metadata.json 예시가 앱의 규격과 같다', () => {
    expect(rules).toContain(JSON.stringify(METADATA_EXAMPLE, null, 2));
  });
});
