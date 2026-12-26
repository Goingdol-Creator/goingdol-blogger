import { strFromU8, unzipSync } from 'fflate';
import { PLACEHOLDER_RE, parsePlaceholders, type Placeholder } from '../../services/package-schema';
import type { ChecklistItem, ChecklistStatus, Draft, ResultMetadata, ThumbnailSuggestion } from '../../types';

/** 사용자에게 그대로 보여 줄 수 있는 가져오기 오류. kind로 원인을 구분한다. */
export class ResultError extends Error {
  constructor(
    public kind: 'zip' | 'json' | 'schema' | 'html',
    message: string,
  ) {
    super(message);
  }
}

const MAX_ZIP_BYTES = 30 * 1024 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const decode = (bytes: Uint8Array) => strFromU8(bytes).replace(/^\uFEFF/, '');

/**
 * 결과 ZIP에서 blog.html과 metadata.json만 꺼낸다.
 * 경로 이동, 같은 이름의 파일, 지나치게 큰 파일은 거부하고 그 밖의 파일은 풀지 않는다.
 */
export function readResultZip(bytes: Uint8Array): { html: string; metadataText: string | null; ignored: string[] } {
  if (bytes.length > MAX_ZIP_BYTES) {
    throw new ResultError('zip', 'ZIP 파일이 너무 큽니다. 결과 ZIP에는 blog.html과 metadata.json만 들어 있어야 합니다.');
  }
  const picked = new Map<string, string>();
  const ignored: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter(file) {
        const name = file.name;
        if (name.endsWith('/')) return false;
        if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split(/[\\/]/).includes('..')) {
          throw new ResultError('zip', `ZIP 안에 허용되지 않는 경로가 있어 불러오지 않았습니다: ${name}`);
        }
        const base = name.split('/').pop()!.toLowerCase();
        if (name.startsWith('__MACOSX/') || (base !== 'blog.html' && base !== 'metadata.json')) {
          ignored.push(name);
          return false;
        }
        if (picked.has(base)) throw new ResultError('zip', `ZIP 안에 ${base} 파일이 두 개 이상 있습니다.`);
        if (file.originalSize > MAX_FILE_BYTES) throw new ResultError('zip', `${base} 파일이 너무 큽니다.`);
        picked.set(base, name);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ResultError) throw e;
    throw new ResultError('zip', 'ZIP 파일을 열 수 없습니다. GPT가 준 결과 ZIP(…_작성완료.zip)이 맞는지 확인해 주세요.');
  }
  const htmlName = picked.get('blog.html');
  if (!htmlName) {
    const isRequest = ignored.some((n) => n.endsWith('request.json'));
    throw new ResultError(
      'zip',
      isRequest
        ? '이 파일은 GPT에 보내는 요청 ZIP입니다. GPT가 돌려준 결과 ZIP(…_작성완료.zip)을 선택해 주세요.'
        : 'ZIP 안에 blog.html이 없습니다.',
    );
  }
  const metaName = picked.get('metadata.json');
  return { html: decode(files[htmlName]), metadataText: metaName ? decode(files[metaName]) : null, ignored };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const textList = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const numberList = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n > 0))] : [];

const STATUSES: ChecklistStatus[] = ['pass', 'fail', 'manual', 'unknown'];

function parseChecklist(v: unknown): ChecklistItem[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObject).flatMap((item) => {
    const label = text(item.label);
    if (!label) return [];
    const status = STATUSES.includes(item.status as ChecklistStatus) ? (item.status as ChecklistStatus) : 'unknown';
    return [{ label, status, note: text(item.note) }];
  });
}

function parseThumbnail(v: unknown): ThumbnailSuggestion | null {
  if (!isObject(v)) return null;
  const photoNumber = Number.isInteger(v.photoNumber) && (v.photoNumber as number) > 0 ? (v.photoNumber as number) : null;
  const titleLines = textList(v.titleLines);
  const accentText = text(v.accentText);
  if (photoNumber == null && titleLines.length === 0 && !accentText) return null;
  return { photoNumber, titleLines, accentText };
}

