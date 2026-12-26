import { describe, expect, it } from 'vitest';
import { migrateProject } from '../src/services/migrate';
import type { Project } from '../src/types';

describe('예전 메모 칸 합치기', () => {
  it('나뉘어 있던 내용을 메모 뒤에 이름표와 함께 붙이고, 두 번 해도 같다', () => {
    const old = { memo: '맛있었다', topic: '성수동', mustInclude: '', hook: '첫 문장', questions: ' ' } as unknown as Project;
    const next = migrateProject(old);
    expect(next.memo).toBe('맛있었다\n\n[소재 · 방문 정보]\n성수동\n\n[후킹 문구 · 글 방향]\n첫 문장');
    expect(next).not.toHaveProperty('topic');
    expect(next.postType).toBe('story');
    expect(migrateProject(next)).toEqual(next);
  });
});
