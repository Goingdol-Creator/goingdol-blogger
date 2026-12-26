export type MemoMode = 'in-app' | 'in-chat' | 'mixed';

export type PostType = 'store' | 'place' | 'product' | 'culture' | 'story' | 'life' | 'recipe';

export type ProjectStatus = 'photos' | 'writing' | 'draft' | 'thumbnail' | 'ready' | 'published';

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  photos: '사진 준비',
  writing: 'GPT 작성 중',
  draft: '초안 수신',
  thumbnail: '썸네일 편집',
  ready: '발행 준비',
  published: '발행 완료',
};

/** 작성요청.md에 들어가는 사용자 메모. 비어 있는 항목은 임의로 채우지 않는다. */
export interface RequestMemo {
  postType: PostType;
  memo: string;
  keywords: string;
  campaignGuide: string;
}

export interface Project extends RequestMemo {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  status: ProjectStatus;
  memoMode: MemoMode;
  /** GPT 전달 ZIP을 만든 뒤에는 true. 이후 사진 번호는 바뀌지 않는다. */
  photoNumbersLocked: boolean;
  digits: number;
  unifyJpeg: boolean;
  requestSeq: number;
  lastRequestId: string | null;
}

/** 사진 원본 바이트는 photoData 저장소에 따로 두고, 목록에는 작은 썸네일만 싣는다. */
export interface PhotoMeta {
  id: string;
  projectId: string;
  originalName: string;
  mimeType: string;
  size: number;
  hash: string;
  width: number;
  height: number;
  thumb: ArrayBuffer;
  order: number;
  excluded: boolean;
  lockedNumber: number | null;
  addedAt: number;
}

export interface GuideFile {
  id: string;
  projectId: string;
  name: string;
  mimeType: string;
  data: ArrayBuffer;
}

export interface ManifestPhoto {
  number: number;
  fileName: string;
}

export interface RequestManifest {
  schemaVersion: 1;
  packageType: 'going-studio-request';
  projectId: string;
  requestId: string;
  projectName: string;
  createdAt: string;
  memoMode: MemoMode;
  photoCount: number;
  photos: ManifestPhoto[];
  guideFiles: string[];
  outputContract: 'going-studio-result-v1';
  /** 분할 ZIP일 때만 존재한다. photos는 항상 전체 목록이다. */
  part?: { index: number; total: number; photoNumbers: number[] };
}

export interface Handoff {
  id: string;
  projectId: string;
  requestId: string;
  createdAt: number;
  manifest: RequestManifest;
  requestMd: string;
  packageVersion: 1;
  parts: number;
  /** 사용자가 직접 표시한다. 자동 전송 완료 표시는 하지 않는다. */
  sent: boolean;
}

export interface Settings {
  batchSize: number;
  /** GPT 전달용 사진의 긴 변 최대 픽셀. 0이면 원본 그대로. */
  gptMaxEdge: number;
  gptQuality: number;
}

export const DEFAULT_SETTINGS: Settings = {
  batchSize: 10,
  gptMaxEdge: 0,
  gptQuality: 0.85,
};

export type ChecklistStatus = 'pass' | 'fail' | 'manual' | 'unknown';

export interface ChecklistItem {
  label: string;
  status: ChecklistStatus;
  note: string;
}

export interface ThumbnailSuggestion {
  photoNumber: number | null;
  titleLines: string[];
  accentText: string;
}

/** GPT가 돌려준 metadata.json을 검증·정리한 값. */
export interface ResultMetadata {
  /** 100자 이하 태그 후보. 예전 결과에는 없어서 빈 배열이다. */
  tagSets: string[][];
  projectId: string;
  requestId: string;
  projectName: string;
  titleCandidates: string[];
  recommendedTitleIndex: number | null;
  category: string;
  tags: string[];
  photoNumbersUsed: number[];
  verificationNotes: string[];
  sourceUrls: string[];
  campaignChecklist: ChecklistItem[];
  thumbnailSuggestion: ThumbnailSuggestion | null;
}

export interface Draft {
  /** 예전에 저장한 초안에는 없다. */
  tagSets?: string[][];
  projectId: string;
  requestId: string | null;
  importedAt: number;
  /** GPT가 준 본문(정화 후). 다시 불러오면 교체된다. */
  importedHtml: string;
  /** 사용자가 고친 본문. 사용자가 고를 때만 덮어쓴다. */
  editedHtml: string;
  titleCandidates: string[];
  selectedTitle: string;
  category: string;
  tags: string[];
  photoNumbersUsed: number[];
  verificationNotes: string[];
  sourceUrls: string[];
  campaignChecklist: ChecklistItem[];
  thumbnailSuggestion: ThumbnailSuggestion | null;
}

export interface ThumbLine {
  text: string;
  color: 'white' | 'pink';
  size: 'large' | 'small';
}

/** 사진 확대와 위치. 위치는 테두리 안쪽 한 변 길이에 대한 비율이다. */
export interface ThumbView {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface Thumbnail {
  projectId: string;
  /** 게시글 사진 중에서 고른 사진. */
  photoId: string | null;
  /** 썸네일용으로 따로 올린 사진. 있으면 photoId보다 우선한다. */
  customPhoto: { data: ArrayBuffer; mimeType: string; name: string } | null;
  lines: ThumbLine[];
  view: ThumbView;
  dim: number;
  /** 사용자가 직접 확정했을 때만 true. 고치면 false로 돌아간다. */
  confirmed: boolean;
  /** 확정할 때 만든 PNG. 고치면 지워진다. */
  png: ArrayBuffer | null;
}