/** metadata.json을 읽고 검증한다. 필수 항목이 없으면 무엇이 빠졌는지 알려 준다. */
export function parseMetadata(jsonText: string): ResultMetadata {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText.replace(/^\uFEFF/, ''));
  } catch {
    throw new ResultError(
      'json',
      'metadata.json이 올바른 JSON이 아닙니다. GPT에게 “metadata.json을 올바른 JSON으로 다시 만들어줘”라고 요청해 주세요.',
    );
  }
  if (!isObject(raw)) throw new ResultError('schema', 'metadata.json의 내용이 예상한 모양이 아닙니다.');
  if (raw.packageType !== 'going-studio-result') {
    throw new ResultError('schema', '제작기 결과 파일이 아닙니다. (packageType이 going-studio-result가 아님)');
  }
  if (raw.schemaVersion !== 1) {
    throw new ResultError('schema', `지원하지 않는 결과 형식입니다. (schemaVersion: ${String(raw.schemaVersion)})`);
  }
  const missing = [
    !text(raw.projectId) && 'projectId',
    !text(raw.requestId) && 'requestId',
    !Array.isArray(raw.titleCandidates) && 'titleCandidates',
    !Array.isArray(raw.tagSets) && !Array.isArray(raw.tags) && 'tagSets',
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new ResultError('schema', `metadata.json에 필수 항목이 없습니다: ${missing.join(', ')}`);
  }
  const titleCandidates = textList(raw.titleCandidates);
  const index = raw.recommendedTitleIndex;
  const tagSets = (Array.isArray(raw.tagSets) ? raw.tagSets : [])
    .map((set) => fitTags(textList(set)))
    .filter((set) => set.length > 0);
  return {
    projectId: text(raw.projectId),
    requestId: text(raw.requestId),
    projectName: text(raw.projectName),
    titleCandidates,
    recommendedTitleIndex:
      Number.isInteger(index) && (index as number) >= 0 && (index as number) < titleCandidates.length
        ? (index as number)
        : null,
    category: text(raw.category),
    tags: tagSets[0] ?? normalizeTags(textList(raw.tags)),
    tagSets,
    photoNumbersUsed: numberList(raw.photoNumbersUsed),
    verificationNotes: textList(raw.verificationNotes),
    sourceUrls: textList(raw.sourceUrls),
    campaignChecklist: parseChecklist(raw.campaignChecklist),
    thumbnailSuggestion: parseThumbnail(raw.thumbnailSuggestion),
  };
}

export const MAX_TAGS = 30;

/** #과 공백을 떼고, 중복을 없애고, 30개까지만 남긴다. */
export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = raw.replace(/[#\s,]/g, '');
    if (tag) seen.add(tag);
  }
  return [...seen].slice(0, MAX_TAGS);
}

/** 태그 한 세트를 네이버 입력칸에 한 번에 들어가는 100자까지만 남긴다. */
export function fitTags(tags: string[]): string[] {
  const clean = normalizeTags(tags);
  const first = tagChunks(clean)[0];
  return first ? clean.slice(0, first.split(' ').length) : [];
}

/** 태그를 붙여넣을 한 줄로 만든다. 100자를 넘는 뒤쪽 태그는 쓸 수 없으므로 버린다. */
export function tagLine(tags: string[]): string {
  return tagChunks(fitTags(tags))[0] ?? '';
}

