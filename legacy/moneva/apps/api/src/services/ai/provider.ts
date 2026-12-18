import type { AssistantProviderInfo } from '@moneva/shared';
import { contextSummary, type AssistantContext, type AssistantDraft } from './engine.js';

/**
 * Provider adapter layer.
 *
 * MONEVA ships with a local, deterministic engine so the platform costs nothing
 * to run. Any OpenAI-compatible endpoint can be enabled later by supplying
 * AI_BASE_URL / AI_API_KEY / AI_MODEL — including a free or self-hosted model.
 * The local engine remains the fallback so a missing key or an upstream outage
 * never breaks the assistant.
 */

export type AiCompletionRequest = {
  system: string;
  prompt: string;
  maxTokens?: number;
};

export type AiCompletion = {
  text: string;
  provider: AssistantProviderInfo;
};

export interface AiProvider {
  info: AssistantProviderInfo;
  available(): boolean;
  complete(request: AiCompletionRequest): Promise<AiCompletion>;
}

/** Renders a structured draft as the plain-text message stored in a thread. */
export function formatDraft(draft: AssistantDraft): string {
  const lines: string[] = [draft.content, ''];
  for (const section of draft.sections) {
    lines.push(section.heading.toUpperCase());
    if (section.body) lines.push(section.body);
    if (section.bullets?.length) {
      for (const bullet of section.bullets) lines.push(`• ${bullet}`);
    }
    lines.push('');
  }
  if (draft.actions.length) {
    lines.push(`Next: ${draft.actions.map((action) => action.label).join(' · ')}`);
  }
  return lines.join('\n').trim();
}

export const LOCAL_PROVIDER_INFO: AssistantProviderInfo = {
  id: 'local-engine',
  label: 'MONEVA local engine',
  external: false,
};

const localProvider: AiProvider = {
  info: LOCAL_PROVIDER_INFO,
  available: () => true,
  complete: async (request) => ({ text: request.prompt, provider: LOCAL_PROVIDER_INFO }),
};

type ExternalConfig = { baseUrl: string; apiKey: string; model: string };

function externalConfig(): ExternalConfig | null {
  const baseUrl = process.env.AI_BASE_URL?.trim();
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!baseUrl || !apiKey) return null;
  return { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey, model: process.env.AI_MODEL?.trim() || 'gpt-4o-mini' };
}

function createExternalProvider(config: ExternalConfig): AiProvider {
  const info: AssistantProviderInfo = {
    id: 'openai-compatible',
    label: `Connected model (${config.model})`,
    external: true,
  };

  return {
    info,
    available: () => true,
    complete: async (request) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20_000);
      try {
        const response = await fetch(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            temperature: 0.6,
            max_tokens: request.maxTokens ?? 700,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.prompt },
            ],
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Provider responded with ${response.status}`);
        }

        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = payload.choices?.[0]?.message?.content?.trim();
        if (!text) throw new Error('Provider returned an empty completion');
        return { text, provider: info };
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

export function getProvider(): AiProvider {
  const config = externalConfig();
  return config ? createExternalProvider(config) : localProvider;
}

export function getProviderInfo(): AssistantProviderInfo {
  return getProvider().info;
}

const SYSTEM_PROMPT = [
  'You are the MONEVA AI business assistant for a solo founder or small team.',
  'Be concrete, practical and encouraging. Use short paragraphs and bullets.',
  'Never invent credentials, prices charged by MONEVA, or legal advice.',
  'Answer in the workspace currency and keep the reply under 350 words.',
].join(' ');

/**
 * Produces the reply text. The structured sections and routing actions always
 * come from the deterministic engine, so the user experience degrades safely.
 */
export async function composeReply(
  draft: AssistantDraft,
  ctx: AssistantContext,
): Promise<AiCompletion> {
  const local = formatDraft(draft);
  const provider = getProvider();
  if (!provider.info.external) return { text: local, provider: provider.info };

  try {
    const completion = await provider.complete({
      system: SYSTEM_PROMPT,
      prompt: `Workspace context:\n${contextSummary(ctx)}\n\nUser request:\n${draft.content}\n\nDraft plan to improve:\n${local}`,
    });
    return completion;
  } catch {
    // A configured provider that is down must not break the assistant.
    return { text: local, provider: LOCAL_PROVIDER_INFO };
  }
}
