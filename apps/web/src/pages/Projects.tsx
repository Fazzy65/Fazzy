import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiFailure, deleteProject, listProjects, retryProject } from '../api';
import Icon from '../components/Icon';
import StatusPill from '../components/StatusPill';
import { useToast } from '../components/Toast';
import { formatBytes, formatLongDuration, relativeTime } from '../format';
import type { Project } from '../types';

type Filter = 'all' | 'active' | 'done' | 'failed';

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Processing' },
  { key: 'done', label: 'Ready' },
  { key: 'failed', label: 'Failed' },
];

export default function Projects() {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      try {
        const result = await listProjects(filter);
        setProjects(result.projects);
        setError(null);
      } catch (err) {
        if (!silent) setError(err instanceof ApiFailure ? err.message : 'Could not load your projects.');
      }
    },
    [filter],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const hasActive = (projects ?? []).some((p) => p.status === 'queued' || p.status === 'processing');
  useEffect(() => {
    if (!hasActive) return;
    const timer = window.setInterval(() => void load(true), 3500);
    return () => window.clearInterval(timer);
  }, [hasActive, load]);

  const retry = async (project: Project) => {
    setBusyId(project.id);
    try {
      await retryProject(project.id);
      toast('Processing restarted');
      await load(true);
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not restart processing.', 'err');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (project: Project) => {
    if (!window.confirm(`Delete "${project.title}" and all its clips permanently? This cannot be undone.`)) return;
    setBusyId(project.id);
    try {
      await deleteProject(project.id);
      toast('Project deleted');
      setProjects((prev) => (prev ? prev.filter((item) => item.id !== project.id) : prev));
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not delete the project.', 'err');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <div className="page-head between wrap">
        <div>
          <h1>Projects</h1>
          <p className="muted">Every video you have sent to the studio, with its real processing status.</p>
        </div>
        <Link to="/upload" className="btn btn-primary">
          <Icon name="upload" size={17} />
          Upload new video
        </Link>
      </div>

      <div className="chips-row" role="tablist" aria-label="Filter projects">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={filter === item.key}
            className={`chip-btn${filter === item.key ? ' chip-btn-active' : ''}`}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && !projects ? (
        <div className="panel message-panel">
          <div className="message-icon">
            <Icon name="alert" size={24} />
          </div>
          <h2>Projects unavailable</h2>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            <Icon name="retry" size={16} />
            Retry
          </button>
        </div>
      ) : !projects ? (
        <div className="skeleton-block" aria-label="Loading projects" />
      ) : projects.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <Icon name="folder" size={28} />
          </div>
          <h3>{filter === 'all' ? 'No projects yet' : 'Nothing matches this filter'}</h3>
          <p className="muted">
            {filter === 'all'
              ? 'Upload your first video and it will show up here with live processing status.'
              : 'Try another filter, or upload a new video.'}
          </p>
          <Link to="/upload" className="btn btn-primary">
            <Icon name="upload" size={17} />
            Upload new video
          </Link>
        </div>
      ) : (
        <div className="project-cards">
          {projects.map((project) => {
            const active = project.status === 'queued' || project.status === 'processing';
            return (
              <article key={project.id} className="panel project-card">
                <div className="project-card-top">
                  <span className="project-thumb">
                    <Icon name="film" size={20} />
                  </span>
                  <div className="project-main">
                    <Link to={`/projects/${project.id}`} className="project-title">
                      {project.title}
                    </Link>
                    <span className="project-meta">
                      {relativeTime(project.createdAt)}
                      {project.durationSec ? ` · ${formatLongDuration(project.durationSec)}` : ''} ·{' '}
                      {formatBytes(project.sizeBytes)}
                    </span>
                  </div>
                  <StatusPill status={project.status} />
                </div>

                {active && (
                  <div className="project-progress">
                    <div className="between small">
                      <span className="muted">{project.stage}</span>
                      <span className="progress-num">{project.progress}%</span>
                    </div>
                    <div className="bar">
                      <div className="bar-fill" style={{ width: `${Math.max(4, Math.min(100, project.progress))}%` }} />
                    </div>
                  </div>
                )}

                {project.status === 'failed' && project.error && <p className="clip-note clip-note-error">{project.error}</p>}

                <div className="project-card-foot">
                  <span className="project-clip-count">
                    <Icon name="film" size={14} />
                    {project.clipCountDone} {project.clipCountDone === 1 ? 'clip' : 'clips'} ready
                    {project.clipCountFailed > 0 ? ` · ${project.clipCountFailed} failed` : ''}
                  </span>
                  <div className="project-card-actions">
                    <Link to={`/projects/${project.id}`} className="btn btn-ghost btn-sm">
                      Open
                      <Icon name="chevronRight" size={14} />
                    </Link>
                    {project.status === 'failed' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void retry(project)}
                        disabled={busyId === project.id}
                      >
                        <Icon name="retry" size={14} />
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-danger"
                      onClick={() => void remove(project)}
                      disabled={busyId === project.id}
                    >
                      <Icon name="trash" size={14} />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