/** 100자 이하 묶음으로 나눈다. */
export function tagChunks(tags: string[], limit = 100): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const tag of tags) {
    const piece = `#${tag}`;
    if (current && current.length + 1 + piece.length > limit) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export interface PhotoCheck {
  placeholders: Placeholder[];
  /** 본문에 쓰인 번호(중복 제거, 등장 순). */
  used: number[];
  /** 가진 사진에 없는 번호. */
  unknown: number[];
  /** 두 번 이상 쓰인 번호. */
  duplicates: number[];
  /** 본문에 쓰이지 않은 사진 번호. */
  unused: number[];
  /** 정해진 세 가지 모양이 아닌 사진 표시. */
  malformed: string[];
  /** metadata.json의 photoNumbersUsed와 본문이 다른 번호. */
  metadataMismatch: number[];
}

export function checkPhotos(html: string, availableNumbers: number[], photoNumbersUsed: number[] | null): PhotoCheck {
  const placeholders = parsePlaceholders(html);
  const counts = new Map<number, number>();
  for (const p of placeholders) for (const n of p.numbers) counts.set(n, (counts.get(n) ?? 0) + 1);
  const used = [...counts.keys()];
  const available = new Set(availableNumbers);
  const strict = new Set(placeholders.filter((p) => p.valid).map((p) => p.raw));
  const malformed = [...new Set((html.match(/\[사진[^\]\n<]*\]/g) ?? []).filter((raw) => !strict.has(raw)))];
  const usedSet = new Set(used);
  const metadataMismatch = photoNumbersUsed
    ? [...new Set([...photoNumbersUsed.filter((n) => !usedSet.has(n)), ...used.filter((n) => !photoNumbersUsed.includes(n))])]
    : [];
  return {
    placeholders,
    used,
    unknown: used.filter((n) => !available.has(n)),
    duplicates: used.filter((n) => (counts.get(n) ?? 0) > 1),
    unused: availableNumbers.filter((n) => !usedSet.has(n)).sort((a, b) => a - b),
    malformed,
    metadataMismatch: metadataMismatch.sort((a, b) => a - b),
  };
}

/** 사진 표시 뒤에 미리보기용 HTML을 덧붙인다. 복사·저장용 본문은 바꾸지 않는다. */
export function decoratePlaceholders(html: string, render: (numbers: number[]) => string): string {
  return html.replace(PLACEHOLDER_RE, (raw, list: string) => raw + render(list.split(',').map((s) => Number(s.trim()))));
}

/**
 * 가져온 결과로 초안을 만든다.
 * 본문이 없으면(메타데이터만 불러옴) 기존 본문을 유지하고, keepEditedBody면 사용자가 고친 본문을 덮어쓰지 않는다.
 */
export function buildDraft(input: {
  projectId: string;
  html: string | null;
  metadata: ResultMetadata | null;
  previous: Draft | null;
  keepEditedBody: boolean;
  now?: number;
}): Draft {
  const { previous: prev, metadata: meta } = input;
  const importedHtml = input.html ?? prev?.importedHtml ?? '';
  const editedHtml = prev && (input.keepEditedBody || input.html == null) ? prev.editedHtml : importedHtml;
  const fromMeta = meta
    ? {
        requestId: meta.requestId,
        titleCandidates: meta.titleCandidates,
        selectedTitle: meta.titleCandidates[meta.recommendedTitleIndex ?? 0] ?? '',
        category: meta.category,
        tags: meta.tags,
        tagSets: meta.tagSets,
        photoNumbersUsed: meta.photoNumbersUsed,
        verificationNotes: meta.verificationNotes,
        sourceUrls: meta.sourceUrls,
        campaignChecklist: meta.campaignChecklist,
        thumbnailSuggestion: meta.thumbnailSuggestion,
      }
    : {
        requestId: prev?.requestId ?? null,
        titleCandidates: prev?.titleCandidates ?? [],
        selectedTitle: prev?.selectedTitle ?? '',
        category: prev?.category ?? '',
        tags: prev?.tags ?? [],
        tagSets: prev?.tagSets ?? [],
        photoNumbersUsed: prev?.photoNumbersUsed ?? [],
        verificationNotes: prev?.verificationNotes ?? [],
        sourceUrls: prev?.sourceUrls ?? [],
        campaignChecklist: prev?.campaignChecklist ?? [],
        thumbnailSuggestion: prev?.thumbnailSuggestion ?? null,
      };
  return { projectId: input.projectId, importedAt: input.now ?? Date.now(), importedHtml, editedHtml, ...fromMeta };
}
