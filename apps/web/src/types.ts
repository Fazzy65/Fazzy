export type Platform = 'tiktok' | 'youtube_shorts' | 'instagram_reels';

export interface SessionInfo {
  appName: string;
  tagline: string;
  authenticated: boolean;
  setupRequired: boolean;
  setupMessage: string | null;
  ownerEmail: string;
  aiConfigured: boolean;
}

export interface Project {
  id: string;
  title: string;
  sourceType: string;
  sourceUrl: string | null;
  originalName: string;
  mime: string;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  status: 'queued' | 'processing' | 'done' | 'failed' | string;
  stage: string;
  progress: number;
  error: string | null;
  generator: string | null;
  transcriptSource: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  clipCount: number;
  clipCountDone: number;
  clipCountFailed: number;
}

export interface Clip {
  id: string;
  projectId: string;
  projectTitle?: string;
  idx: number;
  title: string;
  caption: string;
  hashtags: string[];
  platform: Platform;
  platformLabel: string;
  description: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  score: number;
  reason: string;
  quote: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  status: 'pending' | 'rendering' | 'done' | 'failed' | string;
  error: string | null;
  warnings: string[];
  fileUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectEvent {
  id: number;
  at: string;
  stage: string;
  message: string;
  progress: number;
}

export interface DashboardStats {
  totalProjects: number;
  videosProcessed: number;
  failedProjects: number;
  processingProjects: number;
  clipsGenerated: number;
  clipsLast7Days: number;
  storageBytes: number;
  storageFreeBytes: number;
  aiConfigured: boolean;
}

export interface DashboardResponse {
  stats: DashboardStats;
  recentProjects: Project[];
  activeProjects: Project[];
}

export interface ProjectListResponse {
  projects: Project[];
  total: number;
}

export interface ProjectDetailResponse {
  project: Project;
  clips: Clip[];
  events: ProjectEvent[];
}

export interface ClipListResponse {
  clips: Clip[];
  total: number;
}
