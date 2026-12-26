import type { PhotoMeta } from '../../types';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const SUPPORTED_MIMES = Object.keys(EXT);

export function extForMime(mime: string): string {
  const ext = EXT[mime];
  if (!ext) throw new Error(`지원하지 않는 이미지 형식입니다: ${mime}`);
  return ext;
}

/** 파일명 접두어로 쓸 수 없는 문자를 제거한다. 한글은 NFC로 통일한다. */
export function sanitizePrefix(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '');
  return cleaned || '사진';
}

export function padNumber(n: number, digits: number): string {
  return String(n).padStart(digits, '0');
}

export function exportName(prefix: string, number: number, digits: number, mime: string): string {
  return `${sanitizePrefix(prefix)}_${padNumber(number, digits)}.${extForMime(mime)}`;
}

type NumberingPhoto = Pick<PhotoMeta, 'id' | 'order' | 'excluded' | 'lockedNumber'>;

/**
 * 제외되지 않은 사진의 id → 번호.
 * 고정 전에는 현재 순서대로 1부터 매기고, 고정 후에는 확정 번호만 쓴다.
 */
export function assignNumbers(photos: NumberingPhoto[], locked: boolean): Map<string, number> {
  const result = new Map<string, number>();
  if (locked) {
    for (const p of photos) {
      if (!p.excluded && p.lockedNumber != null) result.set(p.id, p.lockedNumber);
    }
    return result;
  }
  let n = 1;
  for (const p of [...photos].sort((a, b) => a.order - b.order)) {
    if (!p.excluded) result.set(p.id, n++);
  }
  return result;
}

/** 고정 후 새로 추가하는 사진에 줄 번호. 제외된 사진의 번호도 다시 쓰지 않는다. */
export function nextLockedNumber(photos: Pick<PhotoMeta, 'lockedNumber'>[]): number {
  return photos.reduce((max, p) => Math.max(max, p.lockedNumber ?? 0), 0) + 1;
}

/** 화면 표시 순서. 고정 후에는 번호 순, 그 전에는 사용자가 정한 순서. */
export function displayOrder<T extends NumberingPhoto>(photos: T[], locked: boolean): T[] {
  if (!locked) return [...photos].sort((a, b) => a.order - b.order);
  return [...photos].sort(
    (a, b) => (a.lockedNumber ?? Infinity) - (b.lockedNumber ?? Infinity) || a.order - b.order,
  );
}

/** 먼저 들어온 사진과 내용이 같은 사진의 id. 표시만 하고 자동으로 지우지 않는다. */
export function findDuplicates(photos: Pick<PhotoMeta, 'id' | 'hash' | 'size' | 'order'>[]): Set<string> {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const p of [...photos].sort((a, b) => a.order - b.order)) {
    const key = `${p.size}:${p.hash}`;
    if (seen.has(key)) dup.add(p.id);
    else seen.add(key);
  }
  return dup;
}

/** 1부터 최대 번호 사이에서 빠진 번호. */
export function missingNumbers(numbers: number[]): number[] {
  const set = new Set(numbers);
  const max = Math.max(0, ...numbers);
  const missing: number[] = [];
  for (let i = 1; i <= max; i++) if (!set.has(i)) missing.push(i);
  return missing;
}
