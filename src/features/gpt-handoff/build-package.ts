import { buildRequestManifest } from '../../services/package-schema';
import { ZipBuilder } from '../../services/zip';
import type { GuideFile, ManifestPhoto, PhotoMeta, Project, RequestManifest, RequestMemo } from '../../types';
import { exportName, sanitizePrefix } from '../photos/naming';
import { buildRequestMd } from './request-md';

export interface NumberedPhoto {
  meta: Pick<PhotoMeta, 'id' | 'mimeType' | 'width' | 'height'>;
  number: number;
}

export interface ImageOption {
  /** 긴 변 최대 픽셀. 0이면 크기를 줄이지 않는다. */
  maxEdge: number;
  quality: number;
  /** 모든 사진을 실제 JPEG로 변환한다. */
  unifyJpeg: boolean;
}

export interface PackageFile {
  name: string;
  blob: Blob;
}

/** 브라우저 의존 기능(저장소 읽기, 캔버스 변환)은 밖에서 넣어 준다. */
export interface PackageIo {
  loadPhoto(id: string): Promise<ArrayBuffer>;
  toJpeg(blob: Blob, maxEdge: number, quality: number): Promise<Uint8Array>;
}

type ProjectInfo = Pick<Project, 'id' | 'name' | 'memoMode' | 'digits'> & RequestMemo;

function needsReencode(p: NumberedPhoto, opt: ImageOption): boolean {
  if (opt.unifyJpeg && p.meta.mimeType !== 'image/jpeg') return true;
  return opt.maxEdge > 0 && Math.max(p.meta.width, p.meta.height) > opt.maxEdge;
}

function outputMime(p: NumberedPhoto, opt: ImageOption): string {
  return needsReencode(p, opt) ? 'image/jpeg' : p.meta.mimeType;
}

export function plannedFileNames(
  project: Pick<Project, 'name' | 'digits'>,
  photos: NumberedPhoto[],
  opt: ImageOption,
): ManifestPhoto[] {
  return [...photos]
    .sort((a, b) => a.number - b.number)
    .map((p) => ({ number: p.number, fileName: exportName(project.name, p.number, project.digits, outputMime(p, opt)) }));
}

async function photoBytes(p: NumberedPhoto, opt: ImageOption, io: PackageIo): Promise<Uint8Array> {
  const data = await io.loadPhoto(p.meta.id);
  if (!needsReencode(p, opt)) return new Uint8Array(data);
  return io.toJpeg(new Blob([data], { type: p.meta.mimeType }), opt.maxEdge, opt.quality);
}

function uniqueGuideNames(guides: GuideFile[]): string[] {
  const used = new Set<string>();
  return guides.map((g) => {
    const clean = g.name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || '가이드';
    const dot = clean.lastIndexOf('.');
    const base = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let name = clean;
    for (let i = 2; used.has(name); i++) name = `${base}_${i}${ext}`;
    used.add(name);
    return name;
  });
}

/**
 * GPT 전달용 ZIP을 만든다. batchSize가 있으면 같은 번호를 유지한 채 여러 ZIP으로 나눈다.
 * 분할본마다 작성요청.md와 request.json(전체 사진 목록 포함)을 함께 넣는다.
 */
export async function buildGptPackages(input: {
  project: ProjectInfo;
  requestId: string;
  photos: NumberedPhoto[];
  guides: GuideFile[];
  image: ImageOption;
  batchSize: number | null;
  io: PackageIo;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ files: PackageFile[]; manifest: RequestManifest; requestMd: string }> {
  const { project, io } = input;
  const photos = [...input.photos].sort((a, b) => a.number - b.number);
  if (photos.length === 0) throw new Error('내보낼 사진이 없습니다.');

  const names = plannedFileNames(project, photos, input.image);
  const nameOf = new Map(names.map((n) => [n.number, n.fileName]));
  const guideNames = uniqueGuideNames(input.guides);
  const createdAt = new Date();
  const base = {
    projectId: project.id,
    requestId: input.requestId,
    projectName: project.name,
    memoMode: project.memoMode,
    photos: names,
    guideFiles: guideNames,
    createdAt,
  };
  const fullManifest = buildRequestManifest(base);
  const fullMd = buildRequestMd(fullManifest, project);

  const size = input.batchSize && input.batchSize > 0 ? input.batchSize : photos.length;
  const total = Math.ceil(photos.length / size);
  const prefix = sanitizePrefix(project.name);
  const files: PackageFile[] = [];
  let done = 0;

  for (let i = 0; i < total; i++) {
    const chunk = photos.slice(i * size, (i + 1) * size);
    const manifest =
      total === 1
        ? fullManifest
        : buildRequestManifest({ ...base, part: { index: i + 1, total, photoNumbers: chunk.map((p) => p.number) } });
    const zip = new ZipBuilder();
    zip.addText('작성요청.md', total === 1 ? fullMd : buildRequestMd(manifest, project));
    zip.addText('request.json', JSON.stringify(manifest, null, 2));
    for (const p of chunk) {
      zip.addStored(`photos/${nameOf.get(p.number)}`, await photoBytes(p, input.image, io));
      input.onProgress?.(++done, photos.length);
    }
    if (i === 0) {
      input.guides.forEach((g, gi) => zip.addStored(`guide/${guideNames[gi]}`, new Uint8Array(g.data)));
    }
    const name = total === 1 ? `${prefix}_작성요청.zip` : `${prefix}_작성요청_${i + 1}of${total}.zip`;
    files.push({ name, blob: await zip.finish() });
  }

  return { files, manifest: fullManifest, requestMd: fullMd };
}

/** 발행용 사진 ZIP. 번호가 붙은 사진만 담는다. */
export async function buildPublishZip(input: {
  project: Pick<Project, 'name' | 'digits'>;
  photos: NumberedPhoto[];
  image: ImageOption;
  io: PackageIo;
  onProgress?: (done: number, total: number) => void;
}): Promise<PackageFile> {
  const photos = [...input.photos].sort((a, b) => a.number - b.number);
  if (photos.length === 0) throw new Error('내보낼 사진이 없습니다.');
  const names = plannedFileNames(input.project, photos, input.image);
  const zip = new ZipBuilder();
  for (const [i, p] of photos.entries()) {
    zip.addStored(names[i].fileName, await photoBytes(p, input.image, input.io));
    input.onProgress?.(i + 1, photos.length);
  }
  return { name: `${sanitizePrefix(input.project.name)}_발행용사진.zip`, blob: await zip.finish() };
}
