import { useEffect, useMemo, useState } from 'react';
import { copyHtml, copyText } from '../../services/clipboard';
import { downloadBlob } from '../../services/zip';
import type { ChecklistStatus, Draft, PhotoMeta, Project } from '../../types';
import { numberRanges } from '../gpt-handoff/request-md';
import { assignNumbers, sanitizePrefix } from '../photos/naming';
import {
  ResultError,
  buildDraft,
  checkPhotos,
  decoratePlaceholders,
  parseMetadata,
  readResultZip,
  fitTags,
  tagLine,
} from './result-package';
import { htmlToPlainText, sanitizeBlogHtml } from './sanitize';

interface Props {
  project: Project;
  photos: PhotoMeta[];
  draft: Draft | null;
  onDraftChange: (next: Draft) => void;
  onProjectChange: (patch: Partial<Project>) => void;
}

const STATUS_TEXT: Record<ChecklistStatus, string> = {
  pass: '지킴',
  fail: '못 지킴',
  manual: '직접 넣기',
  unknown: '확인 필요',
};

const numberText = (numbers: number[]) => numbers.join(', ');

/** 사진 번호 → 썸네일 주소. 화면을 떠날 때 해제한다. */
function useThumbUrls(photos: PhotoMeta[], numbers: Map<string, number>): Map<number, string> {
  const [urls, setUrls] = useState(new Map<number, string>());
  useEffect(() => {
    const next = new Map<number, string>();
    for (const p of photos) {
      const n = numbers.get(p.id);
      if (n != null) next.set(n, URL.createObjectURL(new Blob([p.thumb], { type: 'image/jpeg' })));
    }
    setUrls(next);
    return () => next.forEach((u) => URL.revokeObjectURL(u));
  }, [photos, numbers]);
  return urls;
}

