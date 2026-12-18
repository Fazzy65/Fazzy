import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AssistantBootstrap,
  AssistantMessage,
  AssistantQuota,
  AssistantReplyPayload,
  AssistantThread,
} from '@moneva/shared';
import { ApiRequestError, apiRequest } from '../api';
import { Badge, Button, PageHeader, Progress, TextArea } from '../components/ui';
import '../assistant.css';

export default function Assistant() {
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
      if (content.length < 2 || sending) return;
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
      const result = await apiRequest<{ thread: AssistantThread }>('/assistant/reset', {
        method: 'POST',
        body: {},
      });
      setThread(result.thread);
      setMessages([]);
      setError(null);
    } catch {
      setError('Could not start a new conversation.');
    }
  }, []);

  const submit = () => {
    void send(input);
  };

  return (
    <div className="stack" style={{ gap: '1rem' }}>
      <PageHeader
        title="AI Assistant"
        subtitle="One conversation that understands your workspace and routes work to the right module."
        actions={
          <Button variant="ghost" size="sm" onClick={() => void reset()} disabled={sending}>
            New conversation
          </Button>
        }
      />

      <section className="card assistant-meta">
        <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <Badge tone={external ? 'ok' : 'info'}>{external ? 'Connected model' : 'Local engine · no paid API'}</Badge>
          <span className="tiny muted">{providerLabel}</span>
          {thread ? <span className="tiny muted">· {thread.title}</span> : null}
        </div>
        <div className="assistant-quota-block">
          {quota ? (
            <Progress
              value={quota.used}
              max={quota.limit}
              label={`${quota.remaining} of ${quota.limit} generations left`}
            />
          ) : (
            <span className="tiny muted">Checking quota…</span>
          )}
        </div>
      </section>

      <section className="card assistant-panel">
        <div className="assistant-log" aria-live="polite" aria-label="Conversation">
          {loading ? <p className="small muted">Loading your conversation…</p> : null}

          {!loading && messages.length === 0 && !pending ? (
            <div className="assistant-welcome">
              <h3>What are we building today?</h3>
              <p className="small muted">
                Describe your goal in plain language. You get a structured plan, priced in your workspace currency, with a clear
                next action.
              </p>
              <div className="assistant-chips">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="assistant-chip"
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
            <article key={message.id} className={`assistant-bubble ${message.role === 'user' ? 'is-user' : 'is-ai'}`}>
              <div className="assistant-role">{message.role === 'user' ? 'You' : 'MONEVA'}</div>
              {message.role === 'assistant' && message.sections.length > 0 ? (
                <div className="assistant-sections">
                  {message.sections.map((section) => (
                    <div key={section.heading} className="assistant-section">
                      <h4>{section.heading}</h4>
                      {section.body ? <p>{section.body}</p> : null}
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
                <p className="assistant-text">{message.content}</p>
              )}

              {message.role === 'assistant' && message.actions.length > 0 ? (
                <div className="assistant-chips">
                  {message.actions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      className="assistant-chip is-action"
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
            <article className="assistant-bubble is-user is-pending">
              <div className="assistant-role">You</div>
              <p className="assistant-text">{pending}</p>
            </article>
          ) : null}

          {sending ? (
            <div className="assistant-typing" role="status">
              <span className="dot" />
              <span className="dot" />
              <span className="dot" />
              <span className="tiny muted">MONEVA is planning</span>
            </div>
          ) : null}

          <div ref={endRef} />
        </div>

        {error ? (
          <div className="assistant-error" role="alert">
            <span>{error}</span>
            {quotaBlocked ? (
              <a className="btn btn-primary btn-sm" href="/app/pricing">
                See plans
              </a>
            ) : null}
          </div>
        ) : null}

        <form
          className="assistant-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor="assistant-input" className="visually-hidden" style={{ position: 'absolute', left: '-9999px' }}>
            Message the assistant
          </label>
          <TextArea
            id="assistant-input"
            rows={2}
            maxLength={1200}
            placeholder="e.g. Find an income opportunity for a freelance designer"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            disabled={sending}
          />
          <Button type="submit" disabled={sending || input.trim().length < 2}>
            {sending ? 'Planning…' : 'Send'}
          </Button>
        </form>
        <p className="tiny muted assistant-footnote">
          Every message uses one AI generation. Plans come from MONEVA's local engine and are guidance, not financial or legal
          advice.
        </p>
      </section>
    </div>
  );
}
