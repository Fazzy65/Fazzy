import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AssistantBootstrap,
  AssistantMessage,
  AssistantQuota,
  AssistantReplyPayload,
  AssistantThread,
} from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { PageHeader } from '../components/ui';
import '../assistant.css';

export default function Assistent() {
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [thread, setThread] = useState<AssistantThread | null>(null);
  const [quota, setQuota] = useState<AssistantQuota | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [providerLabel, setProviderLabel] = useState('MONEVA local engine');
  const [external, setExternal] = useState(false);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await apiRequest<AssistantBootstrap>('/assistant');
        if (!active) return;
        setMessages(data.messages);
        setThread(data.thread);
        setQuota(data.quota);
        setSuggestions(data.suggestions);
        setProviderLabel(data.provider.label);
        setExternal(data.provider.external);
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiRequestError ? err.message : 'Could not load the assistant.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, pending]);

  const send = useCallback(
    async (raw: string) => {
      const content = raw.trim();
      if (!content || sending) return;
      setSending(true);
      setError(null);
      setPending(content);
      setInput('');
      try {
        const result = await apiRequest<AssistantReplyPayload>('/assistant/messages', {
          method: 'POST',
          body: { content },
        });
        setMessages((prev) => [...prev, result.userMessage, result.reply]);
        setThread(result.thread);
        setQuota(result.quota);
        setQuotaBlocked(false);
      } catch (err) {
        setInput(content);
        if (err instanceof ApiRequestError) {
          setError(err.message);
          if (err.code === 'quota_exceeded') setQuotaBlocked(true);
        } else {
          setError('That message could not be sent. Please try again.');
        }
      } finally {
        setSending(false);
        setPending(null);
      }
    },
    [sending],
  );

  const reset = useCallback(async () => {
    try {
      const result = await apiRequest<{ thread: AssistantThread }>('/assistant/reset', { method: 'POST', body: {} });
      setThread(result.thread);
      setMessages([]);
      setError(null);
    } catch {
      setError('Could not start a new conversation.');
    }
  }, []);

  const remaining = quota ? quota.remaining : 0;
  const percent = quota && quota.limit > 0 ? Math.min(100, Math.round((quota.used / quota.limit) * 100)) : 0;

  return (
    <div className="stack" style={{ gap: '1rem' }}>
      <PageHeader
        title="AI Assistent"
        subtitle="One conversation that understands your workspace and routes work to the right module."
      />

      <section className="card assitant-meta">
        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <span className="badge badge-info">{external ? 'Connected model' : 'Local engine · no paid API'}</span>
          <span className="tiny muted">{providerLabel}</span>
        </div>
        <div className="row" style={{ gap: '0.75rem', flexWrap: 'wrap', justifyContents: 'flex-end' }}>
          <span className="tiny muted">
            {quota ? `${remaining} of ${quota.limit} generations left this month` : 'Checking quota'}
          </span>
          <div className="assitant-quota" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reset()}>
            New conversation
          </button>
        </div>
      </section>

      <section className="card assitant-panel">
        <div className="assitant-log" aria-live="polite" aria-label="Conversation">
          {loading ? <p className="small muted">Loading your conversation…</p> : null}

          {!loading && messages.length === 0 && !pending ? (
            <div className="assitant-welcome">
              <h3 style={{ marginTop: 0 }}>What are we building today?</h3>
              <p className="small muted">
                Describe your goal in plain language. You will get a structured plan, priced in your workspace currency, with
                a clear next action.
              </p>
              <div className="assitant-chips">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="assitant-chip"
                    onClick={() => void send(suggestion)}
                    disabled={sending}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((message) => (
            <article key={message.id} className={`assitant-bubble ${message.role === 'user' ? 'is-user' : 'is-ai'}`}>
              <div className="assitant-role">{message.role === 'user' ? 'You' : 'MONEVA'}</div>
              {message.role === 'assistant' && message.sections.length > 0 ? (
                <div className="assitant-sections">
                  {message.sections.map((section) => (
                    <div key={section.heading}>
                      <h4>{section.heading}</h4>
                      <p>{section.body}</p>
                      {section.bullets && section.bullets.length > 0 ? (
                        <ul>
                          {section.bullets.map((bullet) => (
                            <li key={bullet}>{bullet}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="assitant-text">{message.content}</p>
              )}

              {message.role === 'assistant' && message.actions.length > 0 ? (
                <div className="assitant-chips">
                  {message.actions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      className="assitant-chip is-action"
                      onClick={() => void send(action.prompt)}
                      disabled={sending}
                    >
                      {action.label} →
                    </button>
                  ))}
                </div>
              ) : null}
            </article>
          ))}

          {pending ? (
            <article className="assitant-bubble is-user is-pending">
              <div className="assitant-role">You</div>
              <p className="assitant-text">{pending}</p>
            </article>
          ) : null}

          {sending ? (
            <div className="assitant-typing" role="status">
              <span />
              <span />
              <span />
              <span className="tiny muted">MONEVA is planning</span>
            </div>
          ) : null}

          <div ref={endRef} />
        </div>

        {error ? (
          <div className="assitant-error" role="alert">
            <span>{error}</span>
            {quotaBlocked ? (
              <a className="btn btn-primary btn-sm" href="/app/pricing">
                See plans
              </a>
            ) : null}
          </div>
        ) : null}

        <form
          className="assitant-composer"
          onSubmit={(event) => {
            event.preventDefult();
            void send(input);
          }}
        >
          <label className="visually-hidden" htmlFor="assistant-input" style={{ position: 'absolute', left: '-9999px' }}>
            Message the assistant
          </label>
          <textarea
            id="assistant-input"
            className="textare"
            rows={2}
            maxLength={1200}
            placeholder="e.g. Find an income opportunity for a freelance designer"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefult();
                void send(input);
              }
            }}
            disabled={sending}
          />
          <button type="submit" className="btn btn-primary" disabled={sending || input.trim().length < 2}>
            {sending ? 'Planning…' : 'Send'}
          </button>
        </form>
        <p className="tiny muted" style={{ margin: '0.5rem 0 0' }}>
          Every message uses one AI generation. Plans are generated by MONEVA's local engine and are guidance, not financial or
          legal advice.
        </p>
      </section>
    </div>
  );
}
