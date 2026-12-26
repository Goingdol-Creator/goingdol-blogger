import { useEffect, useMemo, useRef, useState } from 'react';
import { hashBytes, uuid } from '../../services/id';
import { addPhoto, deletePhoto, getPhotoData, isQuotaError } from '../../services/storage';
import type { PhotoMeta, Project } from '../../types';
import { buildPublishZip, type PackageFile } from '../gpt-handoff/build-package';
import { ReadyFiles, formatSize } from '../shared/ReadyFiles';
import { makeThumb, sniffMime, toJpeg } from './image';
import {
  SUPPORTED_MIMES,
  assignNumbers,
  displayOrder,
  exportName,
  findDuplicates,
  nextLockedNumber,
} from './naming';

interface Props {
  project: Project;
  photos: PhotoMeta[];
  onProjectChange: (patch: Partial<Project>) => void;
  onPhotosChange: (next: PhotoMeta[]) => void;
  onPhotosAdded: (added: PhotoMeta[]) => void;
  onPhotoRemoved: (id: string) => void;
  onUnlock: () => void;
  onNext: () => void;
}

function Thumb({ data }: { data: ArrayBuffer }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [data]);
  return url ? <img src={url} alt="" loading="lazy" draggable={false} /> : <div className="thumb-empty" />;
}

