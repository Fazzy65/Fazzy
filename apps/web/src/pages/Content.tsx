import { useEffect, useState } from 'react';
import type { ContentChannel, ContentPiece } from '@moneva/shared';
import { CONTENT_CHANNELS, CONTENT_CHANNEL_LABELS } from '@moneva/shared';
import { ApiRequestError, apiRequest, fieldErrors } from '../api';
import { Alert, Badge, Button, Field, PageHeader, Select, TextInput } from '../components/ui';
import '../growth.css';

const TONES = ['friendly', 'professional', 'bold', 'playful'] as const;
const GOALS = [
  { value: 'awareness', label: 'Get seen' },
  { value: 'leads', label: 'Collect leads' },
  { value: 'sales', label: 'Sell an offer' },
  { value: 'authority', label: 'Build authority' },
] as const;

function PieceCard({ piece }: { piece: ContentPiece }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    const text = [piece.title, '', piece.hook, '', piece.body, '', piece.hashtags.join(' ')].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="card stack">
      <div className="spread">
        <Badge tone="info">{CONTENT_CHANNEL_LABELS[piece.channel]}</Badge>
        <Button type="button" variant="ghost" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <h3 style={{ margin: 0 }}>{piece.title}</h3>
      <p style={{ margin: 0 }}>
        <strong>{piece.hook}</strong>
      </p>
      <pre className="piece-body">{piece.body}</pre>
      <p className="muted" style={{ margin: 0 }}>
        {piece.cta}
      </p>
      {piece.hashtags.length ? <p className="hashtags">{piece.hashtags.join(' ')}</p> : null}
    </article>
  );
}

export default function Content() {
  const [channel, setChannel] = useState<ContentChannel>('instagram');
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [tone, setTone] = useState<(typeof TONES)[number]>('friendly');
  const [goal, setGoal] = useState<(typeof GOALS)[number]['value']>('leads');
  const [count, setCount] = useState('3');
  const [pieces, setPieces] = useState<ContentPiece[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ pieces: ContentPiece[] }>('/content')
      .then((data) => setPieces(data.pieces))
      .catch(() => setPieces([]));
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const data = await apiRequest<{ pieces: ContentPiece[] }>('/content', {
        method: 'POST',
        body: {
          channel,
          topic,
          audience,
          tone,
          goal,
          count: Number(count) || 3,
        },
      });
      setPieces((current) => [...data.pieces, ...current].slice(0, 30));
    } catch (caught) {
      if (caught instanceof ApiRequestError) {
        setError(caught.message);
        setErrors(fieldErrors(caught));
      } else {
        setError('Could not generate content. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: '1.1rem' }}>
      <PageHeader
        title="AI Content Studio"
        subtitle="Channel-ready posts, emails and scripts in your voice — copy and publish anywhere."
        actions={<Badge tone="info">{count} generations per batch</Badge>}
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <form className="card stack" onSubmit={submit}>
        <div className="grid grid-2">
          <Field label="Channel" htmlFor="content-channel">
            <Select
              id="content-channel"
              value={channel}
              onChange={(event) => setChannel(event.target.value as ContentChannel)}
            >
              {CONTENT_CHANNELS.map((item) => (
                <option key={item} value={item}>
                  {CONTENT_CHANNEL_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Pieces" htmlFor="content-count" error={errors.count}>
            <TextInput
              id="content-count"
              type="number"
              min={1}
              max={5}
              value={count}
              onChange={(event) => setCount(event.target.value)}
            />
          </Field>
        </div>

        <Field label="Topic" htmlFor="content-topic" error={errors.topic}>
          <TextInput
            id="content-topic"
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            placeholder="pricing a first freelance project"
            invalid={Boolean(errors.topic)}
          />
        </Field>

        <Field label="Audience" htmlFor="content-audience" error={errors.audience}>
          <TextInput
            id="content-audience"
            value={audience}
            onChange={(event) => setAudience(event.target.value)}
            placeholder="new freelancers"
            invalid={Boolean(errors.audience)}
          />
        </Field>

        <div className="grid grid-2">
          <Field label="Tone" htmlFor="content-tone">
            <Select id="content-tone" value={tone} onChange={(event) => setTone(event.target.value as typeof tone)}>
              {TONES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Goal" htmlFor="content-goal">
            <Select id="content-goal" value={goal} onChange={(event) => setGoal(event.target.value as typeof goal)}>
              {GOALS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Button type="submit" disabled={busy}>
          {busy ? 'Writing…' : 'Generate content'}
        </Button>
      </form>

      {pieces.length ? (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          {pieces.map((piece) => (
            <PieceCard key={piece.id} piece={piece} />
          ))}
        </div>
      ) : (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No content yet. Generate a batch and it will be saved to this workspace.
          </p>
        </div>
      )}
    </div>
  );
}
