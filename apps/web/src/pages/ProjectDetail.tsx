import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiFailure, deleteProject, getProject, renameProject, retryProject } from '../api';
import ClipCard from '../components/ClipCard';
import Icon from '../components/Icon';
import StatusPill from '../components/StatusPill';
import { useToast } from '../components/Toast';
import { formatBytes, formatLongDuration, formatTime, relativeTime } from '../format';
import type { Clip, ProjectDetailResponse } from '../types';

export default function ProjectDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!id) return;
      try {
        const result = await getProject(id);
        setData(result);
        setError(null);
        setNotFound(false);
      } catch (err) {
        if (err instanceof ApiFailure && err.status === 404) {
          setNotFound(true);
          setError(err.message);
        } else if (!silent) {
          setError(err instanceof ApiFailure ? err.message : 'Could not load this project.');
        }
      }
    },
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const status = data?.project.status;
  useEffect(() => {
    if (status !== 'queued' && status !== 'processing') return;
    const timer = window.setInterval(() => void load(true), 1600);
    return () => window.clearInterval(timer);
  }, [status, load]);

  // Refresh once when processing finishes so events and counts are current.
  useEffect(() => {
    if (status === 'done' || status === 'failed') void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const startEditTitle = () => {
    if (!data) return;
    setTitleDraft(data.project.title);
    setEditingTitle(true);
  };

  const saveTitle = async () => {
    if (!data) return;
    const next = titleDraft.trim();
    if (!next || next === data.project.title) {
      setEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    try {
      const result = await renameProject(data.project.id, next);
      setData((prev) => (prev ? { ...prev, project: result.project } : prev));
      setEditingTitle(false);
      toast('Project renamed');
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not rename the project.', 'err');
    } finally {
      setSavingTitle(false);
    }
  };

  const retry = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await retryProject(data.project.id);
      toast('Processing restarted');
      await load(true);
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not restart processing.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const removeProject = async () => {
    if (!data) return;
    if (!window.confirm(`Delete "${data.project.title}" and all its clips permanently? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await deleteProject(data.project.id);
      toast('Project deleted');
      navigate('/projects');
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not delete the project.', 'err');
      setBusy(false);
    }
  };

  const onClipUpdated = (updated: Clip) => {
    setData((prev) => (prev ? { ...prev, clips: prev.clips.map((clip) => (clip.id === updated.id ? updated : clip)) } : prev));
  };

  const onClipDeleted = (deletedId: string) => {
    setData((prev) => {
      if (!prev) return prev;
      const removed = prev.clips.find((clip) => clip.id === deletedId);
      return {
        ...prev,
        clips: prev.clips.filter((clip) => clip.id !== deletedId),
        project: {
          ...prev.project,
          clipCount: Math.max(0, prev.project.clipCount - 1),
          clipCountDone: removed?.status === 'done' ? Math.max(0, prev.project.clipCountDone - 1) : prev.project.clipCountDone,
          clipCountFailed:
            removed?.status === 'failed' ? Math.max(0, prev.project.clipCountFailed - 1) : prev.project.clipCountFailed,
        },
      };
    });
  };

  if (error && !data) {
    return (
      <div className="page">
        <div className="panel message-panel">
          <div className="message-icon">
            <Icon name={notFound ? 'folder' : 'alert'} size={24} />
          </div>
          <h2>{notFound ? 'Project not found' : 'Project unavailable'}</h2>
          <p className="muted">{error}</p>
          <div className="message-actions">
            <Link to="/projects" className="btn btn-primary">
              <Icon name="arrowLeft" size={16} />
              Back to projects
            </Link>
            {!notFound && (
              <button type="button" className="btn btn-ghost" onClick={() => void load()}>
                <Icon name="retry" size={16} />
                Retry
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page">
        <div className="skeleton-block" aria-label="Loading project" />
        <div className="skeleton-block skeleton-short" aria-label="Loading clips" />
      </div>
    );
  }

  const { project, clips, events } = data;
  const active = project.status === 'queued' || project.status === 'processing';
  const failed = project.status === 'failed';
  const hasVideo = Boolean(project.width || project.sizeBytes > 0);
  const doneClips = clips.filter((clip) => clip.status === 'done');

  return (
    <div className="page">
      <Link to="/projects" className="back-link">
        <Icon name="arrowLeft" size={16} />
        All projects
      </Link>

      <section className="panel detail-head">
        <div className="detail-title-row">
          {editingTitle ? (
            <form
              className="title-form"
              onSubmit={(e) => {
                e.preventDefault();
                void saveTitle();
              }}
            >
              <input
                type="text"
                value={titleDraft}
                maxLength={120}
                autoFocus
                onChange={(e) => setTitleDraft(e.target.value)}
                aria-label="Project title"
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingTitle}>
                <Icon name="check" size={15} />
                {savingTitle ? 'Saving…' : 'Save'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingTitle(false)} disabled={savingTitle}>
                Cancel
              </button>
            </form>
          ) : (
            <h1 className="detail-title">
              {project.title}
              <button type="button" className="icon-btn icon-btn-inline" onClick={startEditTitle} aria-label="Rename project">
                <Icon name="edit" size={15} />
              </button>
            </h1>
          )}
          <StatusPill status={project.status} />
        </div>

        <div className="detail-meta">
          <span>{project.sourceType === 'url' ? 'Direct media link' : project.originalName || 'Video file'}</span>
          {project.sizeBytes > 0 && <span>{formatBytes(project.sizeBytes)}</span>}
          {project.durationSec !== null && <span>{formatLongDuration(project.durationSec)}</span>}
          {project.width && project.height ? (
            <span>
              {project.width}×{project.height}
            </span>
          ) : null}
          <span>Added {relativeTime(project.createdAt)}</span>
        </div>

        {project.sourceUrl && (
          <div className="detail-url">
            <Icon name="link" size={14} />
            <span className="truncate">{project.sourceUrl}</span>
          </div>
        )}

        {active && (
          <div className="detail-progress">
            <div className="between">
              <span className="stage-text">{project.stage || 'Waiting in queue'}</span>
              <span className="progress-num">{project.progress}%</span>
            </div>
            <div className="bar bar-lg">
              <div className="bar-fill" style={{ width: `${Math.max(4, Math.min(100, project.progress))}%` }} />
            </div>
            <p className="small-note">
              This page updates live. You can leave and come back — processing continues on the server.
            </p>
          </div>
        )}

        {failed && (
          <div className="fail-box" role="alert">
            <Icon name="alert" size={20} />
            <div className="fail-text">
              <strong>Processing stopped</strong>
              <p>{project.error ?? 'The render failed unexpectedly.'}</p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void retry()} disabled={busy}>
              <Icon name="retry" size={15} />
              Retry processing
            </button>
          </div>
        )}

        {(project.generator || project.transcriptSource || project.completedAt) && (
          <div className="detail-chips">
            {project.generator && (
              <span className="chip">
                <Icon name="spark" size={12} />
                Highlights: {project.generator}
              </span>
            )}
            {project.transcriptSource && (
              <span className="chip">
                <Icon name="film" size={12} />
                Transcript: {project.transcriptSource}
              </span>
            )}
            {project.completedAt && <span className="chip">Finished {relativeTime(project.completedAt)}</span>}
          </div>
        )}

        <div className="detail-actions">
          {project.clipCountDone > 0 && (
            <a className="btn btn-primary btn-sm" href={`/api/projects/${project.id}/clips.zip`} download>
              <Icon name="archive" size={15} />
              Download all clips (ZIP)
            </a>
          )}
          {failed && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void retry()} disabled={busy}>
              <Icon name="retry" size={15} />
              Retry
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm btn-danger" onClick={() => void removeProject()} disabled={busy}>
            <Icon name="trash" size={15} />
            {busy ? 'Working…' : 'Delete project'}
          </button>
        </div>
      </section>

      <section className="panel section-panel">
        <div className="section-head">
          <h2>
            <Icon name="film" size={18} />
            Clips
            <span className="count-badge">{clips.length}</span>
          </h2>
          {doneClips.length > 0 && (
            <span className="muted small">
              {doneClips.length} ready · original timestamps shown on each clip
            </span>
          )}
        </div>

        {clips.length === 0 ? (
          <div className="empty-state empty-inline">
            <div className="empty-icon">
              <Icon name={active ? 'clock' : 'film'} size={26} />
            </div>
            <h3>{active ? 'Clips are on the way' : 'No clips were generated'}</h3>
            <p className="muted">
              {active
                ? 'As soon as highlights are chosen and rendered, each clip will appear here automatically.'
                : failed
                  ? 'Processing did not finish. Review the error above and retry.'
                  : 'No strong self-contained moments were detected in this video.'}
            </p>
          </div>
        ) : (
          <div className="clips-grid">
            {clips.map((clip) => (
              <ClipCard key={clip.id} clip={clip} onUpdated={onClipUpdated} onDeleted={onClipDeleted} />
            ))}
          </div>
        )}
      </section>

      {events.length > 0 && (
        <section className="panel section-panel">
          <div className="section-head">
            <h2>
              <Icon name="clock" size={18} />
              Processing log
            </h2>
            <span className="muted small">Real job events recorded on the server</span>
          </div>
          <ol className="events">
            {events.map((event) => (
              <li key={event.id} className="event">
                <span className="event-dot" aria-hidden="true" />
                <div className="event-main">
                  <strong>{event.stage}</strong>
                  <span className="muted">{event.message}</span>
                </div>
                <span className="event-time">
                  {formatTime(event.progress >= 0 ? event.progress : 0)}% ·{' '}
                  {new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {hasVideo && (
        <details className="panel source-details">
          <summary>
            <Icon name="film" size={17} />
            Preview original video
            <span className="muted small">{project.durationSec ? formatLongDuration(project.durationSec) : ''}</span>
          </summary>
          <div className="source-player">
            <video src={`/api/projects/${project.id}/source`} controls playsInline preload="metadata" />
          </div>
        </details>
      )}
    </div>
  );
}
