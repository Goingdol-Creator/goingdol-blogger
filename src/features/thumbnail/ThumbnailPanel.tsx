import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getPhotoData } from '../../services/storage';
import type { Draft, PhotoMeta, Project, ThumbLine, ThumbView, Thumbnail } from '../../types';
import type { PackageFile } from '../gpt-handoff/build-package';
import { loadWorkingCanvas, sniffMime } from '../photos/image';
import { SUPPORTED_MIMES, assignNumbers, displayOrder, sanitizePrefix } from '../photos/naming';
import { ReadyFiles } from '../shared/ReadyFiles';
import { DEFAULT_VIEW, MAX_SCALE, TEMPLATE, clampView, drawThumbnail, fontFor, linesFromSuggestion } from './render';

interface Props {
  project: Project;
  photos: PhotoMeta[];
  draft: Draft | null;
  thumbnail: Thumbnail | null;
  onThumbnailChange: (next: Thumbnail) => void;
  onProjectChange: (patch: Partial<Project>) => void;
}

function Thumb({ data }: { data: ArrayBuffer }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [data]);
  return url ? <img src={url} alt="" loading="lazy" draggable={false} /> : null;
}

export function ThumbnailPanel({ project, photos, draft, thumbnail, onThumbnailChange, onProjectChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [fontReady, setFontReady] = useState(false);
  const [fontFailed, setFontFailed] = useState(false);
  const [shrunk, setShrunk] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<PackageFile[]>([]);
  const [saving, setSaving] = useState(false);

  const numbers = useMemo(() => assignNumbers(photos, project.photoNumbersLocked), [photos, project.photoNumbersLocked]);
  const choices = useMemo(
    () => displayOrder(photos, project.photoNumbersLocked).filter((p) => numbers.has(p.id)),
    [photos, project.photoNumbersLocked, numbers],
  );
  const suggestion = draft?.thumbnailSuggestion ?? null;
  const suggestedPhotoId = useMemo(
    () => choices.find((p) => numbers.get(p.id) === suggestion?.photoNumber)?.id ?? null,
    [choices, numbers, suggestion],
  );

  // 저장된 편집이 없으면 GPT 추천(없으면 빈 줄)으로 시작한다. 사용자가 무언가 바꿀 때 처음 저장된다.
  const thumb: Thumbnail = useMemo(
    () =>
      thumbnail ?? {
        projectId: project.id,
        photoId: suggestedPhotoId,
        customPhoto: null,
        lines: linesFromSuggestion(suggestion),
        view: DEFAULT_VIEW,
        dim: TEMPLATE.defaultDim,
        confirmed: false,
        png: null,
      },
    [thumbnail, project.id, suggestedPhotoId, suggestion],
  );

  /** 무엇이든 고치면 확정이 풀린다. */
  const change = (patch: Partial<Thumbnail>) => {
    onThumbnailChange({ ...thumb, ...patch, confirmed: false, png: null });
    setFiles([]);
  };

  // 배경 사진을 작업용 크기로 줄여 둔다. 끌어서 옮길 때마다 원본을 다시 그리지 않기 위해서다.
  const customData = thumb.customPhoto?.data;
  const customMime = thumb.customPhoto?.mimeType;
  useEffect(() => {
    let alive = true;
    setSource(null);
    void (async () => {
      try {
        let blob: Blob | null = null;
        if (customData && customMime) blob = new Blob([customData], { type: customMime });
        else if (thumb.photoId) {
          const meta = photos.find((p) => p.id === thumb.photoId);
          if (meta) blob = new Blob([await getPhotoData(meta.id)], { type: meta.mimeType });
        }
        if (!blob) return;
        const canvas = await loadWorkingCanvas(blob, 2160);
        if (alive) setSource(canvas);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : '사진을 열 수 없습니다.');
      }
    })();
    return () => {
      alive = false;
    };
    // photos는 사진 id가 바뀔 때만 다시 볼 필요가 있다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumb.photoId, customData, customMime]);

  // 쓰인 글자의 폰트 조각을 미리 불러온다. 실패하면 기기 기본 글꼴로 그리고 알린다.
  const allText = thumb.lines.map((l) => l.text).join('') + '한글';
  useEffect(() => {
    let alive = true;
    document.fonts
      .load(fontFor(72), allText)
      .then((loaded) => {
        if (!alive) return;
        setFontFailed(loaded.length === 0);
        setFontReady(true);
      })
      .catch(() => {
        if (!alive) return;
        setFontFailed(true);
        setFontReady(true);
      });
    return () => {
      alive = false;
    };
  }, [allText]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !fontReady) return;
    const result = drawThumbnail(ctx, TEMPLATE.size, {
      image: source,
      imageW: source?.width ?? 0,
      imageH: source?.height ?? 0,
      view: thumb.view,
      dim: thumb.dim,
      lines: thumb.lines,
    });
    setShrunk((prev) => (prev.join() === result.join() ? prev : result));
  }, [source, thumb.view, thumb.dim, thumb.lines, fontReady]);

  const setView = (view: ThumbView) => {
    if (!source) return;
    change({ view: clampView(source.width, source.height, view) });
  };

  /* 사진 옮기기(한 손가락·마우스)와 확대(두 손가락). */
  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !source) return;
    const inner = e.currentTarget.getBoundingClientRect().width * (1 - TEMPLATE.frame * 2);
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId);
    if (others.length === 0) {
      setView({
        ...thumb.view,
        offsetX: thumb.view.offsetX + (e.clientX - prev.x) / inner,
        offsetY: thumb.view.offsetY + (e.clientY - prev.y) / inner,
      });
    } else {
      const other = others[0][1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 0) setView({ ...thumb.view, scale: thumb.view.scale * (after / before) });
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(e.pointerId);
  }

  const setLine = (i: number, patch: Partial<ThumbLine>) =>
    change({ lines: thumb.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  async function uploadCustom(list: FileList | null) {
    const file = list?.[0];
    if (!file) return;
    const data = await file.arrayBuffer();
    const mime = sniffMime(new Uint8Array(data, 0, Math.min(32, data.byteLength)));
    if (!mime || !SUPPORTED_MIMES.includes(mime)) {
      setError(
        mime === 'image/heic'
          ? 'HEIC/HEIF 사진은 처리할 수 없습니다. 사진 앱에서 JPEG로 내보낸 뒤 다시 선택해 주세요.'
          : '지원하지 않는 형식입니다. JPEG, PNG, WebP, GIF만 쓸 수 있습니다.',
      );
      return;
    }
    setError(null);
    change({ photoId: null, customPhoto: { data, mimeType: mime, name: file.name }, view: DEFAULT_VIEW });
  }

  function resetToSuggestion() {
    if (!confirm('사진과 문구를 GPT 추천으로 되돌릴까요? 지금 고친 내용은 사라집니다.')) return;
    change({ photoId: suggestedPhotoId, customPhoto: null, lines: linesFromSuggestion(suggestion), view: DEFAULT_VIEW });
  }

  async function confirmAndSave() {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    setError(null);
    try {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('PNG를 만들지 못했습니다.');
      setFiles([{ name: `${sanitizePrefix(project.name)}_썸네일.png`, blob }]);
      onThumbnailChange({ ...thumb, confirmed: true, png: await blob.arrayBuffer() });
      const advance = ['photos', 'writing', 'draft', 'thumbnail'].includes(project.status);
      onProjectChange(advance ? { status: 'ready' } : {});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PNG를 만들지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const hasPhoto = thumb.photoId != null || thumb.customPhoto != null;
  const hasText = thumb.lines.some((l) => l.text.trim());

  return (
    <section className="panel thumb-panel">
      <div className="thumb-stage">
        <canvas
          ref={canvasRef}
          width={TEMPLATE.size}
          height={TEMPLATE.size}
          className="thumb-canvas"
          aria-label="썸네일 미리보기. 끌어서 사진 위치를 옮길 수 있습니다."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <p className="hint">사진을 끌어서 옮기고, 두 손가락이나 아래 막대로 확대합니다.</p>
        <label className="slider">
          확대
          <input
            type="range"
            min={1}
            max={MAX_SCALE}
            step={0.01}
            value={thumb.view.scale}
            disabled={!source}
            onChange={(e) => setView({ ...thumb.view, scale: Number(e.target.value) })}
          />
        </label>
        <label className="slider">
          어둡게
          <input
            type="range"
            min={0}
            max={0.8}
            step={0.01}
            value={thumb.dim}
            onChange={(e) => change({ dim: Number(e.target.value) })}
          />
        </label>
      </div>

      <div className="thumb-controls">
        {thumb.confirmed ? (
          <div className="notice">
            <p>
              <strong>확정된 썸네일입니다.</strong> 고치면 확정이 풀리고 다시 저장할 수 있습니다.
            </p>
          </div>
        ) : (
          suggestion &&
          !thumbnail && (
            <div className="notice">
              <p>GPT가 추천한 사진과 문구를 넣어 두었습니다. 초안이니 직접 확인하고 고쳐 주세요.</p>
            </div>
          )
        )}
        {error && (
          <div className="notice error" role="alert">
            <p>{error}</p>
          </div>
        )}
        {fontFailed && (
          <div className="notice error" role="alert">
            <p>썸네일 글꼴(Noto Sans KR)을 불러오지 못해 기기 기본 글꼴로 표시했습니다. 새로고침한 뒤 다시 확인해 주세요.</p>
          </div>
        )}

        <h2>문구</h2>
        <ul className="line-list">
          {thumb.lines.map((line, i) => (
            <li key={i}>
              <input
                value={line.text}
                placeholder={`${i + 1}번째 줄`}
                aria-label={`${i + 1}번째 줄 문구`}
                onChange={(e) => setLine(i, { text: e.target.value })}
              />
              <div className="seg" role="group" aria-label="글자 색">
                <button aria-pressed={line.color === 'white'} onClick={() => setLine(i, { color: 'white' })}>
                  흰색
                </button>
                <button className="pink" aria-pressed={line.color === 'pink'} onClick={() => setLine(i, { color: 'pink' })}>
                  분홍
                </button>
              </div>
              <div className="seg" role="group" aria-label="글자 크기">
                <button aria-pressed={line.size === 'large'} onClick={() => setLine(i, { size: 'large' })}>
                  크게
                </button>
                <button aria-pressed={line.size === 'small'} onClick={() => setLine(i, { size: 'small' })}>
                  작게
                </button>
              </div>
              <button
                className="btn small ghost danger"
                aria-label={`${i + 1}번째 줄 삭제`}
                onClick={() => change({ lines: thumb.lines.filter((_, j) => j !== i) })}
              >
                삭제
              </button>
              {shrunk.includes(i) && <p className="line-warn">글자가 폭을 넘어 이 줄만 자동으로 줄였습니다. 줄을 나누면 원래 크기로 돌아옵니다.</p>}
            </li>
          ))}
        </ul>
        <div className="toolbar">
          <button
            className="btn"
            disabled={thumb.lines.length >= TEMPLATE.maxLines}
            onClick={() => change({ lines: [...thumb.lines, { text: '', color: 'white', size: 'large' }] })}
          >
            줄 추가
          </button>
          {suggestion && (
            <button className="btn ghost" onClick={resetToSuggestion}>
              GPT 추천으로 되돌리기
            </button>
          )}
        </div>

        <h2>사진</h2>
        <div className="toolbar">
          <label className="btn">
            다른 사진 올리기
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void uploadCustom(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          {thumb.customPhoto && <span className="summary">따로 올린 사진 사용 중: {thumb.customPhoto.name}</span>}
        </div>
        {choices.length > 0 && (
          <ul className="thumb-choices">
            {choices.map((p) => {
              const n = numbers.get(p.id)!;
              const selected = !thumb.customPhoto && thumb.photoId === p.id;
              return (
                <li key={p.id}>
                  <button
                    className={`thumb${selected ? ' selected' : ''}`}
                    aria-pressed={selected}
                    aria-label={`${n}번 사진`}
                    onClick={() => change({ photoId: p.id, customPhoto: null, view: DEFAULT_VIEW })}
                  >
                    <Thumb data={p.thumb} />
                    <span className="badge">{n}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="footer-actions start">
          <button className="btn primary" onClick={() => void confirmAndSave()} disabled={!hasPhoto || !hasText || !fontReady || saving}>
            썸네일 확정 및 PNG 만들기
          </button>
          {(!hasPhoto || !hasText) && <span className="summary">사진과 문구를 모두 넣어야 확정할 수 있습니다.</span>}
        </div>
        <ReadyFiles files={files} onClear={() => setFiles([])} />
      </div>
    </section>
  );
}
