import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';

/**
 * 파일을 하나씩 흘려 넣는 ZIP 생성기.
 * 사진은 이미 압축된 형식이므로 다시 압축하지 않고 그대로 담는다.
 */
export class ZipBuilder {
  private chunks: Uint8Array[] = [];
  private names = new Set<string>();
  private zip: Zip;
  private done: Promise<void>;

  constructor() {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    this.done = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.zip = new Zip((err, chunk, final) => {
      if (err) return reject(err);
      this.chunks.push(chunk);
      if (final) resolve();
    });
  }

  private register(path: string): string {
    const name = path.normalize('NFC');
    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error(`ZIP에 넣을 수 없는 경로입니다: ${path}`);
    }
    if (this.names.has(name)) throw new Error(`ZIP 안에 같은 이름의 파일이 있습니다: ${name}`);
    this.names.add(name);
    return name;
  }

  addStored(path: string, data: Uint8Array): void {
    const file = new ZipPassThrough(this.register(path));
    this.zip.add(file);
    file.push(data, true);
  }

  addText(path: string, text: string): void {
    const file = new ZipDeflate(this.register(path), { level: 6 });
    this.zip.add(file);
    file.push(strToU8(text), true);
  }

  async finish(): Promise<Blob> {
    this.zip.end();
    await this.done;
    const blob = new Blob(this.chunks as BlobPart[], { type: 'application/zip' });
    this.chunks = [];
    return blob;
  }
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // iPad Safari는 다운로드 시작이 늦을 수 있어 바로 해제하지 않는다.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function canShareFile(blob: Blob, fileName: string): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([blob], fileName, { type: blob.type })] });
  } catch {
    return false;
  }
}

export async function shareFile(blob: Blob, fileName: string): Promise<void> {
  await navigator.share({ files: [new File([blob], fileName, { type: blob.type })] });
}
