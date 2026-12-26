/** 파일 확장자가 아니라 실제 내용으로 형식을 판별한다. */
export function sniffMime(head: Uint8Array): string | null {
  const b = head;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 6 && ascii(0, 4) === 'GIF8') return 'image/gif';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
  }
  return null;
}

// iPad Safari는 이보다 큰 캔버스를 조용히 빈 화면으로 만든다.
const MAX_CANVAS_PIXELS = 16_000_000;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 열 수 없습니다. 파일이 손상되었을 수 있습니다.'));
    img.src = url;
  });
}

/**
 * 이미지를 캔버스에 그려 다시 인코딩한다.
 * 브라우저가 EXIF 방향을 적용해 그리므로 결과는 미리보기와 같은 방향이 된다.
 */
async function render(
  blob: Blob,
  maxEdge: number,
  quality: number,
): Promise<{ blob: Blob; sourceWidth: number; sourceHeight: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('이미지 크기를 읽을 수 없습니다.');
    let scale = maxEdge > 0 ? Math.min(1, maxEdge / Math.max(w, h)) : 1;
    if (w * h * scale * scale > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (w * h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('캔버스를 만들 수 없습니다.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    canvas.width = canvas.height = 0;
    if (!out) throw new Error('이미지를 변환하지 못했습니다. 메모리가 부족할 수 있습니다.');
    return { blob: out, sourceWidth: w, sourceHeight: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function makeThumb(blob: Blob, maxEdge = 360): Promise<{ thumb: ArrayBuffer; width: number; height: number }> {
  const r = await render(blob, maxEdge, 0.7);
  return { thumb: await r.blob.arrayBuffer(), width: r.sourceWidth, height: r.sourceHeight };
}

export async function toJpeg(blob: Blob, maxEdge: number, quality: number): Promise<Uint8Array> {
  const r = await render(blob, maxEdge, quality);
  return new Uint8Array(await r.blob.arrayBuffer());
}

/** 화면에서 반복해 그릴 수 있도록 사진을 작업용 캔버스로 줄여 둔다. 방향(EXIF)이 적용된 상태다. */
export async function loadWorkingCanvas(blob: Blob, maxEdge: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('이미지 크기를 읽을 수 없습니다.');
    const scale = Math.min(1, maxEdge / Math.max(w, h), Math.sqrt(MAX_CANVAS_PIXELS / (w * h)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('캔버스를 만들 수 없습니다.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
