import type { Project } from '../types';

/** 예전에 나뉘어 있던 메모 칸. 저장된 프로젝트에 남아 있으면 메모 한 칸으로 합친다. */
const LEGACY_FIELDS = [
  ['topic', '소재 · 방문 정보'],
  ['mustInclude', '반드시 포함할 내용'],
  ['hook', '후킹 문구 · 글 방향'],
  ['questions', '추가로 확인할 사항'],
] as const;

export function migrateProject(project: Project): Project {
  const next = { ...project } as Project & Record<string, unknown>;
  const added: string[] = [];
  for (const [key, label] of LEGACY_FIELDS) {
    const value = next[key];
    if (typeof value === 'string' && value.trim()) added.push(`[${label}]\n${value.trim()}`);
    delete next[key];
  }
  if (added.length > 0) next.memo = [next.memo.trim(), ...added].filter(Boolean).join('\n\n');
  next.postType ??= 'story';
  return next;
}
