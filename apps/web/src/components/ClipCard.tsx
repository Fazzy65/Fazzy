import { useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteClip, updateClip } from '../api';
import { ApiFailure } from '../api';
import { copyText, formatBytes, formatTime } from '../format';
import type { Clip, Platform } from '../types';
import Icon from './Icon';
import { useToast } from './Toast';

const PLATFORMS: Platform[] = ['tiktok', 'youtube_shorts', 'instagram_reels'];
const PLATFORM_LABELS: Record<Platform, string> = {
  tiktok: 'TikTok',
  youtube_shorts: 'YouTube Shorts',
  instagram_reels: 'Instagram Reels',
};

export default function ClipCard({
  clip,
  showProject = false,
  onUpdated,
  onDeleted,
}: {
  clip: Clip;
  showProject?: boolean;
  onUpdated: (clip: Clip) => void;
  onDeleted: (id: string) => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [title, setTitle] = useState(clip.title);
  const [caption, setCaption] = useState(clip.caption);
  const [description, setDescription] = useState(clip.description);
  const [hashtagsText, setHashtagsText] = useState(clip.hashtags.join(' '));
  const [platform, setPlatform] = useState<Platform>(clip.platform);

  const startEdit = () => {
    setTitle(clip.title);
    setCaption(clip.caption);
    setDescription(clip.description);
    setHashtagsText(clip.hashtags.join(' '));
    setPlatform(clip.platform);
    setEditing(true);
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      const hashtags = hashtagsText
        .split(/[\s,]+/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .map((tag) => tag.replace(/^#+/, ''));
      const result = await updateClip(clip.id, {
        title: title.trim() || clip.title,
        caption,
        description,
        hashtags,
        platform,
      });
      onUpdated(result.clip);
      setEditing(false);
      toast('Clip updated');
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not save the clip.', 'err');
    } finally {
      setSaving(false);
    }
  };

  const removeClip = async () => {
    if (!window.confirm(`Delete "${clip.title}" permanently? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await deleteClip(clip.id);
      toast('Clip deleted');
      onDeleted(clip.id);
    } catch (err) {
      toast(err instanceof ApiFailure ? err.message : 'Could not delete the clip.', 'err');
      setDeleting(false);
    }
  };

  const copy = async (text: string, label: string) => {
    const ok = await copyText(text);
    toast(ok ? `${label} copied` : 'Copy failed — select the text manually.', ok ? 'ok' : 'err');
  };

  const captionWithTags = [clip.caption, clip.hashtags.length > 0 ? clip.hashtags.map((tag) => `#${tag}`).join(' ') : '']
    .filter(Boolean)
    .join('\n\n');
  const fullPost = [clip.caption, clip.hashtags.map((tag) => `#${tag}`).join(' '), clip.description]
    .filter((part) => part.length > 0)
    .join('\n\n');

  const ready = clip.status === 'done' && Boolean(clip.fileUrl);

  return (
    <article className={`clip-card${editing ? ' clip-card-editing' : ''}`}>
      <div className="clip-stage">
        {ready && clip.fileUrl ? (
          <video src={clip.fileUrl} controls playsInline preload="metadata" />
        ) : (
          <div className="clip-placeholder">
            <Icon name={clip.status === 'failed' ? 'alert' : 'film'} size={30} />
            <span>{clip.status === 'failed' ? 'Render failed' : 'Rendering clip…'}</span>
            {clip.error && <small>{clip.error}</small>}
          </div>
        )}
        <span className="clip-badge">{clip.platformLabel}</span>
        <span className="clip-duration">{formatTime(clip.durationSec)}</span>
      </div>

      <div className="clip-body">
        {editing ? (
          <div className="clip-form">
            <label className="field">
              <span>Title</span>
              <input type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Caption</span>
              <textarea rows={2} value={caption} maxLength={600} onChange={(e) => setCaption(e.target.value)} />
            </label>
            <label className="field">
              <span>Posting description</span>
              <textarea rows={2} value={description} maxLength={800} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="field">
              <span>Hashtags</span>
              <input
                type="text"
                value={hashtagsText}
                onChange={(e) => setHashtagsText(e.target.value)}
                placeholder="#fyp #viral"
              />
            </label>
            <label className="field">
              <span>Suggested platform</span>
              <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
                {PLATFORMS.map((item) => (
                  <option key={item} value={item}>
                    {PLATFORM_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <div className="clip-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit()} disabled={saving}>
                <Icon name="check" size={15} />
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)} disabled={saving}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="clip-head">
              <h3 title={clip.title}>{clip.title}</h3>
              <span className="clip-source">
                {formatTime(clip.startSec)} – {formatTime(clip.endSec)}
                {clip.sizeBytes > 0 ? ` · ${formatBytes(clip.sizeBytes)}` : ''}
              </span>
            </div>
            {showProject && clip.projectTitle && (
              <Link to={`/projects/${clip.projectId}`} className="clip-project">
                <Icon name="folder" size={13} />
                {clip.projectTitle}
              </Link>
            )}
            {clip.quote && <p className="clip-quote">“{clip.quote}”</p>}
            <p className="clip-caption">{clip.caption}</p>
            {clip.hashtags.length > 0 && (
              <div className="tags">
                {clip.hashtags.map((tag) => (
                  <span key={tag} className="tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
            {clip.description && <p className="clip-desc">{clip.description}</p>}
            {clip.warnings.length > 0 && <p className="clip-note">{clip.warnings[0]}</p>}
            {clip.status === 'failed' && clip.error && <p className="clip-note clip-note-error">{clip.error}</p>}

            <div className="clip-actions">
              {ready && clip.fileUrl && (
                <>
                  <a className="btn btn-primary btn-sm" href={`/api/clips/${clip.id}/file?download=1`} download>
                    <Icon name="download" size={15} />
                    Download clip
                  </a>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void copy(captionWithTags, 'Caption + hashtags')}
                  >
                    <Icon name="copy" size={15} />
                    Copy caption
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy(fullPost, 'Full post')}>
                    <Icon name="copy" size={15} />
                    Copy post
                  </button>
                </>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={startEdit} disabled={deleting}>
                <Icon name="edit" size={15} />
                Edit
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-danger"
                onClick={() => void removeClip()}
                disabled={deleting}
              >
                <Icon name="trash" size={15} />
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
