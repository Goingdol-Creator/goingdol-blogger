import type { ThumbLine, ThumbView, ThumbnailSuggestion } from '../../types';

/**
 * 고잉돌 블로그 썸네일 템플릿. 기존 썸네일(540×540) 세 장을 재서 얻은 값이며 캔버스 크기에 대한 비율로 둔다.
 * 흰 테두리 20px, 큰 글자 약 70.6px(줄 높이 98px), 작은 글자 약 54.3px(줄 높이 82px), 분홍 #ffa6ca, Noto Sans KR SemiBold.
 */
export const TEMPLATE = {
  size: 1080,
  frame: 20 / 540,
  /** 흰 테두리 가장 바깥의 옅은 회색 선. 기존 썸네일과 같은 굵기와 색이다. */
  outline: 3.3 / 540,
  outlineColor: '#eeeeee',
  fontFamily: 'Noto Sans KR',
  fontWeight: 600,
  large: 70.6 / 540,
  small: 54.3 / 540,
  /** 한 줄이 차지하는 높이. */
  box: { large: 98 / 540, small: 82 / 540 },
  /** 테두리 안쪽에서 글자까지 남기는 좌우 여백. */
  textMargin: 8 / 540,
  white: '#ffffff',
  pink: '#ffa6ca',
  defaultDim: 0.5,
  /** 글자 뒤 그림자: 흐리고 옅고 넓게 퍼진다. */
  shadowBlur: 28 / 540,
  shadowColor: 'rgba(0, 0, 0, 0.65)',
  maxLines: 5,
} as const;

export const DEFAULT_VIEW: ThumbView = { scale: 1, offsetX: 0, offsetY: 0 };
export const MAX_SCALE = 4;

export const fontFor = (px: number) => `${TEMPLATE.fontWeight} ${px}px "${TEMPLATE.fontFamily}", sans-serif`;

/** GPT 추천을 줄 목록으로 바꾼다. 추천이 없으면 빈 줄 세 개(흰색, 흰색, 분홍)로 시작한다. */
export function linesFromSuggestion(suggestion: ThumbnailSuggestion | null): ThumbLine[] {
  const lines: ThumbLine[] = [];
  for (const text of suggestion?.titleLines ?? []) lines.push({ text, color: 'white', size: 'large' });
  if (suggestion?.accentText) lines.push({ text: suggestion.accentText, color: 'pink', size: 'large' });
  if (lines.length > 0) return lines.slice(0, TEMPLATE.maxLines);
  return [
    { text: '', color: 'white', size: 'large' },
    { text: '', color: 'white', size: 'large' },
    { text: '', color: 'pink', size: 'large' },
  ];
}

/** 사진이 테두리 안쪽을 항상 가득 채우도록 확대와 위치를 제한한다. 위치는 안쪽 한 변 길이에 대한 비율이다. */
export function clampView(imageW: number, imageH: number, view: ThumbView): ThumbView {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale));
  const cover = Math.max(1 / imageW, 1 / imageH) * scale;
  const maxX = (imageW * cover - 1) / 2;
  const maxY = (imageH * cover - 1) / 2;
  return {
    scale,
    offsetX: Math.min(maxX, Math.max(-maxX, view.offsetX)),
    offsetY: Math.min(maxY, Math.max(-maxY, view.offsetY)),
  };
}

/** 안쪽 영역(한 변 inner) 기준으로 사진을 그릴 위치와 크기. */
export function photoRect(imageW: number, imageH: number, inner: number, view: ThumbView) {
  const v = clampView(imageW, imageH, view);
  const cover = Math.max(inner / imageW, inner / imageH) * v.scale;
  const w = imageW * cover;
  const h = imageH * cover;
  return { x: (inner - w) / 2 + v.offsetX * inner, y: (inner - h) / 2 + v.offsetY * inner, w, h };
}

export interface DrawInput {
  image: CanvasImageSource | null;
  imageW: number;
  imageH: number;
  view: ThumbView;
  dim: number;
  lines: ThumbLine[];
}

/** 썸네일을 그린다. 폭을 넘쳐 글자를 줄인 줄의 번호(0부터)를 돌려준다. */
export function drawThumbnail(ctx: CanvasRenderingContext2D, size: number, input: DrawInput): number[] {
  const frame = Math.round(size * TEMPLATE.frame);
  const inner = size - frame * 2;
  const outline = size * TEMPLATE.outline;
  ctx.fillStyle = TEMPLATE.outlineColor;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(outline, outline, size - outline * 2, size - outline * 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(frame, frame, inner, inner);
  ctx.clip();
  if (input.image && input.imageW > 0 && input.imageH > 0) {
    const r = photoRect(input.imageW, input.imageH, inner, input.view);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(input.image, frame + r.x, frame + r.y, r.w, r.h);
  } else {
    ctx.fillStyle = '#bdbdbd';
    ctx.fillRect(frame, frame, inner, inner);
  }
  ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, input.dim))})`;
  ctx.fillRect(frame, frame, inner, inner);
  ctx.restore();

  const visible = input.lines.map((line, index) => ({ line, index })).filter(({ line }) => line.text.trim());
  const boxes = visible.map(({ line }) => size * TEMPLATE.box[line.size]);
  const maxWidth = inner - size * TEMPLATE.textMargin * 2;
  const shrunk: number[] = [];
  let top = (size - boxes.reduce((a, b) => a + b, 0)) / 2;

  ctx.save();
  ctx.shadowColor = TEMPLATE.shadowColor;
  ctx.shadowBlur = size * TEMPLATE.shadowBlur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  visible.forEach(({ line, index }, i) => {
    const text = line.text.trim();
    let px = size * TEMPLATE[line.size];
    ctx.font = fontFor(px);
    const width = ctx.measureText(text).width;
    if (width > maxWidth) {
      px *= maxWidth / width;
      ctx.font = fontFor(px);
      shrunk.push(index);
    }
    // 한글 글자의 실제 높이 가운데가 줄 가운데에 오도록 기준선을 잡는다.
    const ref = ctx.measureText('한글');
    const baseline = top + boxes[i] / 2 + (ref.actualBoundingBoxAscent - ref.actualBoundingBoxDescent) / 2;
    ctx.fillStyle = TEMPLATE[line.color];
    ctx.fillText(text, size / 2, baseline);
    top += boxes[i];
  });
  ctx.restore();
  return shrunk;
}
