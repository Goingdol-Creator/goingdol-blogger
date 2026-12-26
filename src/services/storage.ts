import { openDB, type IDBPDatabase } from 'idb';
import {
  DEFAULT_SETTINGS,
  type Draft,
  type GuideFile,
  type Handoff,
  type PhotoMeta,
  type Project,
  type Settings,
  type Thumbnail,
} from '../types';
import { migrateProject } from './migrate';

const DB_NAME = 'going-studio';
const CHILD_STORES = ['photos', 'photoData', 'guides', 'handoffs'] as const;

let dbPromise: Promise<IDBPDatabase> | null = null;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, 3, {
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('projects', { keyPath: 'id' });
        for (const name of CHILD_STORES) {
          d.createObjectStore(name, { keyPath: 'id' }).createIndex('projectId', 'projectId');
        }
        d.createObjectStore('settings');
      }
      if (oldVersion < 2) d.createObjectStore('drafts', { keyPath: 'projectId' });
      if (oldVersion < 3) d.createObjectStore('thumbnails', { keyPath: 'projectId' });
    },
  });
  return dbPromise;
}

/** 브라우저가 저장 공간을 임의로 비우지 않도록 요청한다. 거절돼도 앱은 동작한다. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export function isQuotaError(e: unknown): boolean {
  return e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);
}

export async function listProjects(): Promise<Project[]> {
  const all = (await (await db()).getAll('projects')) as Project[];
  return all.map(migrateProject).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | undefined> {
  const project = (await (await db()).get('projects', id)) as Project | undefined;
  return project && migrateProject(project);
}

export async function saveProject(project: Project): Promise<void> {
  await (await db()).put('projects', project);
}

export async function deleteProject(id: string): Promise<void> {
  const tx = (await db()).transaction(['projects', 'drafts', 'thumbnails', ...CHILD_STORES], 'readwrite');
  for (const name of CHILD_STORES) {
    const store = tx.objectStore(name);
    for (const key of await store.index('projectId').getAllKeys(id)) await store.delete(key);
  }
  await tx.objectStore('drafts').delete(id);
  await tx.objectStore('thumbnails').delete(id);
  await tx.objectStore('projects').delete(id);
  await tx.done;
}

export async function listPhotos(projectId: string): Promise<PhotoMeta[]> {
  return (await db()).getAllFromIndex('photos', 'projectId', projectId);
}

export async function countPhotos(projectId: string): Promise<number> {
  return (await db()).countFromIndex('photos', 'projectId', projectId);
}

export async function addPhoto(meta: PhotoMeta, data: ArrayBuffer): Promise<void> {
  const tx = (await db()).transaction(['photos', 'photoData'], 'readwrite');
  await tx.objectStore('photos').put(meta);
  await tx.objectStore('photoData').put({ id: meta.id, projectId: meta.projectId, data });
  await tx.done;
}

export async function savePhotos(metas: PhotoMeta[]): Promise<void> {
  const tx = (await db()).transaction('photos', 'readwrite');
  for (const m of metas) await tx.store.put(m);
  await tx.done;
}

export async function deletePhoto(id: string): Promise<void> {
  const tx = (await db()).transaction(['photos', 'photoData'], 'readwrite');
  await tx.objectStore('photos').delete(id);
  await tx.objectStore('photoData').delete(id);
  await tx.done;
}

export async function getPhotoData(id: string): Promise<ArrayBuffer> {
  const row = (await (await db()).get('photoData', id)) as { data: ArrayBuffer } | undefined;
  if (!row) throw new Error('저장된 사진 원본을 찾을 수 없습니다.');
  return row.data;
}

export async function listGuides(projectId: string): Promise<GuideFile[]> {
  return (await db()).getAllFromIndex('guides', 'projectId', projectId);
}

export async function addGuide(guide: GuideFile): Promise<void> {
  await (await db()).put('guides', guide);
}

export async function deleteGuide(id: string): Promise<void> {
  await (await db()).delete('guides', id);
}

export async function listHandoffs(projectId: string): Promise<Handoff[]> {
  const all = (await (await db()).getAllFromIndex('handoffs', 'projectId', projectId)) as Handoff[];
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveHandoff(handoff: Handoff): Promise<void> {
  await (await db()).put('handoffs', handoff);
}

export async function getSettings(): Promise<Settings> {
  const saved = (await (await db()).get('settings', 'settings')) as Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await (await db()).put('settings', settings, 'settings');
}

export async function getDraft(projectId: string): Promise<Draft | undefined> {
  return (await db()).get('drafts', projectId);
}

export async function saveDraft(draft: Draft): Promise<void> {
  await (await db()).put('drafts', draft);
}

export async function getThumbnail(projectId: string): Promise<Thumbnail | undefined> {
  return (await db()).get('thumbnails', projectId);
}

export async function saveThumbnail(thumbnail: Thumbnail): Promise<void> {
  await (await db()).put('thumbnails', thumbnail);
}
