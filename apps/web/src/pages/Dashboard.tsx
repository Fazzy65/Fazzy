import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiFailure, getDashboard } from '../api';
import Icon from '../components/Icon';
import StatusPill from '../components/StatusPill';
import { formatBytes, formatLongDuration, relativeTime } from '../format';
import type { DashboardResponse } from '../types';

export default function Dashboard() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    try {
      const result = await getDashboard();
      setData(result);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof ApiFailure ? err.message : 'Could not load the dashboard.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasActive = (data?.activeProjects.length ?? 0) > 0;
  useEffect(() => {
    if (!hasActive) return;
    const timer = window.setInterval(() => void load(true), 3500);
    return () => window.clearInterval(timer);
  }, [hasActive, load]);

  if (error && !data) {
    return (
      <div className="panel message-panel">
        <div className="message-icon">
          <Icon name="alert" size={24} />
        </div>
        <h2>Dashboard unavailable</h2>
        <p className="muted">{error}</p>
        <button type="button" className="btn btn-primary" onClick={() => void load()}>
          <Icon name="retry" size={16} />
          Retry
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="skeleton-block" aria-label="Loading dashboard" />;
  }

  const { stats, activeProjects, recentProjects } = data;

  return (
    <div className="page">
      <section className="hero panel">
        <div className="hero-copy">
          <span className="eyebrow">
            <Icon name="spark" size={14} />
            AI Clipping Studio
          </span>
          <h1>
            One video in. <span className="grad-text">Multiple viral clips out.</span>
          </h1>
          <p className="muted">
            Upload a long video or paste a direct link. FAZZY finds the strongest moments, cuts them to 9:16 verticals
            with animated captions, and writes titles, captions and hashtags for TikTok, Shorts and Reels.
          </p>
          <div className="hero-actions">
            <Link to="/upload" className="btn btn-primary btn-lg">
              <Icon name="upload" size={18} />
              Upload new video
            </Link>
            <Link to="/library" className="btn btn-ghost btn-lg">
              <Icon name="film" size={18} />
              Open clip library
            </Link>
          </div>
        </div>
        <div className="hero-orbs" aria-hidden="true">
          <div className="orb orb-a" />
          <div className="orb orb-b" />
        </div>
      </section>

      <section className="stats-grid" aria-label="Studio statistics">
        <div className="stat-card">
          <span className="stat-icon stat-icon-purple">
            <Icon name="film" size={20} />
          </span>
          <span className="stat-label">Videos processed</span>
          <span className="stat-value">{stats.videosProcessed}</span>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-icon-blue">
            <Icon name="spark" size={20} />
          </span>
          <span className="stat-label">Clips generated</span>
          <span className="stat-value">{stats.clipsGenerated}</span>
          <span className="stat-sub">{stats.clipsLast7Days} in the last 7 days</span>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-icon-amber">
            <Icon name="clock" size={20} />
          </span>
          <span className="stat-label">Processing now</span>
          <span className="stat-value">{stats.processingProjects}</span>
          {stats.failedProjects > 0 && <span className="stat-sub stat-sub-warn">{stats.failedProjects} failed</span>}
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-icon-green">
            <Icon name="archive" size={20} />
          </span>
          <span className="stat-label">Storage used</span>
          <span className="stat-value">{formatBytes(stats.storageBytes)}</span>
          <span className="stat-sub">
            {stats.storageFreeBytes > 0 ? `${formatBytes(stats.storageFreeBytes)} free` : 'Private server media store'}
          </span>
        </div>
      </section>

      {!stats.aiConfigured && (
        <section className="notice panel">
          <Icon name="alert" size={18} />
          <p>
            <strong>Local analysis mode.</strong> No AI provider key is configured, so highlights come from audio energy
            and speech-pattern heuristics and clips render without spoken-word captions. Add{' '}
            <code>OPENAI_API_KEY</code> to the deployment environment to enable transcription and AI highlight scoring.
          </p>
        </section>
      )}

      {activeProjects.length > 0 && (
        <section className="panel section-panel">
          <div className="section-head">
            <h2>
              <Icon name="clock" size={18} />
              Processing now
            </h2>
            <span className="muted small">{activeProjects.length} active</span>
          </div>
          <div className="active-list">
            {activeProjects.map((project) => (
              <Link key={project.id} to={`/projects/${project.id}`} className="active-item">
                <div className="active-info">
                  <span className="active-title">{project.title}</span>
                  <span className="muted small">
                    {project.stage}
                    {project.durationSec ? ` · ${formatLongDuration(project.durationSec)}` : ''}
                  </span>
                </div>
                <div className="active-progress">
                  <div className="bar">
                    <div className="bar-fill" style={{ width: `${Math.max(4, Math.min(100, project.progress))}%` }} />
                  </div>
                  <span className="bar-label">{project.progress}%</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="panel section-panel">
        <div className="section-head">
          <h2>
            <Icon name="folder" size={18} />
            Recent projects
          </h2>
          <Link to="/projects" className="link-more">
            View all
            <Icon name="chevronRight" size={15} />
          </Link>
        </div>
        {recentProjects.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="upload" size={28} />
            </div>
            <h3>No videos yet</h3>
            <p className="muted">Upload your first long video and FAZZY will cut it into short-form clips automatically.</p>
            <Link to="/upload" className="btn btn-primary">
              <Icon name="upload" size={17} />
              Upload new video
            </Link>
          </div>
        ) : (
          <ul className="project-list">
            {recentProjects.map((project) => (
              <li key={project.id}>
                <Link to={`/projects/${project.id}`} className="project-row">
                  <span className="project-thumb">
                    <Icon name="film" size={20} />
                  </span>
                  <span className="project-main">
                    <span className="project-title">{project.title}</span>
                    <span className="project-meta">
                      {relativeTime(project.createdAt)}
                      {project.durationSec ? ` · ${formatLongDuration(project.durationSec)}` : ''} ·{' '}
                      {project.clipCountDone} {project.clipCountDone === 1 ? 'clip' : 'clips'} ready
                      {project.clipCountFailed > 0 ? ` · ${project.clipCountFailed} failed` : ''}
                    </span>
                  </span>
                  <StatusPill status={project.status} />
                  <Icon name="chevronRight" size={17} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
