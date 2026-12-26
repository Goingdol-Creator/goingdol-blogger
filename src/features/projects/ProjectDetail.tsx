import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDraft,
  getProject,
  getSettings,
  getThumbnail,
  listGuides,
  listHandoffs,
  listPhotos,
  saveDraft,
  saveProject,
  savePhotos,
  saveSettings,
  saveThumbnail,
} from '../../services/storage';
import {
  DEFAULT_SETTINGS,
  STATUS_LABEL,
  type Draft,
  type GuideFile,
  type Handoff,
  type PhotoMeta,
  type Project,
  type Settings,
  type Thumbnail,
} from '../../types';
import { DraftPanel } from '../draft-import/DraftPanel';
import { HandoffPanel } from '../gpt-handoff/HandoffPanel';
import { PhotoManager } from '../photos/PhotoManager';
import { assignNumbers, displayOrder } from '../photos/naming';
import { PublishPanel } from '../publish/PublishPanel';
import { ThumbnailPanel } from '../thumbnail/ThumbnailPanel';

type Tab = 'photos' | 'handoff' | 'draft' | 'thumbnail' | 'publish';


export function ProjectDetail({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const [photos, setPhotos] = useState<PhotoMeta[]>([]);
  const [guides, setGuides] = useState<GuideFile[]>([]);
  const [handoffs, setHandoffs] = useState<Handoff[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [thumbnail, setThumbnail] = useState<Thumbnail | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<Tab>('photos');
  const [missing, setMissing] = useState(false);
  const projectRef = useRef<Project | null>(null);
  const photosRef = useRef<PhotoMeta[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const p = await getProject(projectId);
      if (!alive) return;
      if (!p) return setMissing(true);
      const [ph, g, h, s, d, t] = await Promise.all([
        listPhotos(projectId),
        listGuides(projectId),
        listHandoffs(projectId),
        getSettings(),
        getDraft(projectId),
        getThumbnail(projectId),
      ]);
      if (!alive) return;
      projectRef.current = p;
      photosRef.current = ph;
      setProject(p);
      setPhotos(ph);
      setGuides(g);
      setHandoffs(h);
      setSettings(s);
      setDraft(d ?? null);
      setThumbnail(t ?? null);
      if (t?.confirmed) setTab('publish');
      else if (d) setTab('draft');
      else if (p.photoNumbersLocked) setTab('handoff');
    })();
    return () => {
      alive = false;
    };
  }, [projectId]);

  const updateProject = useCallback((patch: Partial<Project>) => {
    if (!projectRef.current) return;
    const next = { ...projectRef.current, ...patch, updatedAt: Date.now() };
    projectRef.current = next;
    setProject(next);
    void saveProject(next);
  }, []);

  /** 목록 전체를 교체한다. 바뀐 사진만 저장소에 다시 쓴다. */
  const commitPhotos = useCallback((next: PhotoMeta[]) => {
    const before = new Map(photosRef.current.map((p) => [p.id, p]));
    const changed = next.filter((p) => before.get(p.id) !== p);
    photosRef.current = next;
    setPhotos(next);
    if (changed.length > 0) void savePhotos(changed);
  }, []);

  /** 가져오기 도중에도 최신 목록 뒤에 붙도록 ref를 기준으로 추가한다. 저장은 이미 끝난 상태다. */
  const appendPhotos = useCallback((added: PhotoMeta[]) => {
    const next = [...photosRef.current, ...added];
    photosRef.current = next;
    setPhotos(next);
  }, []);

  const removePhotoFromList = useCallback((id: string) => {
    const next = photosRef.current.filter((p) => p.id !== id);
    photosRef.current = next;
    setPhotos(next);
  }, []);

  /** 현재 순서대로 번호를 확정한다. 확정된 목록을 돌려준다. */
  const lockNumbers = useCallback((): PhotoMeta[] => {
    const numbers = assignNumbers(photosRef.current, false);
    const next = photosRef.current.map((p) => (numbers.has(p.id) ? { ...p, lockedNumber: numbers.get(p.id)! } : p));
    commitPhotos(next);
    updateProject({ photoNumbersLocked: true });
    return next;
  }, [commitPhotos, updateProject]);

  const unlockNumbers = useCallback(() => {
    const ordered = displayOrder(photosRef.current, true);
    commitPhotos(ordered.map((p, i) => ({ ...p, lockedNumber: null, order: i })));
    updateProject({ photoNumbersLocked: false });
  }, [commitPhotos, updateProject]);

  const updateDraft = useCallback((next: Draft) => {
    setDraft(next);
    void saveDraft(next);
  }, []);

  const updateThumbnail = useCallback((next: Thumbnail) => {
    setThumbnail(next);
    void saveThumbnail(next);
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  }, []);

  if (missing) {
    return (
      <main className="page">
        <p className="empty">작업을 찾을 수 없습니다.</p>
        <button className="btn" onClick={onBack}>
          작업 목록으로
        </button>
      </main>
    );
  }
  if (!project) return null;

  return (
    <main className="page">
      <header className="topbar">
        <button className="btn ghost" onClick={onBack}>
          ‹ 목록
        </button>
        <h1 className="project-title">{project.name}</h1>
        <span className={`status status-${project.status}`}>{STATUS_LABEL[project.status]}</span>
      </header>

      <nav className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'photos'} onClick={() => setTab('photos')}>
          1. 사진 관리
        </button>
        <button role="tab" aria-selected={tab === 'handoff'} onClick={() => setTab('handoff')}>
          2. GPT 전달
        </button>
        <button role="tab" aria-selected={tab === 'draft'} onClick={() => setTab('draft')}>
          3. 결과 불러오기
        </button>
        <button role="tab" aria-selected={tab === 'thumbnail'} onClick={() => setTab('thumbnail')}>
          4. 썸네일
        </button>
        <button role="tab" aria-selected={tab === 'publish'} onClick={() => setTab('publish')}>
          5. 발행 준비
        </button>
      </nav>

      {tab === 'photos' ? (
        <PhotoManager
          project={project}
          photos={photos}
          onProjectChange={updateProject}
          onPhotosChange={commitPhotos}
          onPhotosAdded={appendPhotos}
          onPhotoRemoved={removePhotoFromList}
          onUnlock={unlockNumbers}
          onNext={() => setTab('handoff')}
        />
      ) : tab === 'draft' ? (
        <DraftPanel
          project={project}
          photos={photos}
          draft={draft}
          onDraftChange={updateDraft}
          onProjectChange={updateProject}
        />
      ) : tab === 'publish' ? (
        <PublishPanel
          project={project}
          draft={draft}
          onProjectChange={updateProject}
          onGoTo={setTab}
        />
      ) : tab === 'thumbnail' ? (
        <ThumbnailPanel
          project={project}
          photos={photos}
          draft={draft}
          thumbnail={thumbnail}
          onThumbnailChange={updateThumbnail}
          onProjectChange={updateProject}
        />
      ) : (
        <HandoffPanel
          project={project}
          photos={photos}
          guides={guides}
          handoffs={handoffs}
          settings={settings}
          onProjectChange={updateProject}
          onGuidesChange={setGuides}
          onHandoffsChange={setHandoffs}
          onSettingsChange={updateSettings}
          onLock={lockNumbers}
        />
      )}
    </main>
  );
}