function Lightbox({ photo, title, onClose }: { photo: PhotoMeta; title: string; onClose: () => void }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    let u: string | undefined;
    void getPhotoData(photo.id).then((data) => {
      if (!alive) return;
      u = URL.createObjectURL(new Blob([data], { type: photo.mimeType }));
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [photo]);
  return (
    <div className="lightbox" role="dialog" aria-label={title} onClick={onClose}>
      {url && <img src={url} alt={title} />}
      <p>
        {title} · 원본 {photo.originalName} · {photo.width}×{photo.height} · {formatSize(photo.size)}
      </p>
      <button className="btn" onClick={onClose}>
        닫기
      </button>
    </div>
  );
}

export function PhotoManager(props: Props) {
  const { project, photos, onProjectChange, onPhotosChange, onPhotosAdded, onPhotoRemoved, onUnlock, onNext } = props;
  const locked = project.photoNumbersLocked;
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [dragId, setDragId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PhotoMeta | null>(null);
  const [files, setFiles] = useState<PackageFile[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const ordered = useMemo(() => displayOrder(photos, locked), [photos, locked]);
  const numbers = useMemo(() => assignNumbers(photos, locked), [photos, locked]);
  const dups = useMemo(() => findDuplicates(photos), [photos]);
  const includedCount = numbers.size;
  const busy = progress !== null;

  const nameFor = (p: PhotoMeta): string | null => {
    const n = numbers.get(p.id);
    if (n == null) return null;
    return exportName(project.name, n, project.digits, project.unifyJpeg ? 'image/jpeg' : p.mimeType);
  };

  async function importFiles(list: FileList | null) {
    if (!list?.length || busy) return;
    const selected = Array.from(list);
    const failed: string[] = [];
    let nextOrder = photos.reduce((m, p) => Math.max(m, p.order), -1) + 1;
    let nextNumber = locked ? nextLockedNumber(photos) : null;

    for (const [i, file] of selected.entries()) {
      setProgress(`사진 불러오는 중 ${i + 1}/${selected.length}`);
      try {
        const data = await file.arrayBuffer();
        const mime = sniffMime(new Uint8Array(data, 0, Math.min(32, data.byteLength)));
        if (mime === 'image/heic') {
          failed.push(`${file.name}: HEIC/HEIF 사진은 처리할 수 없습니다. 사진 앱에서 JPEG로 내보낸 뒤 다시 선택해 주세요.`);
          continue;
        }
        if (!mime || !SUPPORTED_MIMES.includes(mime)) {
          failed.push(`${file.name}: 지원하지 않는 형식입니다. JPEG, PNG, WebP, GIF만 쓸 수 있습니다.`);
          continue;
        }
        const { thumb, width, height } = await makeThumb(new Blob([data], { type: mime }));
        const meta: PhotoMeta = {
          id: uuid(),
          projectId: project.id,
          originalName: file.name,
          mimeType: mime,
          size: data.byteLength,
          hash: hashBytes(new Uint8Array(data)),
          width,
          height,
          thumb,
          order: nextOrder++,
          excluded: false,
          lockedNumber: nextNumber == null ? null : nextNumber++,
          addedAt: Date.now(),
        };
        await addPhoto(meta, data);
        onPhotosAdded([meta]);
      } catch (e) {
        if (isQuotaError(e)) {
          failed.push('저장 공간이 부족해 나머지 사진을 불러오지 못했습니다. 끝난 작업을 삭제한 뒤 다시 시도해 주세요.');
          break;
        }
        failed.push(`${file.name}: ${e instanceof Error ? e.message : '불러오지 못했습니다.'}`);
      }
    }
    setErrors(failed);
    setProgress(null);
    onProjectChange({});
    if (fileInput.current) fileInput.current.value = '';
  }

  function reorder(next: PhotoMeta[]) {
    onPhotosChange(next.map((p, i) => (p.order === i ? p : { ...p, order: i })));
  }

  function move(id: string, delta: -1 | 1) {
    const i = ordered.findIndex((p) => p.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ordered.length) return;
    const next = [...ordered];
    [next[i], next[j]] = [next[j], next[i]];
    reorder(next);
  }

  function dropOn(targetId: string) {
    if (!dragId || dragId === targetId) return;
    const from = ordered.findIndex((p) => p.id === dragId);
    const to = ordered.findIndex((p) => p.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...ordered];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    reorder(next);
    setDragId(null);
  }

  function toggleExclude(p: PhotoMeta) {
    if (locked && !p.excluded) {
      const ok = confirm(
        `${p.lockedNumber}번은 이미 GPT에 전달한 번호입니다. 제외하면 본문의 사진 표시와 맞지 않을 수 있습니다. 그래도 제외할까요?`,
      );
      if (!ok) return;
    }
    const restoredNumber = locked && p.excluded && p.lockedNumber == null ? nextLockedNumber(photos) : p.lockedNumber;
    onPhotosChange(
      photos.map((x) => (x.id === p.id ? { ...x, excluded: !x.excluded, lockedNumber: restoredNumber } : x)),
    );
  }

  async function remove(p: PhotoMeta) {
    if (!confirm(`'${p.originalName}' 사진을 이 작업에서 삭제할까요? 기기의 원본 사진은 그대로 남습니다.`)) return;
    await deletePhoto(p.id);
    onPhotoRemoved(p.id);
  }

  function commitName() {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== project.name) onProjectChange({ name: trimmed });
    else setNameDraft(project.name);
  }

  function unlock() {
    const ok = confirm(
      '번호 고정을 풀면 순서 변경에 따라 번호가 다시 매겨집니다. 이미 GPT에 전달한 번호와 달라지므로 요청 ZIP을 다시 만들어 전달해야 합니다. 고정을 풀까요?',
    );
    if (ok) onUnlock();
  }

  async function makePublishZip() {
    if (busy) return;
    setErrors([]);
    try {
      const included = photos.filter((p) => numbers.has(p.id)).map((p) => ({ meta: p, number: numbers.get(p.id)! }));
      const file = await buildPublishZip({
        project,
        photos: included,
        image: { maxEdge: 0, quality: 0.92, unifyJpeg: project.unifyJpeg },
        io: { loadPhoto: getPhotoData, toJpeg },
        onProgress: (done, total) => setProgress(`발행용 ZIP 만드는 중 ${done}/${total}`),
      });
      setFiles([file]);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'ZIP을 만들지 못했습니다.']);
    } finally {
      setProgress(null);
    }
  }

  return (
    <section className="panel">
      <div className="toolbar">
        <label className={`btn primary${busy ? ' disabled' : ''}`}>
          사진 추가
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            disabled={busy}
            onChange={(e) => void importFiles(e.target.files)}
          />
        </label>
        <span className="summary">
          전체 {photos.length}장 · 내보낼 사진 {includedCount}장
          {photos.length - includedCount > 0 && ` · 제외 ${photos.length - includedCount}장`}
          {dups.size > 0 && ` · 중복 의심 ${dups.size}장`}
        </span>
        {progress && <span className="progress">{progress}</span>}
      </div>

      {errors.length > 0 && (
        <div className="notice error" role="alert">
          <ul>
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          <button className="btn ghost small" onClick={() => setErrors([])}>
            닫기
          </button>
        </div>
      )}

      {locked && (
        <div className="notice">
          <p>
            <strong>사진 번호가 고정되어 있습니다.</strong> GPT 전달 ZIP을 만든 뒤에는 순서를 바꿀 수 없고, 새로 추가한
            사진은 마지막 번호 다음 번호를 받습니다.
          </p>
          <button className="btn small" onClick={unlock}>
            번호 고정 풀기
          </button>
        </div>
      )}

      <div className="options">
        <label>
          파일명 앞부분
          <input
            value={nameDraft}
            disabled={locked}
            maxLength={40}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
          />
        </label>
        <label>
          번호 자릿수
          <select
            value={project.digits}
            disabled={locked}
            onChange={(e) => onProjectChange({ digits: Number(e.target.value) })}
          >
            {[2, 3, 4].map((d) => (
              <option key={d} value={d}>
                {d}자리
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={project.unifyJpeg}
            disabled={locked}
            onChange={(e) => onProjectChange({ unifyJpeg: e.target.checked })}
          />
          모두 JPG로 변환해 내보내기
        </label>
      </div>

      {photos.length === 0 ? (
        <p className="empty">‘사진 추가’를 눌러 사진 보관함이나 파일 앱에서 사진을 여러 장 선택하세요.</p>
      ) : (
        <ul className="photo-grid">
          {ordered.map((p, i) => {
            const number = numbers.get(p.id);
            const name = nameFor(p);
            return (
              <li
                key={p.id}
                className={`photo${p.excluded ? ' excluded' : ''}${dragId === p.id ? ' dragging' : ''}`}
                draggable={!locked}
                onDragStart={() => setDragId(p.id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(e) => !locked && e.preventDefault()}
                onDrop={() => dropOn(p.id)}
              >
                <button className="thumb" onClick={() => setPreview(p)} aria-label={`${name ?? p.originalName} 크게 보기`}>
                  <Thumb data={p.thumb} />
                  <span className="badge">{number ?? '제외'}</span>
                  {dups.has(p.id) && <span className="badge dup">중복 의심</span>}
                </button>
                <div className="photo-info">
                  <strong>{name ?? (p.lockedNumber != null ? `${p.lockedNumber}번 제외됨` : '제외됨')}</strong>
                  <span>{p.originalName}</span>
                </div>
                <div className="photo-actions">
                  {!locked && (
                    <>
                      <button className="btn small" onClick={() => move(p.id, -1)} disabled={i === 0} aria-label="앞으로 이동">
                        ◀
                      </button>
                      <button
                        className="btn small"
                        onClick={() => move(p.id, 1)}
                        disabled={i === ordered.length - 1}
                        aria-label="뒤로 이동"
                      >
                        ▶
                      </button>
                    </>
                  )}
                  <button className="btn small" onClick={() => toggleExclude(p)}>
                    {p.excluded ? '복원' : '제외'}
                  </button>
                  {p.lockedNumber == null && (
                    <button className="btn small ghost danger" onClick={() => void remove(p)}>
                      삭제
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {photos.length > 0 && (
        <div className="footer-actions">
          <button className="btn" onClick={() => void makePublishZip()} disabled={busy || includedCount === 0}>
            발행용 사진 ZIP 만들기
          </button>
          <button className="btn primary" onClick={onNext} disabled={includedCount === 0}>
            다음: GPT 전달 ›
          </button>
        </div>
      )}
      <ReadyFiles files={files} onClear={() => setFiles([])} />

      {preview && (
        <Lightbox photo={preview} title={nameFor(preview) ?? '제외된 사진'} onClose={() => setPreview(null)} />
      )}
    </section>
  );
}
