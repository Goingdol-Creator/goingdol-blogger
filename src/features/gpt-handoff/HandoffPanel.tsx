import { useMemo, useState } from 'react';
import { copyText } from '../../services/clipboard';
import { POST_TYPES, postTypeInfo } from '../../services/post-type';
import { uuid } from '../../services/id';
import { buildRequestManifest, requestIdFor } from '../../services/package-schema';
import { addGuide, deleteGuide, getPhotoData, saveHandoff } from '../../services/storage';
import type { GuideFile, Handoff, MemoMode, PhotoMeta, Project, Settings } from '../../types';
import { toJpeg } from '../photos/image';
import { assignNumbers } from '../photos/naming';
import { ReadyFiles, formatSize } from '../shared/ReadyFiles';
import { buildGptPackages, plannedFileNames, type NumberedPhoto, type PackageFile } from './build-package';
import { buildRequestMd } from './request-md';

interface Props {
  project: Project;
  photos: PhotoMeta[];
  guides: GuideFile[];
  handoffs: Handoff[];
  settings: Settings;
  onProjectChange: (patch: Partial<Project>) => void;
  onGuidesChange: (next: GuideFile[]) => void;
  onHandoffsChange: (next: Handoff[]) => void;
  onSettingsChange: (patch: Partial<Settings>) => void;
  onLock: () => PhotoMeta[];
}

const MODES: { value: MemoMode; title: string; desc: string }[] = [
  { value: 'in-chat', title: 'ChatGPT에서 직접', desc: '사진만 보내고, 후기와 필수 내용은 대화(글·음성)로 전달합니다.' },
  { value: 'in-app', title: '여기서 입력', desc: '아래 메모를 파일에 담아 보냅니다. GPT가 받는 즉시 작성을 시작합니다.' },
  { value: 'mixed', title: '둘 다', desc: '기본 메모는 여기서 쓰고, 나머지는 대화에서 덧붙입니다.' },
];

const SIZE_OPTIONS = [
  { value: 0, label: '원본 그대로' },
  { value: 2560, label: '긴 변 2560px로 줄이기' },
  { value: 2048, label: '긴 변 2048px로 줄이기' },
  { value: 1600, label: '긴 변 1600px로 줄이기' },
];

function numbered(list: PhotoMeta[], locked: boolean): NumberedPhoto[] {
  const numbers = assignNumbers(list, locked);
  return list.filter((p) => numbers.has(p.id)).map((p) => ({ meta: p, number: numbers.get(p.id)! }));
}

