import type { ManifestPhoto, MemoMode, RequestManifest } from '../types';

export const SCHEMA_VERSION = 1 as const;
export const OUTPUT_CONTRACT = 'going-studio-result-v1' as const;

export function buildRequestManifest(input: {
  projectId: string;
  requestId: string;
  projectName: string;
  memoMode: MemoMode;
  photos: ManifestPhoto[];
  guideFiles: string[];
  createdAt?: Date;
  part?: RequestManifest['part'];
}): RequestManifest {
  const photos = [...input.photos].sort((a, b) => a.number - b.number);
  const manifest: RequestManifest = {
    schemaVersion: SCHEMA_VERSION,
    packageType: 'going-studio-request',
    projectId: input.projectId,
    requestId: input.requestId,
    projectName: input.projectName,
    createdAt: (input.createdAt ?? new Date()).toISOString(),
    memoMode: input.memoMode,
    photoCount: photos.length,
    photos,
    guideFiles: input.guideFiles,
    outputContract: OUTPUT_CONTRACT,
  };
  if (input.part) manifest.part = input.part;
  return manifest;
}

export function requestIdFor(seq: number): string {
  return `req-${String(seq).padStart(3, '0')}`;
}

/* ── 사진 자리표시자 문법 ─────────────────────────────────────────
 *   [사진 23 삽입]
 *   [사진 2, 1, 5 슬라이드로 삽입]
 *   [사진 7, 8 나란히 삽입]
 * 번호는 앞자리 0 없이 쓰고, 한 자리표시자는 한 줄을 단독으로 차지한다.
 */

export type PlaceholderKind = 'single' | 'slide' | 'side';

export interface Placeholder {
  raw: string;
  kind: PlaceholderKind;
  numbers: number[];
  /** 한 장짜리에 번호가 여러 개이거나 묶음에 번호가 하나뿐이면 false. */
  valid: boolean;
}

export const PLACEHOLDER_RE = /\[사진\s*(\d+(?:\s*,\s*\d+)*)\s*(슬라이드로|나란히)?\s*삽입\]/g;

export function parsePlaceholders(html: string): Placeholder[] {
  const found: Placeholder[] = [];
  for (const m of html.matchAll(PLACEHOLDER_RE)) {
    const numbers = m[1].split(',').map((s) => Number(s.trim()));
    const kind: PlaceholderKind = m[2] === '슬라이드로' ? 'slide' : m[2] === '나란히' ? 'side' : 'single';
    const valid = kind === 'single' ? numbers.length === 1 : numbers.length >= 2;
    found.push({ raw: m[0], kind, numbers, valid });
  }
  return found;
}
