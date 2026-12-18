import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiFailure, listClips } from '../api';
import ClipCard from '../components/ClipCard';
import Icon from '../components/Icon';
import type { Clip, Platform } from '../types';

type PlatformFilter = 'all' | Platform;

const PLATFORM_FILTERS: Array<{ key: PlatformFilter; label: string }> = [
  { key: 'all', label: 'All platforms' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'youtube_shorts', label: 'YouTube Shorts' },
  { key: 'instagram_reels', label: 'Instagram Reels' },
];

export default function Library() {
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<PlatformFilter>('all');

  const load = useCallback(async (silent = false) => {
    try {
      const result = await listClips();
      setClips(result.clips);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof ApiFailure ? err.message : 'Could not load the clip library.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = clips ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((clip) => {
      if (platform !== 'all' && clip.platform !== platform) return false;
      if (!q) return true;
      const haystack = [clip.title, clip.caption, clip.description, clip.projectTitle ?? '', clip.hashtags.join(' ')]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [clips, query, platform]);

  const onUpdated = (updated: Clip) => {
    setClips((prev) => (prev ? prev.map((clip) => (clip.id === updated.id ? updated : clip)) : prev));
  };
  const onDeleted = (id: string) => {
    setClips((prev) => (prev ? prev.filter((clip) => clip.id !== id) : prev));
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Clip Library</h1>
        <p className="muted">Every finished clip across all your videos — preview, rename, edit post text or download.</p>
      </div>

      <div className="library-tools">
        <div className="input-with-icon search-box">
          <Icon name="search" size={16} />
          <input
            type="search"
            placeholder="Search titles, captions, hashtags or projects…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search clips"
          />
        </div>
        <div className="chips-row" role="tablist" aria-label="Filter by platform">
          {PLATFORM_FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={platform === item.key}
              className={`chip-btn${platform === item.key ? ' chip-btn-active' : ''}`}
              onClick={() => setPlatform(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && !clips ? (
        <div className="panel message-panel">
          <div className="message-icon">
            <Icon name="alert" size={24} />
          </div>
          <h2>Library unavailable</h2>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            <Icon name="retry" size={16} />
            Retry
          </button>
        </div>
      ) : !clips ? (
        <div className="skeleton-block" aria-label="Loading clips" />
      ) : filtered.length === 0 ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <Icon name="film" size={28} />
          </div>
          <h3>{clips.length === 0 ? 'No clips yet' : 'No clips match your filters'}</h3>
          <p className="muted">
            {clips.length === 0
              ? 'Finished clips will appear here automatically once a video has been processed.'
              : 'Try a different search or platform filter.'}
          </p>
        </div>
      ) : (
        <>
          <p className="muted small">
            Showing {filtered.length} of {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
          </p>
          <div className="clips-grid">
            {filtered.map((clip) => (
              <ClipCard key={clip.id} clip={clip} showProject onUpdated={onUpdated} onDeleted={onDeleted} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