const dateText = (t: number) =>
  new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function HandoffPanel(props: Props) {
  const { project, photos, guides, handoffs, settings } = props;
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<PackageFile[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const busy = progress !== null;
  // 처음 열 때만 정한다. 입력하는 동안 접힘 상태가 저절로 바뀌지 않게 한다.
  const [hasCampaign] = useState(() => Boolean(project.campaignGuide.trim() || project.keywords.trim()));
  const image = useMemo(
    () => ({ maxEdge: settings.gptMaxEdge, quality: settings.gptQuality, unifyJpeg: project.unifyJpeg }),
    [settings.gptMaxEdge, settings.gptQuality, project.unifyJpeg],
  );
  const included = useMemo(() => numbered(photos, project.photoNumbersLocked), [photos, project.photoNumbersLocked]);
  const originalSize = included.reduce((sum, p) => sum + (p.meta as PhotoMeta).size, 0);
  const batchCount = Math.ceil(included.length / Math.max(1, settings.batchSize));

  const previewMd = useMemo(() => {
    if (included.length === 0) return '';
    const manifest = buildRequestManifest({
      projectId: project.id,
      requestId: requestIdFor(project.requestSeq + 1),
      projectName: project.name,
      memoMode: project.memoMode,
      photos: plannedFileNames(project, included, image),
      guideFiles: guides.map((g) => g.name),
    });
    return buildRequestMd(manifest, project);
  }, [project, included, image, guides]);

  async function generate(batchSize: number | null) {
    if (busy || included.length === 0) return;
    let list = photos;
    if (!project.photoNumbersLocked) {
      const ok = confirm(
        `지금 순서대로 사진 ${included.length}장의 번호를 고정하고 요청 ZIP을 만듭니다. 고정한 뒤에는 순서를 바꿀 수 없습니다. 계속할까요?`,
      );
      if (!ok) return;
      list = props.onLock();
    }
    setError(null);
    setFiles([]);
    setProgress('준비 중');
    const requestId = requestIdFor(project.requestSeq + 1);
    try {
      const result = await buildGptPackages({
        project,
        requestId,
        photos: numbered(list, true),
        guides,
        image,
        batchSize,
        io: { loadPhoto: getPhotoData, toJpeg },
        onProgress: (done, total) => setProgress(`사진 담는 중 ${done}/${total}`),
      });
      const handoff: Handoff = {
        id: `${project.id}:${requestId}`,
        projectId: project.id,
        requestId,
        createdAt: Date.now(),
        manifest: result.manifest,
        requestMd: result.requestMd,
        packageVersion: 1,
        parts: result.files.length,
        sent: false,
      };
      await saveHandoff(handoff);
      props.onHandoffsChange([handoff, ...handoffs]);
      props.onProjectChange({
        requestSeq: project.requestSeq + 1,
        lastRequestId: requestId,
        status: project.status === 'photos' ? 'writing' : project.status,
      });
      setFiles(result.files);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ZIP을 만들지 못했습니다.');
    } finally {
      setProgress(null);
    }
  }

  async function addGuides(list: FileList | null) {
    if (!list?.length) return;
    const added: GuideFile[] = [];
    for (const file of Array.from(list)) {
      const guide: GuideFile = {
        id: uuid(),
        projectId: project.id,
        name: file.name,
        mimeType: file.type,
        data: await file.arrayBuffer(),
      };
      await addGuide(guide);
      added.push(guide);
    }
    props.onGuidesChange([...guides, ...added]);
  }

  async function removeGuide(id: string) {
    await deleteGuide(id);
    props.onGuidesChange(guides.filter((g) => g.id !== id));
  }

  async function toggleSent(h: Handoff) {
    const next = { ...h, sent: !h.sent };
    await saveHandoff(next);
    props.onHandoffsChange(handoffs.map((x) => (x.id === h.id ? next : x)));
  }

  async function copyMd(h: Handoff) {
    if (await copyText(h.requestMd)) {
      setCopiedId(h.id);
      setTimeout(() => setCopiedId((cur) => (cur === h.id ? null : cur)), 2000);
    } else {
      setError('복사하지 못했습니다. 아래 미리보기에서 직접 선택해 복사해 주세요.');
    }
  }

  if (included.length === 0) {
    return (
      <section className="panel">
        <p className="empty">내보낼 사진이 없습니다. ‘1. 사진 관리’에서 사진을 먼저 추가하세요.</p>
      </section>
    );
  }

  return (
    <section className="panel">
      <h2>글 주제</h2>
      <div className="modes" role="radiogroup">
        {POST_TYPES.map((t) => (
          <label key={t.value} className={`mode${project.postType === t.value ? ' selected' : ''}`}>
            <input
              type="radio"
              name="postType"
              checked={project.postType === t.value}
              onChange={() => props.onProjectChange({ postType: t.value })}
            />
            <strong>{t.label}</strong>
            <span>{t.desc}</span>
          </label>
        ))}
      </div>

      <h2>메모를 어디서 전달할까요?</h2>
      <div className="modes" role="radiogroup">
        {MODES.map((m) => (
          <label key={m.value} className={`mode${project.memoMode === m.value ? ' selected' : ''}`}>
            <input
              type="radio"
              name="memoMode"
              checked={project.memoMode === m.value}
              onChange={() => props.onProjectChange({ memoMode: m.value })}
            />
            <strong>{m.title}</strong>
            <span>{m.desc}</span>
          </label>
        ))}
      </div>

      {project.memoMode !== 'in-chat' && (
        <div className="fields">
          <label className="field">
            메모
            <textarea
              rows={10}
              value={project.memo}
              placeholder={`${postTypeInfo(project.postType).memoHint} 꼭 넣을 말이나 원하는 분위기도 함께 적으세요.`}
              onChange={(e) => props.onProjectChange({ memo: e.target.value })}
            />
          </label>
          <details key={project.id} className="campaign" open={hasCampaign || undefined}>
            <summary>체험단·협찬일 때만</summary>
            <label className="field">
              체험단 가이드
              <textarea
                rows={5}
                value={project.campaignGuide}
                placeholder="체험단 가이드 내용을 붙여 넣습니다"
                onChange={(e) => props.onProjectChange({ campaignGuide: e.target.value })}
              />
            </label>
            <label className="field">
              필수 검색 키워드
              <textarea
                rows={2}
                value={project.keywords}
                placeholder="예: 서울숲브런치카페, 성수동빵집"
                onChange={(e) => props.onProjectChange({ keywords: e.target.value })}
              />
            </label>
          </details>
        </div>
      )}

      <h2>참고 자료 (선택)</h2>
      <p className="hint">체험단 가이드 이미지나 PDF. 본문 사진 번호에는 포함되지 않습니다.</p>
      <ul className="guide-list">
        {guides.map((g) => (
          <li key={g.id}>
            <span className="file-name">
              {g.name} <em>{formatSize(g.data.byteLength)}</em>
            </span>
            <button className="btn small ghost danger" onClick={() => void removeGuide(g.id)}>
              삭제
            </button>
          </li>
        ))}
      </ul>
      <label className="btn">
        자료 추가
        <input
          type="file"
          multiple
          hidden
          onChange={(e) => {
            void addGuides(e.target.files);
            e.target.value = '';
          }}
        />
      </label>

      <h2>GPT에 보낼 사진 크기</h2>
      <div className="options">
        <label>
          사진 크기
          <select
            value={settings.gptMaxEdge}
            onChange={(e) => props.onSettingsChange({ gptMaxEdge: Number(e.target.value) })}
          >
            {SIZE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint">
        메뉴판이나 안내문처럼 글자를 읽어야 하는 사진이 있으면 원본을 권합니다. 줄인 사진은 JPG로 저장되며, 발행용 사진은
        이 설정과 관계없이 원본 화질을 유지합니다.
      </p>

      <h2>요청 ZIP 만들기</h2>
      <p className="summary">
        사진 {included.length}장 · 원본 기준 {formatSize(originalSize)}
        {guides.length > 0 && ` · 참고 자료 ${guides.length}개`}
        {!project.photoNumbersLocked && ' · 만들면 번호가 고정됩니다'}
      </p>
      <div className="footer-actions start">
        <button className="btn primary" onClick={() => void generate(null)} disabled={busy}>
          GPT 작성 요청 ZIP 만들기
        </button>
        <span className="split">
          <button className="btn" onClick={() => void generate(Math.max(1, settings.batchSize))} disabled={busy}>
            나눠서 만들기 ({batchCount}개)
          </button>
          <label>
            <input
              type="number"
              min={1}
              max={50}
              value={settings.batchSize}
              onChange={(e) => props.onSettingsChange({ batchSize: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })}
            />
            장씩
          </label>
        </span>
        {progress && <span className="progress">{progress}</span>}
      </div>
      <p className="hint">
        ChatGPT가 ZIP 하나를 다 읽지 못할 때만 나눠서 만드세요. 나눠도 사진 번호는 같습니다.
      </p>
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
        </div>
      )}
      <ReadyFiles files={files} onClear={() => setFiles([])} />
      {files.length > 0 && (
        <p className="hint">
          저장한 ZIP을 ChatGPT ‘고잉돌 블로그’ 프로젝트 대화에 직접 첨부하세요. 전달한 뒤 아래 기록에서 ‘전달함’을
          표시해 두면 됩니다.
        </p>
      )}

      {handoffs.length > 0 && (
        <>
          <h2>전달 기록</h2>
          <ul className="handoff-list">
            {handoffs.map((h) => (
              <li key={h.id}>
                <span>
                  <strong>{h.requestId}</strong> · {dateText(h.createdAt)} · 사진 {h.manifest.photoCount}장
                  {h.parts > 1 && ` · ${h.parts}개로 분할`}
                </span>
                <span className="row">
                  <button className="btn small" onClick={() => void copyMd(h)}>
                    {copiedId === h.id ? '복사됨' : '작성요청.md 복사'}
                  </button>
                  <label className="check">
                    <input type="checkbox" checked={h.sent} onChange={() => void toggleSent(h)} />
                    전달함
                  </label>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <details className="preview-md">
        <summary>작성요청.md 미리보기 (다음에 만들 요청)</summary>
        <pre>{previewMd}</pre>
      </details>
    </section>
  );
}
