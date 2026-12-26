import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildGptPackages, buildPublishZip, type PackageIo } from '../src/features/gpt-handoff/build-package';
import { buildRequestMd } from '../src/features/gpt-handoff/request-md';
import {
  assignNumbers,
  displayOrder,
  exportName,
  findDuplicates,
  missingNumbers,
  nextLockedNumber,
  sanitizePrefix,
} from '../src/features/photos/naming';
import { sniffMime } from '../src/features/photos/image';
import { buildRequestManifest, parsePlaceholders, requestIdFor } from '../src/services/package-schema';
import type { RequestMemo } from '../src/types';

const EMPTY_MEMO: RequestMemo = {
  postType: 'story',
  memo: '',
  keywords: '',
  campaignGuide: '',
};

const photo = (id: string, order: number, excluded = false, lockedNumber: number | null = null) => ({
  id,
  order,
  excluded,
  lockedNumber,
});

describe('파일명', () => {
  it('접두어, 자릿수, 실제 형식에 맞는 확장자를 쓴다', () => {
    expect(exportName('린온베이크', 1, 3, 'image/jpeg')).toBe('린온베이크_001.jpg');
    expect(exportName('린온베이크', 48, 3, 'image/png')).toBe('린온베이크_048.png');
    expect(exportName('a', 1234, 3, 'image/webp')).toBe('a_1234.webp');
  });

  it('파일명에 쓸 수 없는 문자를 제거한다', () => {
    expect(sanitizePrefix(' 서울숲/브런치: 카페? ')).toBe('서울숲브런치_카페');
    expect(sanitizePrefix('///')).toBe('사진');
    expect(sanitizePrefix('린온베이크'.normalize('NFD'))).toBe('린온베이크');
  });

  it('지원하지 않는 형식은 거부한다', () => {
    expect(() => exportName('a', 1, 3, 'image/heic')).toThrow();
  });
});

