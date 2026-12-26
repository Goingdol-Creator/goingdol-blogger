import { useEffect, useState } from 'react';
import { ProjectDetail } from './features/projects/ProjectDetail';
import { ProjectList } from './features/projects/ProjectList';

function projectIdFromHash(): string | null {
  const m = location.hash.match(/^#\/p\/([\w-]+)$/);
  return m ? m[1] : null;
}

export function App() {
  const [projectId, setProjectId] = useState(projectIdFromHash);

  useEffect(() => {
    const onHash = () => setProjectId(projectIdFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <div className="app">
      {projectId ? (
        <ProjectDetail key={projectId} projectId={projectId} onBack={() => (location.hash = '')} />
      ) : (
        <ProjectList onOpen={(id) => (location.hash = `#/p/${id}`)} />
      )}
    </div>
  );
}
