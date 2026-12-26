import { useState } from 'react';
import { copyHtml, copyText } from '../../services/clipboard';
import { downloadBlob } from '../../services/zip';
import type { Draft, Project } from '../../types';
import { tagLine } from '../draft-import/result-package';
import { htmlToPlainText } from '../draft-import/sanitize';
import { sanitizePrefix } from '../photos/naming';

interface Props {
  project: Project;
  draft: Draft | null;
  onProjectChange: (patch: Partial<Project>) => void;
  onGoTo: (tab: 'draft') => void;
}

export function PublishPanel({ project, draft, onProjectChange, onGoTo }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tags = draft ? tagLine(draft.tags) : '';
  const manualItems = draft?.campaignChecklist.filter((c) => c.status !== 'pass') ?? [];
  const published = project.status === 'published';
  function flash(key: string) {
    setCopied(key);
    setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 2000);
  }
  async function copy(key: string, value: string) {
    if (await copyText(value)) flash(key);
    else setError('복사하지 못했습니다. 글자를 직접 선택해 복사해 주세요.');
  }
  async function copyBody() {
    if (!draft) return;
    if (await copyHtml(draft.editedHtml, htmlToPlainText(draft.editedHtml))) flash('body');
    else setError('서식 복사에 실패했습니다. blog.html을 저장해 열어서 복사해 주세요.');
  }

  if (!draft) {
    return (
      <section className="panel">
        <p className="empty">아직 불러온 글이 없습니다. 먼저 GPT 결과를 불러와 주세요.</p>
        <div className="footer-actions">
          <button className="btn primary" onClick={() => onGoTo('draft')}>
            3. 결과 불러오기로
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel publish">
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button className="btn ghost small" onClick={() => setError(null)}>
            닫기
          </button>
        </div>
      )}

      <ol className="steps">
        <li>
          <h2>제목</h2>
          <div className="step-row">
            <span className="step-value">{draft.selectedTitle || '제목이 비어 있습니다'}</span>
            <button className="btn" disabled={!draft.selectedTitle} onClick={() => void copy('title', draft.selectedTitle)}>
              {copied === 'title' ? '복사됨' : '제목 복사'}
            </button>
          </div>
        </li>

        <li>
          <h2>본문</h2>
          <div className="toolbar">
            <button className="btn primary" onClick={() => void copyBody()}>
              {copied === 'body' ? '복사됨' : '서식 본문 복사'}
            </button>
            <button
              className="btn"
              onClick={() =>
                downloadBlob(new Blob([draft.editedHtml], { type: 'text/html' }), `${sanitizePrefix(project.name)}_blog.html`)
              }
            >
              blog.html 저장
            </button>
          </div>
        </li>

        <li>
          <h2>태그</h2>
          {tags ? (
            <div className="step-row">
              <span className="step-value">{tags}</span>
              <button className="btn" onClick={() => void copy('tags', tags)}>
                {copied === 'tags' ? '복사됨' : '태그 복사'}
              </button>
            </div>
          ) : (
            <p className="hint">태그가 없습니다.</p>
          )}
        </li>

        <li>
          <h2>주제</h2>
          <p className="step-value">{draft.category || '정해진 주제가 없습니다'}</p>
        </li>

        {(draft.verificationNotes.length > 0 || manualItems.length > 0) && (
          <li>
            <h2>발행 전에 확인할 것</h2>
            <ul className="notes">
              {manualItems.map((c, i) => (
                <li key={`c${i}`}>
                  {c.label}
                  {c.note && ` — ${c.note}`}
                </li>
              ))}
              {draft.verificationNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </li>
        )}

      </ol>

      <details className="preview-md">
        <summary>iPad에서 네이버 블로그에 올리는 순서</summary>
        <ol className="howto">
          <li>‘1. 사진 관리’에서 발행용 사진 ZIP을 만들어 저장하고, 파일 앱에서 눌러 압축을 풉니다.</li>
          <li>Safari에서 네이버 블로그를 데스크톱 웹사이트(PC 모드)로 엽니다.</li>
          <li>제목과 서식 본문을 붙여넣습니다.</li>
          <li>[사진 n 삽입] 자리마다 ‘파일 선택’으로 같은 번호의 사진을 넣습니다. 사진 보관함이 아니라 파일 앱에서 골라야 파일명이 유지됩니다.</li>
          <li>태그와 ‘4. 썸네일’에서 저장한 이미지를 넣고 남은 [사진 n 삽입] 줄을 지웁니다.</li>
          <li>지도, 공정위 문구처럼 직접 넣어야 하는 항목을 확인한 뒤 발행합니다.</li>
        </ol>
      </details>

      <div className="footer-actions">
        <button
          className={`btn${published ? '' : ' primary'}`}
          onClick={() => onProjectChange({ status: published ? 'ready' : 'published' })}
        >
          {published ? '발행 완료 표시 풀기' : '발행 완료로 표시'}
        </button>
      </div>
    </section>
  );
}
