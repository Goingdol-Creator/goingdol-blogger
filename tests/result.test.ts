import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  ResultError,
  buildDraft,
  checkPhotos,
  decoratePlaceholders,
  normalizeTags,
  parseMetadata,
  readResultZip,
  tagChunks,
} from '../src/features/draft-import/result-package';

const META = {
  schemaVersion: 1,
  packageType: 'going-studio-result',
  projectId: 'pid-1',
  requestId: 'req-001',
  projectName: '린온베이크',
  titleCandidates: ['제목 1', '', '제목 3'],
  recommendedTitleIndex: 1,
  category: '맛집',
  tags: ['#서울숲 브런치', '린온베이크', '린온베이크'],
  photoNumbersUsed: [1, 2, 5],
  verificationNotes: ['가격 확인'],
  sourceUrls: [],
  campaignChecklist: [{ label: '공정위 이미지', status: '이상한값', note: '' }],
  thumbnailSuggestion: { photoNumber: 2, titleLines: ['한 줄', '두 줄'], accentText: '린온베이크' },
};
const HTML = '<p>[사진 1 삽입]</p><p>글</p><p>[사진 2, 5 슬라이드로 삽입]</p>';
const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const errorKind = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ResultError ? e.kind : 'other';
  }
  return 'none';
};

describe('결과 ZIP', () => {
  it('blog.html과 metadata.json만 꺼낸다', () => {
    const r = readResultZip(zip({ 'blog.html': HTML, 'metadata.json': JSON.stringify(META), 'photos/a.jpg': 'x' }));
    expect(r.html).toBe(HTML);
    expect(JSON.parse(r.metadataText!).requestId).toBe('req-001');
    expect(r.ignored).toEqual(['photos/a.jpg']);
  });

  it('폴더 안에 들어 있어도 읽고, metadata.json이 없어도 본문은 읽는다', () => {
    const r = readResultZip(zip({ '린온베이크_작성완료/blog.html': HTML }));
    expect(r.html).toBe(HTML);
    expect(r.metadataText).toBeNull();
  });

  it('잘못된 ZIP을 구분해 거부한다', () => {
    expect(errorKind(() => readResultZip(strToU8('zip 아님')))).toBe('zip');
    expect(errorKind(() => readResultZip(zip({ 'metadata.json': '{}' })))).toBe('zip');
    expect(errorKind(() => readResultZip(zip({ '../blog.html': HTML })))).toBe('zip');
    expect(errorKind(() => readResultZip(zip({ 'blog.html': HTML, 'a/blog.html': HTML })))).toBe('zip');
    expect(() => readResultZip(zip({ 'request.json': '{}', '작성요청.md': '' }))).toThrow(/요청 ZIP/);
  });
});

describe('metadata.json', () => {
  it('값을 정리해 읽는다', () => {
    const m = parseMetadata(JSON.stringify(META));
    expect(m.titleCandidates).toEqual(['제목 1', '제목 3']);
    expect(m.recommendedTitleIndex).toBe(1);
    expect(m.tags).toEqual(['서울숲브런치', '린온베이크']);
    expect(m.campaignChecklist[0].status).toBe('unknown');
    expect(m.thumbnailSuggestion?.photoNumber).toBe(2);
  });

  it('태그 후보 세트는 100자까지만 남기고 첫 세트를 고른다', () => {
    const long = Array.from({ length: 30 }, (_, i) => `태그번호${i}`);
    const m = parseMetadata(JSON.stringify({ ...META, tags: undefined, tagSets: [long, ['#성수 맛집'], []] }));
    expect(m.tagSets).toHaveLength(2);
    expect(tagChunks(m.tagSets[0])).toHaveLength(1);
    expect(m.tags).toEqual(m.tagSets[0]);
    expect(m.tagSets[1]).toEqual(['성수맛집']);
  });

  it('깨진 JSON과 빠진 필수 항목을 구분한다', () => {
    expect(errorKind(() => parseMetadata('{ "a": 1, }'))).toBe('json');
    expect(errorKind(() => parseMetadata(JSON.stringify({ ...META, packageType: 'x' })))).toBe('schema');
    expect(() => parseMetadata(JSON.stringify({ ...META, requestId: undefined, tags: undefined }))).toThrow(
      /requestId, tagSets/,
    );
  });

  it('선택 항목이 없어도 읽는다', () => {
    const { thumbnailSuggestion, campaignChecklist, recommendedTitleIndex, ...rest } = META;
    void [thumbnailSuggestion, campaignChecklist, recommendedTitleIndex];
    const m = parseMetadata(JSON.stringify(rest));
    expect(m.thumbnailSuggestion).toBeNull();
    expect(m.campaignChecklist).toEqual([]);
    expect(m.recommendedTitleIndex).toBeNull();
  });
});

