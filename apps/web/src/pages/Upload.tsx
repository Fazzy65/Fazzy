import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiFailure, submitUrl, uploadVideo, type UploadHandle } from '../api';
import Icon from '../components/Icon';
import { useToast } from '../components/Toast';
import { formatBytes, formatLongDuration } from '../format';
import type { SessionInfo } from '../types';

const ACCEPT = '.mp4,.mov,.webm,video/mp4,video/quicktime,video/webm';
const MAX_UPLOAD_MB = 1024;

interface VideoMeta {
  duration: number;
  width: number;
  height: number;
}

export default function Upload({ session }: { session: SessionInfo }) {
  const navigate = useNavigate();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const handleRef = useRef<UploadHandle | null>(null);

  const [tab, setTab] = useState<'file' | 'url'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const readMeta = (selected: File) => {
    setMeta(null);
    try {
      const objectUrl = URL.createObjectURL(selected);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        setMeta({ duration: video.duration, width: video.videoWidth, height: video.videoHeight });
        URL.revokeObjectURL(objectUrl);
      };
      video.onerror = () => {
        URL.revokeObjectURL(objectUrl);
      };
      video.src = objectUrl;
    } catch {
      /* metadata preview is optional */
    }
  };

  const selectFile = (selected: File | undefined | null) => {
    if (!selected) return;
    setFileError(null);
    setProgress(null);
    if (!/\.(mp4|mov|webm)$/i.test(selected.name) && !/^video\/(mp4|quicktime|webm)$/i.test(selected.type)) {
      setFileError('Unsupported file type. Upload MP4, MOV or WEBM videos.');
      return;
    }
    if (selected.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setFileError(`That file is ${formatBytes(selected.size)}. The current limit is ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setFile(selected);
    readMeta(selected);
  };

  const clearFile = () => {
    handleRef.current?.abort();
    handleRef.current = null;
    setFile(null);
    setMeta(null);
    setProgress(null);
    setFileError(null);
    setUploading(false);
  };

  const startUpload = async () => {
    if (!file || uploading) return;
    setUploading(true);
    setProgress(0);
    setFileError(null);
    const handle = uploadVideo(file, (percent) => setProgress(percent));
    handleRef.current = handle;
    try {
      const { project } = await handle.promise;
      toast('Upload received — clipping started');
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setUploading(false);
      setProgress(null);
      if (err instanceof ApiFailure && err.code === 'aborted') {
        setFileError('Upload cancelled.');
      } else if (err instanceof ApiFailure && err.status === 401) {
        setFileError('Your session expired. Please sign in again.');
      } else {
        const message = err instanceof ApiFailure ? err.message : 'The upload failed. Please try again.';
        setFileError(message);
        toast(message, 'err');
      }
    }
  };

  const startUrl = async () => {
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setUrlError('Enter a full link starting with http:// or https://');
      return;
    }
    setUrlBusy(true);
    setUrlError(null);
    try {
      const { project } = await submitUrl(trimmed);
      toast('Link accepted — processing started');
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setUrlError(err instanceof ApiFailure ? err.message : 'Could not start processing from that link.');
    } finally {
      setUrlBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Clip a new video</h1>
        <p className="muted">
          Upload a long video file or paste a supported direct media link. FAZZY analyses it, finds the strongest
          moments and renders vertical clips ready to post.
        </p>
      </div>

      {!session.aiConfigured && (
        <section className="notice panel">
          <Icon name="alert" size={18} />
          <p>
            <strong>Local analysis mode.</strong> No AI provider key is configured yet, so highlights use audio-energy
            and speech-pattern heuristics and clips render <em>without</em> spoken-word captions. Add{' '}
            <code>OPENAI_API_KEY</code> to enable transcription and AI highlight scoring.
          </p>
        </section>
      )}

      <section className="panel upload-panel">
        <div className="tabs" role="tablist" aria-label="Video source">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'file'}
            className={`tab${tab === 'file' ? ' tab-active' : ''}`}
            onClick={() => setTab('file')}
          >
            <Icon name="upload" size={15} />
            Upload file
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'url'}
            className={`tab${tab === 'url' ? ' tab-active' : ''}`}
            onClick={() => setTab('url')}
          >
            <Icon name="link" size={15} />
            Paste video link
          </button>
        </div>

        {tab === 'file' ? (
          <div className="upload-tab-body">
            {!file ? (
              <div
                className={`dropzone${dragging ? ' dropzone-active' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => inputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  selectFile(e.dataTransfer.files[0]);
                }}
              >
                <div className="drop-icon">
                  <Icon name="upload" size={28} />
                </div>
                <div className="drop-title">Drag and drop your video here</div>
                <p className="muted small">MP4, MOV or WEBM · up to {MAX_UPLOAD_MB} MB · long videos welcome</p>
                <span className="btn btn-primary">
                  <Icon name="folder" size={16} />
                  Choose video file
                </span>
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPT}
                  className="visually-hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    selectFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
            ) : (
              <div className="selected-file">
                <div className="file-card">
                  <span className="file-thumb">
                    <Icon name="film" size={22} />
                  </span>
                  <div className="file-info">
                    <span className="file-name">{file.name}</span>
                    <span className="file-meta">
                      {formatBytes(file.size)}
                      {meta && meta.duration > 0 ? ` · ${formatLongDuration(meta.duration)}` : ''}
                      {meta && meta.width > 0 ? ` · ${meta.width}×${meta.height}` : ''}
                    </span>
                  </div>
                  {!uploading && (
                    <button type="button" className="icon-btn" onClick={clearFile} aria-label="Remove selected video">
                      <Icon name="close" size={17} />
                    </button>
                  )}
                </div>

                {uploading && (
                  <div className="upload-progress">
                    <div className="between small">
                      <span className="muted">Uploading {file.name}</span>
                      <span className="progress-num">{progress ?? 0}%</span>
                    </div>
                    <div className="bar bar-lg">
                      <div className="bar-fill" style={{ width: `${Math.max(3, Math.min(100, progress ?? 0))}%` }} />
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={clearFile}>
                      Cancel upload
                    </button>
                  </div>
                )}

                {fileError && (
                  <div className="form-error" role="alert">
                    <Icon name="alert" size={15} />
                    <span>{fileError}</span>
                  </div>
                )}

                {!uploading && (
                  <div className="upload-actions">
                    <button type="button" className="btn btn-primary btn-lg" onClick={() => void startUpload()}>
                      <Icon name="spark" size={18} />
                      Start clipping
                    </button>
                    <button type="button" className="btn btn-ghost btn-lg" onClick={() => inputRef.current?.click()}>
                      Replace video
                    </button>
                    {!file && (
                      <input
                        ref={inputRef}
                        type="file"
                        accept={ACCEPT}
                        className="visually-hidden"
                        onChange={(e) => {
                          selectFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
            {fileError && !file && (
              <div className="form-error" role="alert">
                <Icon name="alert" size={15} />
                <span>{fileError}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="upload-tab-body">
            <form
              className="url-form"
              onSubmit={(e) => {
                e.preventDefault();
                void startUrl();
              }}
            >
              <label className="field">
                <span>Direct video link</span>
                <div className="input-with-icon">
                  <Icon name="link" size={16} />
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://example.com/video.mp4"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    disabled={urlBusy}
                  />
                </div>
              </label>
              <p className="small-note">
                Use a link that points straight to a video file (MP4, WEBM, MOV). Page links from YouTube, TikTok,
                Instagram and similar platforms are blocked on purpose — those platforms prohibit downloading and we
                do not bypass them. Download the file you own and upload it instead.
              </p>
              {urlError && (
                <div className="form-error" role="alert">
                  <Icon name="alert" size={15} />
                  <span>{urlError}</span>
                </div>
              )}
              <button type="submit" className="btn btn-primary btn-lg" disabled={urlBusy || url.trim().length === 0}>
                <Icon name="spark" size={18} />
                {urlBusy ? 'Checking link…' : 'Fetch and start clipping'}
              </button>
            </form>
          </div>
        )}
      </section>

      <section className="panel section-panel">
        <div className="section-head">
          <h2>
            <Icon name="spark" size={18} />
            What happens next
          </h2>
        </div>
        <ol className="steps">
          <li>
            <span className="step-num">1</span>
            <div>
              <strong>Ingest &amp; inspect</strong>
              <p className="muted small">The video is validated, its duration and dimensions read, and audio extracted.</p>
            </div>
          </li>
          <li>
            <span className="step-num">2</span>
            <div>
              <strong>Analyse speech &amp; energy</strong>
              <p className="muted small">
                {session.aiConfigured
                  ? 'Spoken dialogue is transcribed word-by-word and scored with AI for engaging moments.'
                  : 'Audio energy is mapped second-by-second to locate active, engaging stretches.'}
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">3</span>
            <div>
              <strong>Find highlights</strong>
              <p className="muted small">
                Strong opening hooks, complete thoughts, no mid-sentence cuts and no duplicate clips. Clip count adapts
                to video length and highlight quality.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">4</span>
            <div>
              <strong>Render 9:16 clips</strong>
              <p className="muted small">
                Vertical reframing, animated captions with highlighted keywords, smoother voice audio and title,
                caption and hashtag suggestions per clip.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">5</span>
            <div>
              <strong>Review &amp; download</strong>
              <p className="muted small">Preview each clip, rename or edit post text, then download individually or as a ZIP.</p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
