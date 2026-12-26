import { canShareFile, downloadBlob, shareFile } from '../../services/zip';
import type { PackageFile } from '../gpt-handoff/build-package';

export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 만들어진 파일 목록. iPad Safari는 연속 자동 다운로드를 막을 수 있어 파일마다 직접 누르게 한다. */
export function ReadyFiles({ files, onClear }: { files: PackageFile[]; onClear: () => void }) {
  if (files.length === 0) return null;
  return (
    <div className="ready">
      <div className="ready-head">
        <strong>파일 준비 완료</strong>
        <button className="btn ghost small" onClick={onClear}>
          닫기
        </button>
      </div>
      <ul>
        {files.map((f) => (
          <li key={f.name}>
            <span className="file-name">
              {f.name} <em>{formatSize(f.blob.size)}</em>
            </span>
            <span className="row">
              <button className="btn primary small" onClick={() => downloadBlob(f.blob, f.name)}>
                저장
              </button>
              {canShareFile(f.blob, f.name) && (
                <button className="btn small" onClick={() => void shareFile(f.blob, f.name).catch(() => {})}>
                  공유
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