describe('태그', () => {
  it('#과 공백을 정리하고 30개까지만 남긴다', () => {
    expect(normalizeTags(['#a', 'a', ' b c ', '', '#'])).toEqual(['a', 'bc']);
    expect(normalizeTags(Array.from({ length: 40 }, (_, i) => `t${i}`))).toHaveLength(30);
  });

  it('100자 이하 묶음으로 나눈다', () => {
    const tags = Array.from({ length: 30 }, (_, i) => `서울숲브런치카페${i}`);
    const chunks = tagChunks(tags);
    expect(chunks.every((c) => c.length <= 100)).toBe(true);
    expect(chunks.join(' ').split(' ')).toEqual(tags.map((t) => `#${t}`));
  });
});

describe('사진 번호 검사', () => {
  it('문제가 없으면 쓰지 않은 사진만 알려 준다', () => {
    const c = checkPhotos(HTML, [1, 2, 3, 4, 5], [1, 2, 5]);
    expect(c.used).toEqual([1, 2, 5]);
    expect(c.unused).toEqual([3, 4]);
    expect([c.unknown, c.duplicates, c.malformed, c.metadataMismatch]).toEqual([[], [], [], []]);
  });

  it('없는 번호, 중복, 형식 오류, 메타데이터 불일치를 찾는다', () => {
    const html = '<p>[사진 1 삽입]</p><p>[사진 1, 9 나란히 삽입]</p><p>[사진 3번 넣기]</p><p>[사진 2, 4 삽입]</p>';
    const c = checkPhotos(html, [1, 2, 3, 4], [1, 2]);
    expect(c.unknown).toEqual([9]);
    expect(c.duplicates).toEqual([1]);
    expect(c.malformed).toEqual(['[사진 3번 넣기]', '[사진 2, 4 삽입]']);
    expect(c.metadataMismatch).toEqual([4, 9]);
  });

  it('미리보기용 사진을 표시 뒤에 붙인다', () => {
    expect(decoratePlaceholders('<p>[사진 2, 5 슬라이드로 삽입]</p>', (n) => `<i>${n.join('+')}</i>`)).toBe(
      '<p>[사진 2, 5 슬라이드로 삽입]<i>2+5</i></p>',
    );
  });
});

describe('초안', () => {
  const meta = parseMetadata(JSON.stringify(META));
  const first = buildDraft({ projectId: 'pid-1', html: HTML, metadata: meta, previous: null, keepEditedBody: false });

  it('추천 제목을 고르고 본문을 채운다', () => {
    expect(first.selectedTitle).toBe('제목 3');
    expect(first.editedHtml).toBe(HTML);
  });

  it('다시 불러올 때 고친 본문을 지킬 수 있다', () => {
    const editedDraft = { ...first, editedHtml: '<p>내가 고침</p>' };
    const kept = buildDraft({ projectId: 'pid-1', html: '<p>새 글</p>', metadata: meta, previous: editedDraft, keepEditedBody: true });
    expect(kept.importedHtml).toBe('<p>새 글</p>');
    expect(kept.editedHtml).toBe('<p>내가 고침</p>');
    const replaced = buildDraft({ projectId: 'pid-1', html: '<p>새 글</p>', metadata: meta, previous: editedDraft, keepEditedBody: false });
    expect(replaced.editedHtml).toBe('<p>새 글</p>');
  });

  it('본문만 붙여넣으면 제목과 태그는 그대로 둔다', () => {
    const next = buildDraft({ projectId: 'pid-1', html: '<p>붙여넣음</p>', metadata: null, previous: first, keepEditedBody: false });
    expect(next.tags).toEqual(first.tags);
    expect(next.editedHtml).toBe('<p>붙여넣음</p>');
  });
});