describe('사진 번호', () => {
  it('고정 전에는 제외한 사진을 건너뛰고 순서대로 매긴다', () => {
    const numbers = assignNumbers([photo('c', 2), photo('a', 0), photo('b', 1, true)], false);
    expect([...numbers]).toEqual([
      ['a', 1],
      ['c', 2],
    ]);
  });

  it('고정 후에는 순서를 바꾸거나 제외해도 번호가 유지된다', () => {
    const photos = [photo('a', 5, false, 1), photo('b', 0, true, 2), photo('c', 1, false, 3)];
    const numbers = assignNumbers(photos, true);
    expect(numbers.get('a')).toBe(1);
    expect(numbers.has('b')).toBe(false);
    expect(numbers.get('c')).toBe(3);
    expect(nextLockedNumber(photos)).toBe(4);
    expect(displayOrder(photos, true).map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('빠진 번호와 중복 의심 사진을 찾는다', () => {
    expect(missingNumbers([1, 2, 4, 7])).toEqual([3, 5, 6]);
    const dup = findDuplicates([
      { id: 'a', hash: 'x', size: 10, order: 0 },
      { id: 'b', hash: 'x', size: 10, order: 1 },
      { id: 'c', hash: 'x', size: 11, order: 2 },
    ]);
    expect([...dup]).toEqual(['b']);
  });
});

describe('형식 판별', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

  it('확장자가 아닌 실제 내용으로 판별한다', () => {
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffMime(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')))).toBe('image/webp');
    expect(sniffMime(bytes(0, 0, 0, 0x18, ...ascii('ftypheic')))).toBe('image/heic');
    expect(sniffMime(bytes(1, 2, 3, 4))).toBeNull();
  });
});

describe('자리표시자', () => {
  it('세 가지 형식을 읽는다', () => {
    const html = '<p>[사진 23 삽입]</p><p>[사진 2, 1, 5 슬라이드로 삽입]</p><p>[사진 7,8 나란히 삽입]</p>';
    expect(parsePlaceholders(html)).toEqual([
      { raw: '[사진 23 삽입]', kind: 'single', numbers: [23], valid: true },
      { raw: '[사진 2, 1, 5 슬라이드로 삽입]', kind: 'slide', numbers: [2, 1, 5], valid: true },
      { raw: '[사진 7,8 나란히 삽입]', kind: 'side', numbers: [7, 8], valid: true },
    ]);
  });

  it('형식에 맞지 않는 개수를 표시한다', () => {
    expect(parsePlaceholders('[사진 1, 2 삽입]')[0].valid).toBe(false);
    expect(parsePlaceholders('[사진 3 슬라이드로 삽입]')[0].valid).toBe(false);
  });
});

describe('작성요청.md', () => {
  const manifest = (memoMode: 'in-app' | 'in-chat' | 'mixed') =>
    buildRequestManifest({
      projectId: 'pid-1',
      requestId: requestIdFor(1),
      projectName: '린온베이크',
      memoMode,
      photos: [
        { number: 3, fileName: '린온베이크_003.jpg' },
        { number: 1, fileName: '린온베이크_001.jpg' },
      ],
      guideFiles: [],
    });

  it('식당·가게 글일 때만 가게 정보 조사를 지시한다', () => {
    for (const mode of ['in-app', 'in-chat'] as const) {
      expect(buildRequestMd(manifest(mode), { ...EMPTY_MEMO, postType: 'store' })).toContain('## 가게 정보 조사');
    }
    expect(buildRequestMd(manifest('in-app'), { ...EMPTY_MEMO, postType: 'product' })).not.toContain('## 가게 정보 조사');
  });

  it('문화생활 글은 기간, 위치, 운영 시간 조사를 지시한다', () => {
    expect(buildRequestMd(manifest('in-app'), { ...EMPTY_MEMO, postType: 'culture' })).toContain('기간, 위치, 운영 시간을 직접 찾아');
  });

  it('장소 후기 글은 장소 정보 조사를 지시한다', () => {
    expect(buildRequestMd(manifest('in-app'), { ...EMPTY_MEMO, postType: 'place' })).toContain('## 장소 정보 조사');
  });

  it('메모 방식에 따라 시작/대기를 지시한다', () => {
    const inApp = buildRequestMd(manifest('in-app'), { ...EMPTY_MEMO, memo: '소금빵이 맛있었다' });
    expect(inApp).toContain('**바로 작성 시작**');
    expect(inApp).toContain('소금빵이 맛있었다');
    expect(inApp).not.toContain('체험단 가이드');
    expect(buildRequestMd(manifest('in-app'), EMPTY_MEMO)).toContain('(입력 없음)');

    const inChat = buildRequestMd(manifest('in-chat'), { ...EMPTY_MEMO, memo: '숨겨야 하는 메모' });
    expect(inChat).toContain('**대기**');
    expect(inChat).not.toContain('숨겨야 하는 메모');

    expect(buildRequestMd(manifest('mixed'), EMPTY_MEMO)).toContain('**대기**');
  });

  it('작업 식별자, 제외된 번호, 결과 규격을 담는다', () => {
    const md = buildRequestMd(manifest('in-app'), EMPTY_MEMO);
    expect(md).toContain('`pid-1`');
    expect(md).toContain('`req-001`');
    expect(md).toContain('처음부터 없는 번호: 2');
    expect(md).toContain('| 1 | 린온베이크_001.jpg |');
    expect(md).toContain('metadata.json');
    expect(md).toContain('[사진 N 삽입]');
  });
});

describe('ZIP 패키지', () => {
  const io: PackageIo = {
    loadPhoto: async (id) => new TextEncoder().encode(`data-${id}`).buffer as ArrayBuffer,
    toJpeg: async () => new TextEncoder().encode('jpeg'),
  };
  const photos = Array.from({ length: 48 }, (_, i) => ({
    meta: { id: `p${i + 1}`, mimeType: i === 4 ? 'image/png' : 'image/jpeg', width: 4000, height: 3000 },
    number: i + 1,
  }));
  const project = { id: 'pid-1', name: '린온베이크', memoMode: 'in-chat' as const, digits: 3, ...EMPTY_MEMO };
  const original = { maxEdge: 0, quality: 0.85, unifyJpeg: false };
  const unzip = async (blob: Blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));

  it('48장을 번호와 실제 확장자에 맞게 담는다', async () => {
    const { files, manifest } = await buildGptPackages({
      project,
      requestId: 'req-001',
      photos,
      guides: [{ id: 'g', projectId: 'pid-1', name: '체험단가이드.jpg', mimeType: 'image/jpeg', data: new ArrayBuffer(4) }],
      image: original,
      batchSize: null,
      io,
    });
    expect(files.map((f) => f.name)).toEqual(['린온베이크_작성요청.zip']);
    const entries = await unzip(files[0].blob);
    const names = Object.keys(entries);
    expect(names.filter((n) => n.startsWith('photos/'))).toHaveLength(48);
    expect(names).toContain('photos/린온베이크_005.png');
    expect(names).toContain('photos/린온베이크_048.jpg');
    expect(names).toContain('guide/체험단가이드.jpg');
    expect(strFromU8(entries['photos/린온베이크_012.jpg'])).toBe('data-p12');
    const json = JSON.parse(strFromU8(entries['request.json']));
    expect(json).toEqual(JSON.parse(JSON.stringify(manifest)));
    expect(json.photoCount).toBe(48);
    expect(json.guideFiles).toEqual(['체험단가이드.jpg']);
    expect(strFromU8(entries['작성요청.md'])).toContain('고잉돌 블로그 작성 요청');
  });

  it('분할해도 같은 번호를 유지하고 전체 목록을 함께 넣는다', async () => {
    const { files } = await buildGptPackages({
      project,
      requestId: 'req-002',
      photos,
      guides: [],
      image: original,
      batchSize: 10,
      io,
    });
    expect(files).toHaveLength(5);
    expect(files[4].name).toBe('린온베이크_작성요청_5of5.zip');
    const last = await unzip(files[4].blob);
    const lastPhotos = Object.keys(last).filter((n) => n.startsWith('photos/'));
    expect(lastPhotos).toHaveLength(8);
    expect(lastPhotos).toContain('photos/린온베이크_041.jpg');
    const json = JSON.parse(strFromU8(last['request.json']));
    expect(json.photoCount).toBe(48);
    expect(json.part).toEqual({ index: 5, total: 5, photoNumbers: [41, 42, 43, 44, 45, 46, 47, 48] });
    expect(strFromU8(last['작성요청.md'])).toContain('5개 중 5번째 파일');
  });

  it('크기를 줄이거나 JPG로 통일하면 실제로 변환하고 확장자를 바꾼다', async () => {
    const zip = await buildPublishZip({
      project,
      photos: photos.slice(0, 6),
      image: { maxEdge: 0, quality: 0.85, unifyJpeg: true },
      io,
    });
    expect(zip.name).toBe('린온베이크_발행용사진.zip');
    const entries = await unzip(zip.blob);
    expect(strFromU8(entries['린온베이크_005.jpg'])).toBe('jpeg');
    expect(strFromU8(entries['린온베이크_004.jpg'])).toBe('data-p4');

    const { manifest } = await buildGptPackages({
      project,
      requestId: 'req-003',
      photos: photos.slice(0, 6),
      guides: [],
      image: { maxEdge: 2048, quality: 0.85, unifyJpeg: false },
      batchSize: null,
      io,
    });
    expect(manifest.photos[4].fileName).toBe('린온베이크_005.jpg');
  });
});