export function DraftPanel({ project, photos, draft, onDraftChange, onProjectChange }: Props) {
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [mode, setMode] = useState<'preview' | 'html'>('preview');
  const [htmlText, setHtmlText] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const numbers = useMemo(() => assignNumbers(photos, project.photoNumbersLocked), [photos, project.photoNumbersLocked]);
  const available = useMemo(() => [...numbers.values()], [numbers]);
  const thumbUrls = useThumbUrls(photos, numbers);

  useEffect(() => {
    setHtmlText(draft?.editedHtml ?? '');
  }, [draft?.editedHtml]);

  const check = useMemo(
    () => (draft ? checkPhotos(draft.editedHtml, available, draft.requestId ? draft.photoNumbersUsed : null) : null),
    [draft, available],
  );
  const previewHtml = useMemo(() => {
    if (!draft) return '';
    return decoratePlaceholders(draft.editedHtml, (list) => {
      const imgs = list
        .map((n) => {
          const url = thumbUrls.get(n);
          return url ? `<img src="${url}" alt="사진 ${n}">` : `<span class="ph-missing">${n}번 없음</span>`;
        })
        .join('');
      return `<span class="ph-photos">${imgs}</span>`;
    });
  }, [draft, thumbUrls]);
  const edited = draft != null && draft.editedHtml !== draft.importedHtml;

  function flash(key: string) {
    setCopied(key);
    setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 2000);
  }

  async function copy(key: string, value: string) {
    if (await copyText(value)) flash(key);
    else setMessage({ kind: 'error', text: '복사하지 못했습니다. 글자를 직접 선택해 복사해 주세요.' });
  }

  /** 불러온 내용을 검사하고 초안에 반영한다. 다른 작업이나 이전 요청의 결과는 사용자에게 먼저 묻는다. */
  function applyResult(rawHtml: string | null, metadataText: string | null, ignored: string[] = []) {
    const metadata = metadataText ? parseMetadata(metadataText) : null;
    const html = rawHtml == null ? null : sanitizeBlogHtml(rawHtml);
    if (html === '') throw new ResultError('html', 'blog.html에 본문이 없습니다.');
    if (html == null && !draft) throw new ResultError('html', '본문(blog.html)도 함께 선택해 주세요.');

    if (metadata && metadata.projectId !== project.id) {
      const from = metadata.projectName ? ` ‘${metadata.projectName}’` : '';
      if (!confirm(`이 결과는 다른 작업${from}의 것입니다. 지금 작업 ‘${project.name}’에 불러올까요?`)) return;
    } else if (metadata && project.lastRequestId && metadata.requestId !== project.lastRequestId) {
      const ok = confirm(
        `이 결과는 이전 요청(${metadata.requestId})의 것입니다. 가장 최근 요청은 ${project.lastRequestId}입니다. 그래도 불러올까요?`,
      );
      if (!ok) return;
    }

    let keepEditedBody = false;
    if (html != null && edited) {
      keepEditedBody = !confirm(
        '직접 고친 본문이 있습니다. 새 결과의 본문으로 바꿀까요?\n\n[취소]를 누르면 고친 본문은 그대로 두고 제목·태그·확인 사항만 새로 불러옵니다.',
      );
    }

    onDraftChange(buildDraft({ projectId: project.id, html, metadata, previous: draft, keepEditedBody }));
    if (project.status === 'photos' || project.status === 'writing') onProjectChange({ status: 'draft' });
    else onProjectChange({});

    const parts = [
      html == null ? null : keepEditedBody ? '본문은 고친 내용 유지' : '본문',
      metadata ? `제목 후보 ${metadata.titleCandidates.length}개, 태그 후보 ${metadata.tagSets.length || 1}세트` : null,
    ].filter(Boolean);
    const notes = [
      !metadata && 'metadata.json이 없어 제목과 태그는 직접 입력해야 합니다.',
      ignored.length > 0 && `ZIP 안의 다른 파일 ${ignored.length}개는 불러오지 않았습니다.`,
    ].filter(Boolean);
    setMessage({ kind: 'ok', text: `불러왔습니다: ${parts.join(' · ')}. ${notes.join(' ')}`.trim() });
    setMode('preview');
  }

  function fail(e: unknown) {
    setMessage({ kind: 'error', text: e instanceof ResultError ? e.message : '불러오지 못했습니다. 파일을 다시 확인해 주세요.' });
  }

  async function importZip(file: File | undefined) {
    if (!file) return;
    try {
      const result = readResultZip(new Uint8Array(await file.arrayBuffer()));
      applyResult(result.html, result.metadataText, result.ignored);
    } catch (e) {
      fail(e);
    }
  }

  function importPasted() {
    try {
      applyResult(pasteText, null);
      setPasteText('');
    } catch (e) {
      fail(e);
    }
  }

  const update = (patch: Partial<Draft>) => draft && onDraftChange({ ...draft, ...patch });

  function applyHtmlEdit() {
    const html = sanitizeBlogHtml(htmlText);
    if (!html) return setMessage({ kind: 'error', text: '본문이 비어 있습니다.' });
    update({ editedHtml: html });
    setMode('preview');
  }

  async function copyBody() {
    if (!draft) return;
    if (await copyHtml(draft.editedHtml, htmlToPlainText(draft.editedHtml))) flash('body');
    else setMessage({ kind: 'error', text: '서식 복사에 실패했습니다. 미리보기에서 본문을 직접 선택해 복사하거나 blog.html을 저장해 주세요.' });
  }

  const importBar = (
    <div className="toolbar">
      <label className="btn primary">
        GPT 결과 ZIP 불러오기
        <input
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          hidden
          onChange={(e) => {
            void importZip(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );

  const pasteBox = (
    <details className="preview-md">
      <summary>ZIP이나 파일이 없을 때: 본문 HTML 직접 붙여넣기</summary>
      <div className="paste">
        <textarea
          rows={6}
          value={pasteText}
          placeholder="GPT가 코드 블록으로 준 blog.html 내용을 붙여넣으세요"
          onChange={(e) => setPasteText(e.target.value)}
        />
        <button className="btn" onClick={importPasted} disabled={!pasteText.trim()}>
          본문으로 불러오기
        </button>
      </div>
    </details>
  );

  const notice = message && (
    <div className={`notice${message.kind === 'error' ? ' error' : ''}`} role={message.kind === 'error' ? 'alert' : 'status'}>
      <p>{message.text}</p>
      <button className="btn ghost small" onClick={() => setMessage(null)}>
        닫기
      </button>
    </div>
  );

  if (!draft) {
    return (
      <section className="panel">
        {importBar}
        <p className="hint">ChatGPT가 돌려준 ‘…_작성완료.zip’을 선택하면 본문, 제목, 태그가 자동으로 채워집니다.</p>
        {notice}
        {pasteBox}
      </section>
    );
  }

  const problems = check
    ? [
        check.unknown.length > 0 && `가진 사진에 없는 번호: ${numberText(check.unknown)}`,
        check.duplicates.length > 0 && `두 번 이상 쓰인 사진: ${numberText(check.duplicates)}`,
        check.malformed.length > 0 && `형식이 다른 사진 표시: ${check.malformed.join(' ')}`,
        check.metadataMismatch.length > 0 && `metadata.json과 본문의 사진 번호가 다름: ${numberText(check.metadataMismatch)}`,
      ].filter((p): p is string => Boolean(p))
    : [];

  // 후보에 없는 제목(예전에 직접 고친 것)이나 후보가 없는 초안도 한 줄로 보여 준다.
  const titleRows =
    draft.titleCandidates.length > 0 && (!draft.selectedTitle || draft.titleCandidates.includes(draft.selectedTitle))
      ? draft.titleCandidates
      : [...draft.titleCandidates, draft.selectedTitle];
  const editTitle = (index: number, value: string) =>
    update({ titleCandidates: titleRows.map((t, i) => (i === index ? value : t)), selectedTitle: value });

  const sets = draft.tagSets ?? [];
  const tagRows = sets.some((set) => tagLine(set) === tagLine(draft.tags)) ? sets : [...sets, draft.tags];
  const editTags = (index: number, next: string[]) =>
    update({ tagSets: tagRows.map((set, i) => (i === index ? next : set)), tags: next });

  return (
    <section className="panel">
      {importBar}
      <p className="hint">
        {draft.requestId ? `${draft.requestId} 결과 · ` : ''}
        {new Date(draft.importedAt).toLocaleString('ko-KR')}에 불러옴. 수정된 결과 ZIP을 다시 불러올 수 있습니다.
      </p>
      {notice}

      <h2>제목</h2>
      <p className="hint">쓸 제목을 누르면 선택되고, 그 자리에서 바로 고칠 수 있습니다.</p>
      <ul className="titles">
        {titleRows.map((t, i) => {
          const selected = draft.selectedTitle === t;
          return (
            <li key={i}>
              <textarea
                className={`title-input${selected ? ' selected' : ''}`}
                rows={1}
                value={t}
                placeholder="발행할 제목"
                aria-label={`제목 후보 ${i + 1}${selected ? ' (선택됨)' : ''}`}
                onFocus={() => update({ selectedTitle: t })}
                onChange={(e) => editTitle(i, e.target.value.replace(/\n/g, ''))}
              />
              <button className="btn small" disabled={!t} onClick={() => void copy(`title${i}`, t)}>
                {copied === `title${i}` ? '복사됨' : '복사'}
              </button>
            </li>
          );
        })}
      </ul>

      <h2>본문 {edited && <small>직접 고침</small>}</h2>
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
        <button className="btn" onClick={() => setMode(mode === 'preview' ? 'html' : 'preview')}>
          {mode === 'preview' ? 'HTML 고치기' : '미리보기로'}
        </button>
        {edited && (
          <button
            className="btn ghost"
            onClick={() => confirm('고친 내용을 버리고 GPT가 준 본문으로 되돌릴까요?') && update({ editedHtml: draft.importedHtml })}
          >
            원본으로 되돌리기
          </button>
        )}
      </div>
      <p className="hint">복사한 본문에는 사진이 들어가지 않고 [사진 n 삽입] 표시만 남습니다. 아래 사진은 확인용입니다.</p>
            {check && (
        <>
          <p className="summary">
            사진 표시 {check.placeholders.length}개 · 사용한 사진 {check.used.length}장
            {check.unused.length > 0 && ` · 쓰지 않은 사진 ${check.unused.length}장 (${numberRanges(check.unused)})`}
          </p>
          {problems.length > 0 ? (
            <div className="notice error" role="alert">
              <ul>
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="hint">사진 번호에 문제가 없습니다.</p>
          )}
        </>
      )}

      {mode === 'preview' ? (
        <div className="blog-preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      ) : (
        <div className="paste">
          <textarea
            className="code"
            rows={18}
            value={htmlText}
            aria-label="본문 HTML"
            spellCheck={false}
            onChange={(e) => setHtmlText(e.target.value)}
          />
          <button className="btn primary" onClick={applyHtmlEdit}>
            고친 내용 적용
          </button>
        </div>
      )}

      <h2>태그</h2>
      <p className="hint">쓸 세트를 누르면 선택됩니다. 네이버 입력칸에 맞춰 한 세트는 100자까지이며, 넘는 태그는 빠집니다.</p>
      <ul className="titles">
        {tagRows.map((set, i) => {
          const line = tagLine(set);
          return (
            <TagRow
              key={i}
              index={i}
              line={line}
              selected={line === tagLine(draft.tags)}
              copied={copied === `set${i}`}
              onSelect={() => update({ tags: set })}
              onCommit={(next) => editTags(i, next)}
              onCopy={(value) => void copy(`set${i}`, value)}
            />
          );
        })}
      </ul>

      <h2>주제</h2>
      <input
        className="wide"
        value={draft.category}
        placeholder="네이버 주제 분류"
        aria-label="주제"
        onChange={(e) => update({ category: e.target.value })}
      />

      {(draft.verificationNotes.length > 0 || draft.sourceUrls.length > 0) && (
        <>
          <h2>확인할 것</h2>
          <ul className="notes">
            {draft.verificationNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
            {draft.sourceUrls.map((u, i) => (
              <li key={`u${i}`} className="url">
                출처: {u}
              </li>
            ))}
          </ul>
        </>
      )}

      {draft.campaignChecklist.length > 0 && (
        <>
          <h2>체험단 체크리스트</h2>
          <ul className="checklist">
            {draft.campaignChecklist.map((c, i) => (
              <li key={i}>
                <span className={`status check-${c.status}`}>{STATUS_TEXT[c.status]}</span>
                <span>
                  {c.label}
                  {c.note && <em> — {c.note}</em>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {pasteBox}
    </section>
  );
}

/** 태그 한 세트. 입력하는 동안은 그대로 두고, 칸을 벗어날 때 #과 100자 제한을 맞춘다. */
function TagRow(props: {
  index: number;
  line: string;
  selected: boolean;
  copied: boolean;
  onSelect: () => void;
  onCommit: (tags: string[]) => void;
  onCopy: (line: string) => void;
}) {
  const [text, setText] = useState(props.line);
  useEffect(() => setText(props.line), [props.line]);
  const parse = () => fitTags(text.split(/[\s,]+/));
  return (
    <li>
      <textarea
        className={`title-input${props.selected ? ' selected' : ''}`}
        rows={1}
        value={text}
        placeholder="#태그 #태그 형태로 입력"
        aria-label={`태그 후보 ${props.index + 1}${props.selected ? ' (선택됨)' : ''}`}
        onFocus={props.onSelect}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        onBlur={() => {
          const next = parse();
          setText(tagLine(next));
          if (tagLine(next) !== props.line) props.onCommit(next);
        }}
      />
      <span className="count">{tagLine(parse()).length}/100자</span>
      <button className="btn small" disabled={!text.trim()} onClick={() => props.onCopy(tagLine(parse()))}>
        {props.copied ? '복사됨' : '복사'}
      </button>
    </li>
  );
}
