import { useEffect, useState, type FormEvent } from 'react';
import { defaultProjectName } from '../../services/post-type';
import { supabase } from '../../services/supabase';
import { uuid } from '../../services/id';
import { countPhotos, deleteProject, listProjects, saveProject } from '../../services/storage';
import { STATUS_LABEL, type Project } from '../../types';

function newProject(name: string): Project {
  const now = Date.now();
  return {
    id: uuid(),
    name,
    postType: 'story',
    createdAt: now,
    updatedAt: now,
    status: 'photos',
    memoMode: 'in-chat',
    memo: '',
    keywords: '',
    campaignGuide: '',
    photoNumbersLocked: false,
    digits: 3,
    unifyJpeg: false,
    requestSeq: 0,
    lastRequestId: null,
  };
}

const dateText = (t: number) =>
  new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ProjectList({ onOpen }: { onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [name, setName] = useState('');

  async function reload() {
    const list = await listProjects();
    setProjects(list);
    const entries = await Promise.all(list.map(async (p) => [p.id, await countPhotos(p.id)] as const));
    setCounts(Object.fromEntries(entries));
  }

  useEffect(() => {
    void reload();
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    const project = newProject(name.trim() || defaultProjectName(new Date()));
    await saveProject(project);
    onOpen(project.id);
  }

  async function remove(p: Project) {
    if (!confirm(`'${p.name}' 작업과 저장된 사진을 모두 삭제할까요? 되돌릴 수 없습니다.`)) return;
    await deleteProject(p.id);
    await reload();
  }

  return (
    <main className="page">
      <header className="topbar">
        <h1 className="brand">
          <img src="./icon.svg" alt="" />
          Goingdol <span>Blogger</span>
        </h1>
        {/* local: 같은 계정을 쓰는 다른 기기의 로그인은 유지한다. */}
        <button className="btn ghost small logout" onClick={() => void supabase.auth.signOut({ scope: 'local' })}>
          로그아웃
        </button>
      </header>

      <form className="new-project" onSubmit={create}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="작업 이름 (선택, 예: 린온베이크)"
          aria-label="작업 이름 (선택)"
          maxLength={40}
        />
        <button className="btn primary" type="submit">
          새 작업
        </button>
      </form>
      <p className="hint">작업 이름은 블로그 제목이 아니라 사진 파일명에 쓰이며, 비우면 자동으로 붙습니다.</p>

      {projects === null ? null : projects.length === 0 ? (
        <p className="empty">아직 작업이 없습니다. ‘새 작업’을 눌러 시작하세요.</p>
      ) : (
        <ul className="project-list">
          {projects.map((p) => (
            <li key={p.id}>
              <button className="project-card" onClick={() => onOpen(p.id)}>
                <strong>{p.name}</strong>
                <span className="meta">
                  <span className={`status status-${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  사진 {counts[p.id] ?? 0}장 · {dateText(p.updatedAt)}
                </span>
              </button>
              <button className="btn ghost danger" onClick={() => remove(p)} aria-label={`${p.name} 삭제`}>
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="hint footnote">
        사진과 메모는 이 기기의 브라우저 안에만 저장되며 외부로 전송되지 않습니다. 브라우저 데이터를 지우면 함께
        사라집니다.
      </p>
    </main>
  );
}
