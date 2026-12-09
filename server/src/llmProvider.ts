import {
  formatMoneyValue,
  type AgentRuntimeState,
  type CurrencyCode,
  type DeliverableArtifact,
  type LanguageCode,
  type LlmBrainMode,
  type LlmConfigStatus,
  type WorkTask,
} from '../../shared/types.js';

interface LlmRuntimeSettings {
  mode: LlmBrainMode;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  quantization: string;
  parameterSize: string;
}

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434/v1';
export const DEFAULT_OLLAMA_MODEL = 'qwen2.5-coder:3b';
export const DEFAULT_CLAUDE_URL = 'https://api.anthropic.com/v1';
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-20250514';
export const DEFAULT_OPENCODE_URL = 'https://opencode.ai/zen/v1';
export const DEFAULT_OPENCODE_MODEL = 'big-pickle';
export const DEFAULT_OPENAI_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export class HybridAiBrain {
  private settings: LlmRuntimeSettings;
  private activeCalls = 0;
  private codegenActive = false;
  private readonly maxConcurrentCalls = 2;
  private localQueue: Promise<void> = Promise.resolve();
  private localQueueDepth = 0;

  constructor(initial?: Partial<LlmRuntimeSettings>) {
    const apiKey = initial?.apiKey?.trim() ?? '';
    let mode: LlmBrainMode = initial?.mode ?? 'ollama_q4';

    if (!initial?.mode) {
      if (apiKey.startsWith('sk-ant-')) {
        mode = 'claude_api';
      } else if (apiKey) {
        mode = 'live_llm';
      } else {
        mode = 'ollama_q4';
      }
    }

    const defaultBaseUrl =
      mode === 'claude_api'
        ? DEFAULT_CLAUDE_URL
        : mode === 'opencode_ai'
          ? DEFAULT_OPENCODE_URL
          : mode === 'live_llm'
            ? DEFAULT_OPENAI_URL
            : DEFAULT_OLLAMA_URL;

    const defaultModel =
      mode === 'claude_api'
        ? DEFAULT_CLAUDE_MODEL
        : mode === 'opencode_ai'
          ? DEFAULT_OPENCODE_MODEL
          : mode === 'live_llm'
            ? DEFAULT_OPENAI_MODEL
            : DEFAULT_OLLAMA_MODEL;

    const baseUrl = (initial?.baseUrl?.trim() || defaultBaseUrl).replace(/\/+$/, '');
    const model = initial?.model?.trim() || defaultModel;

    this.settings = {
      mode,
      apiKey,
      baseUrl,
      model,
    };
  }

  private isLocalUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      return (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'host.docker.internal' ||
        parsed.hostname === 'ollama'
      );
    } catch {
      return false;
    }
  }

  public updateSettings(next: Partial<LlmRuntimeSettings>): LlmConfigStatus {
    if (next.mode) {
      this.settings.mode = next.mode;
    }
    if (next.apiKey !== undefined && next.apiKey.trim() !== '') {
      this.settings.apiKey = next.apiKey.trim();
    } else if (next.mode === 'offline_autopilot') {
      // Allow switching to offline rules without wiping stored keys unless explicitly cleared
    }
    if (next.baseUrl !== undefined && next.baseUrl.trim()) {
      this.settings.baseUrl = next.baseUrl.trim().replace(/\/+$/, '');
    } else if (next.mode === 'claude_api' && this.isLocalUrl(this.settings.baseUrl)) {
      this.settings.baseUrl = DEFAULT_CLAUDE_URL;
    } else if (
      next.mode === 'opencode_ai' &&
      !this.settings.baseUrl.includes('opencode.ai')
    ) {
      this.settings.baseUrl = DEFAULT_OPENCODE_URL;
    } else if (next.mode === 'ollama_q4' && !this.isLocalUrl(this.settings.baseUrl)) {
      this.settings.baseUrl = DEFAULT_OLLAMA_URL;
    }
    if (next.model !== undefined && next.model.trim()) {
      this.settings.model = next.model.trim();
    }
    return this.getStatus();
  }

  public getPersistedSettings(): LlmRuntimeSettings {
    return { ...this.settings };
  }

  public getStatus(): LlmConfigStatus {
    const hasApiKey = Boolean(this.settings.apiKey);
    const configured =
      this.settings.mode === 'ollama_q4' ||
      (this.settings.mode === 'claude_api' && hasApiKey) ||
      (this.settings.mode === 'opencode_ai' && hasApiKey) ||
      (this.settings.mode === 'live_llm' &&
        (hasApiKey || this.isLocalUrl(this.settings.baseUrl)));

    return {
      configured,
      hasApiKey,
      providerUrl: this.settings.baseUrl,
      model: this.settings.model,
      mode: this.settings.mode,
    };
  }

  public async listOllamaModels(): Promise<{
    reachable: boolean;
    models: OllamaModelInfo[];
  }> {
    try {
      const origin = new URL(
        this.isLocalUrl(this.settings.baseUrl)
          ? this.settings.baseUrl
          : DEFAULT_OLLAMA_URL
      ).origin;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(`${origin}/api/tags`, {
          signal: controller.signal,
        });
        if (!res.ok) return { reachable: false, models: [] };
        const data = (await res.json()) as {
          models?: Array<{
            name: string;
            size?: number;
            details?: {
              quantization_level?: string;
              parameter_size?: string;
            };
          }>;
        };
        const models = (data.models ?? []).map((m) => ({
          name: m.name,
          sizeBytes: m.size ?? 0,
          quantization: m.details?.quantization_level ?? 'Q4',
          parameterSize: m.details?.parameter_size ?? '',
        }));
        return { reachable: true, models };
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return { reachable: false, models: [] };
    }
  }

  private async callAnthropicMessages(
    systemPrompt: string,
    userPrompt: string,
    maxTokens: number,
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number } | null> {
    if (!this.settings.apiKey) return null;

    const cleanBase = this.settings.baseUrl.replace(/\/+$/, '');
    const endpoint = cleanBase.endsWith('/messages')
      ? cleanBase
      : cleanBase.endsWith('/v1')
        ? `${cleanBase}/messages`
        : `${cleanBase}/v1/messages`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.settings.apiKey,
      'anthropic-version': '2023-06-01',
    };
    let parsedHost = '';
    try {
      parsedHost = new URL(cleanBase).hostname;
    } catch {
      parsedHost = '';
    }
    if (parsedHost !== 'api.anthropic.com') {
      headers.Authorization = `Bearer ${this.settings.apiKey}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.settings.model || DEFAULT_CLAUDE_MODEL,
        max_tokens: maxTokens,
        temperature: 0.45,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn(
        `[llm] ${this.settings.mode} HTTP ${response.status}: ${detail.slice(0, 240)}`
      );
      return null;
    }
    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = data.content
      ?.filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (!text) return null;

    const tokens =
      (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0) ||
      Math.ceil(text.length / 3.5);
    return { text, tokens };
  }

  private async readStreamedCompletion(
    response: Response,
    onChunkActivity: () => void
  ): Promise<{ text: string; tokens: number } | null> {
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const isStream =
      contentType.includes('text/event-stream') ||
      contentType.includes('application/x-ndjson') ||
      contentType.includes('application/ndjson');

    if (!isStream || !response.body) {
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        message?: { content?: string };
        usage?: { total_tokens?: number };
        eval_count?: number;
        prompt_eval_count?: number;
      };
      const text = (
        data.choices?.[0]?.message?.content ??
        data.message?.content ??
        ''
      ).trim();
      if (!text) {
        console.warn(`[llm] ${this.settings.mode} returned an empty completion`);
        return null;
      }
      const tokens =
        data.usage?.total_tokens ??
        ((data.prompt_eval_count ?? 0) + (data.eval_count ?? 0) ||
          Math.ceil(text.length / 3.5));
      return { text, tokens };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let reportedTokens = 0;

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      const jsonStr = line.startsWith('data:') ? line.slice(5).trim() : line;
      if (!jsonStr || jsonStr === '[DONE]') return;
      try {
        const chunk = JSON.parse(jsonStr) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
          message?: { content?: string };
          usage?: { total_tokens?: number };
          eval_count?: number;
          prompt_eval_count?: number;
        };
        const piece =
          chunk.choices?.[0]?.delta?.content ??
          chunk.choices?.[0]?.message?.content ??
          chunk.message?.content ??
          '';
        if (piece) {
          accumulated += piece;
          onChunkActivity();
        }
        if (chunk.usage?.total_tokens) {
          reportedTokens = chunk.usage.total_tokens;
        } else if (chunk.eval_count || chunk.prompt_eval_count) {
          reportedTokens = (chunk.prompt_eval_count ?? 0) + (chunk.eval_count ?? 0);
        }
      } catch {
        // Ignore partial or non-JSON keepalive lines
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          onChunkActivity();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
          }
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    const text = accumulated.trim();
    if (!text) {
      console.warn(`[llm] ${this.settings.mode} streamed an empty completion`);
      return null;
    }
    return {
      text,
      tokens: reportedTokens || Math.ceil(text.length / 3.5),
    };
  }

  private async callOllamaNativeChat(
    systemPrompt: string,
    userPrompt: string,
    maxTokens: number,
    signal: AbortSignal,
    onChunkActivity: () => void
  ): Promise<{ text: string; tokens: number } | null> {
    const origin = new URL(this.settings.baseUrl).origin;
    const response = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.settings.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        stream: true,
        keep_alive: '15m',
        options: {
          num_ctx: 16384,
          num_predict: maxTokens,
          temperature: 0.45,
        },
      }),
      signal,
    });

    if (response.status === 404) {
      return this.callOpenAiCompatible(
        systemPrompt,
        userPrompt,
        maxTokens,
        true,
        signal,
        onChunkActivity
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn(
        `[llm] ${this.settings.mode} HTTP ${response.status}: ${detail.slice(0, 240)}`
      );
      return null;
    }

    return this.readStreamedCompletion(response, onChunkActivity);
  }

  private async callOpenAiCompatible(
    systemPrompt: string,
    userPrompt: string,
    maxTokens: number,
    isLocal: boolean,
    signal: AbortSignal,
    onChunkActivity: () => void
  ): Promise<{ text: string; tokens: number } | null> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.settings.apiKey || isLocal) {
      headers.Authorization = `Bearer ${this.settings.apiKey || 'ollama'}`;
    }

    const response = await fetch(`${this.settings.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.settings.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: maxTokens,
        temperature: 0.45,
        stream: isLocal,
      }),
      signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn(
        `[llm] ${this.settings.mode} HTTP ${response.status}: ${detail.slice(0, 240)}`
      );
      return null;
    }

    return this.readStreamedCompletion(response, onChunkActivity);
  }

  private async runWithLocalQueue<T>(fn: () => Promise<T>): Promise<T> {
    this.localQueueDepth += 1;
    const prev = this.localQueue;
    let release!: () => void;
    this.localQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await prev;
      return await fn();
    } finally {
      this.localQueueDepth = Math.max(0, this.localQueueDepth - 1);
      release();
    }
  }

  private async callChatCompletion(
    systemPrompt: string,
    userPrompt: string,
    maxTokens = 320,
    isInteractive = false
  ): Promise<{ text: string; tokens: number } | null> {
    if (this.settings.mode === 'offline_autopilot') return null;

    const isLocal = this.isLocalUrl(this.settings.baseUrl);
    if (this.settings.mode === 'claude_api' && !this.settings.apiKey) return null;
    if (this.settings.mode === 'opencode_ai' && !this.settings.apiKey) return null;
    if (this.settings.mode === 'live_llm' && !this.settings.apiKey && !isLocal) {
      return null;
    }

    if (!isInteractive) {
      if (this.codegenActive) {
        return null;
      }
      if (isLocal && (this.activeCalls >= 1 || this.localQueueDepth >= 1)) {
        return null;
      }
      if (this.activeCalls >= this.maxConcurrentCalls) {
        return null;
      }
    }

    const executeRequest = async (): Promise<{ text: string; tokens: number } | null> => {
      const controller = new AbortController();
      const idleTimeoutMs = isLocal
        ? maxTokens > 1000
          ? 180_000
          : 90_000
        : Math.max(18_000, maxTokens > 1000 ? 75_000 : 18_000);
      const maxTotalTimeoutMs = isLocal
        ? maxTokens > 1000
          ? 900_000
          : 240_000
        : Math.max(24_000, maxTokens > 1000 ? 120_000 : 24_000);

      let idleTimer: NodeJS.Timeout | null = null;
      const resetIdleTimer = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(
          () =>
            controller.abort(
              new Error(`idle timeout after ${Math.round(idleTimeoutMs / 1000)}s`)
            ),
          idleTimeoutMs
        );
      };
      resetIdleTimer();

      const totalTimer = setTimeout(
        () =>
          controller.abort(
            new Error(`max duration exceeded (${Math.round(maxTotalTimeoutMs / 1000)}s)`)
          ),
        maxTotalTimeoutMs
      );
      this.activeCalls += 1;

      try {
        if (this.settings.mode === 'claude_api') {
          return await this.callAnthropicMessages(
            systemPrompt,
            userPrompt,
            maxTokens,
            controller.signal
          );
        }
        if (this.settings.mode === 'ollama_q4' && isLocal) {
          return await this.callOllamaNativeChat(
            systemPrompt,
            userPrompt,
            maxTokens,
            controller.signal,
            resetIdleTimer
          );
        }
        return await this.callOpenAiCompatible(
          systemPrompt,
          userPrompt,
          maxTokens,
          isLocal,
          controller.signal,
          resetIdleTimer
        );
      } catch (error) {
        const abortReason = controller.signal.aborted ? controller.signal.reason : null;
        const message =
          abortReason instanceof Error
            ? abortReason.message
            : error instanceof Error
              ? error.message
              : String(error);
        console.warn(`[llm] ${this.settings.mode} request failed: ${message}`);
        return null;
      } finally {
        if (idleTimer) clearTimeout(idleTimer);
        clearTimeout(totalTimer);
        this.activeCalls = Math.max(0, this.activeCalls - 1);
      }
    };

    if (isLocal) {
      return this.runWithLocalQueue(executeRequest);
    }
    return executeRequest();
  }

  public async generateDeliverable(
    agent: AgentRuntimeState,
    task: WorkTask,
    kind: DeliverableArtifact['kind'],
    language: LanguageCode = 'en',
    currency: CurrencyCode = 'IDR'
  ): Promise<{ title: string; content: string; tokens: number }> {
    const langHint =
      language === 'id'
        ? 'Write prose explanations in natural Bahasa Indonesia (keep code identifiers in English/TypeScript).'
        : 'Write in concise professional English.';
    const currHint =
      currency === 'IDR'
        ? 'Express any monetary/financial values in Indonesian Rupiah (Rp, 1 USD = Rp 16.000).'
        : 'Express any monetary/financial values in US Dollars (USD / $).';

    const live = await this.callChatCompletion(
      `You are ${agent.name}, ${agent.title} in an autonomous AI Virtual Company. ${langHint} ${currHint} Responsibilities: ${agent.responsibilities.join('; ')}. Produce a concise, concrete production-grade ${kind} artifact.`,
      `Task: ${task.title}\nDomain: ${task.domain}\nDetails: ${task.description}`,
      280,
      false
    );

    if (live) {
      return {
        title: `${agent.title} ${kind.replace('_', ' ').toUpperCase()}: ${task.title}`,
        content: live.text,
        tokens: live.tokens,
      };
    }

    return this.buildOfflineDeliverable(agent, task, kind, language, currency);
  }

  public async generateAgentReply(
    agent: AgentRuntimeState,
    userMessage: string,
    companyContext: string,
    language: LanguageCode = 'en',
    currency: CurrencyCode = 'IDR'
  ): Promise<{ reply: string; tokens: number; source: 'llm' | 'fallback' }> {
    const langInstruction =
      language === 'id'
        ? 'Reply in natural, professional Bahasa Indonesia.'
        : 'Reply in concise, professional English.';
    const currencyInstruction =
      currency === 'IDR'
        ? 'CRITICAL: Use Indonesian Rupiah (Rp / IDR, rate 1 USD = Rp 16.000) for all monetary amounts in your reply. Match the Cash/Rev/Burn figures in Company snapshot verbatim in Rp (do NOT use USD/$).'
        : 'CRITICAL: Use US Dollars ($ / USD) for all monetary amounts in your reply. Match the Cash/Rev/Burn figures in Company snapshot verbatim in USD/$ (do NOT use Rp/IDR).';

    const live = await this.callChatCompletion(
      `You are ${agent.name}, the ${agent.title} (${agent.department} department) inside an AI Virtual Company monitored via office CCTV. ${langInstruction} ${currencyInstruction} Stay in character, be practical and concise (2-4 sentences). Responsibilities: ${agent.responsibilities.join('; ')}. Company snapshot: ${companyContext}`,
      userMessage,
      220,
      true
    );

    if (live) {
      return { reply: live.text, tokens: live.tokens, source: 'llm' };
    }

    return {
      reply: this.buildOfflineReply(agent, userMessage, companyContext, language),
      tokens: 95,
      source: 'fallback',
    };
  }

  public async generatePeerDialogueTurn(
    speaker: AgentRuntimeState,
    listener: AgentRuntimeState,
    topic: string,
    previousUtterance: string | null,
    companyContext: string,
    language: LanguageCode = 'en',
    currency: CurrencyCode = 'IDR'
  ): Promise<{ reply: string; tokens: number; source: 'llm' | 'fallback' }> {
    const langInstruction =
      language === 'id'
        ? 'Speak naturally in Bahasa Indonesia as a colleague talking inside the office.'
        : 'Speak concisely in natural English as a colleague collaborating inside the office.';
    const currencyInstruction =
      currency === 'IDR'
        ? 'Express any financial/budget figures in Indonesian Rupiah (Rp).'
        : 'Express any financial/budget figures in USD ($).';

    const prompt = previousUtterance
      ? `Colleague ${listener.name} (${listener.title}) just said to you: "${previousUtterance}"\nTopic context: ${topic}\nReply directly to ${listener.name}'s point in 1-2 concrete sentences (reference PR/code/test/Docker/metrics if relevant).`
      : `You are initiating a quick, concrete 1-2 sentence work conversation with ${listener.name} (${listener.title}) about: ${topic}.\nSpeak directly to ${listener.name} with specific technical/business context.`;

    const live = await this.callChatCompletion(
      `You are ${speaker.name}, ${speaker.title} (${speaker.department}) inside an autonomous AI Virtual Company. ${langInstruction} ${currencyInstruction} Keep it concise (1-2 sentences, natural teammate dialogue, no markdown bullet lists). Responsibilities: ${speaker.responsibilities.join('; ')}. Company snapshot: ${companyContext}`,
      prompt,
      140,
      false
    );

    if (live) {
      return { reply: live.text, tokens: live.tokens, source: 'llm' };
    }

    return {
      reply: this.buildOfflinePeerTurn(
        speaker,
        listener,
        topic,
        previousUtterance,
        companyContext,
        language
      ),
      tokens: 72,
      source: 'fallback',
    };
  }

  public async generateProjectCopy(
    title: string,
    description: string,
    language: LanguageCode = 'en'
  ): Promise<{
    headline: string;
    subheadline: string;
    cta: string;
    features: Array<{ title: string; detail: string }>;
  }> {
    const langHint =
      language === 'id'
        ? 'Write all JSON string values in natural Bahasa Indonesia.'
        : 'Write all JSON string values in crisp English.';

    const live = await this.callChatCompletion(
      `You are AI CMO & UI/UX Copywriter. ${langHint} Return ONLY valid JSON with keys: headline (string), subheadline (string), cta (string), features (array of 3 objects with title and detail).`,
      `Project Title: ${title}\nObjectives: ${description}`,
      360,
      true
    );

    if (live) {
      try {
        const jsonMatch = live.text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as {
            headline?: string;
            subheadline?: string;
            cta?: string;
            features?: Array<{ title?: string; detail?: string }>;
          };
          if (
            parsed.headline &&
            parsed.subheadline &&
            Array.isArray(parsed.features) &&
            parsed.features.length >= 3
          ) {
            return {
              headline: parsed.headline,
              subheadline: parsed.subheadline,
              cta: parsed.cta || (language === 'id' ? 'Mulai Sekarang' : 'Get Started'),
              features: parsed.features.slice(0, 3).map((f, idx) => ({
                title: f.title || `Module ${idx + 1}`,
                detail: f.detail || description.slice(0, 90),
              })),
            };
          }
        }
      } catch {
        // Fall through to deterministic structured copy below
      }
    }

    if (language === 'id') {
      return {
        headline: `${title} — Solusi Digital Terintegrasi`,
        subheadline: description,
        cta: 'Daftar Akses Awal',
        features: [
          {
            title: 'Arsitektur Siap Produksi',
            detail: `Dirancang oleh AI Software Architect & Backend Developer khusus untuk "${title}".`,
          },
          {
            title: 'Terverifikasi QA & Keamanan',
            detail: 'Lolos code review otomatis, regression test, dan audit keamanan siber.',
          },
          {
            title: 'Analitik & Prospek Real-Time',
            detail: 'Terhubung langsung ke dashboard CFO, CMO, dan KPI perusahaan secara live.',
          },
        ],
      };
    }

    return {
      headline: `${title} — Built Autonomously`,
      subheadline: description,
      cta: 'Get Early Access',
      features: [
        {
          title: 'Production Architecture',
          detail: `Engineered by AI Software Architect & Fullstack specialists for "${title}".`,
        },
        {
          title: 'QA & Security Cleared',
          detail: 'Automated code review, DOM verification, and static security scanning on every build.',
        },
        {
          title: 'Real-Time Lead & KPI Telemetry',
          detail: 'Connected directly to the company backend CRM, CFO revenue tracker, and BI pulse.',
        },
      ],
    };
  }

  public async generateFullProjectBundle(
    slug: string,
    title: string,
    description: string,
    language: LanguageCode = 'en'
  ): Promise<{
    source: 'claude_api' | 'ollama_q4' | 'opencode_ai' | 'live_llm';
    techStack: 'nodejs' | 'python';
    files: Record<string, string>;
  } | null> {
    if (this.settings.mode === 'offline_autopilot') return null;

    const isLocal = this.isLocalUrl(this.settings.baseUrl);
    const uiLang = language === 'id' ? 'Bahasa Indonesia' : 'English';
    const isLocalOllama = this.settings.mode === 'ollama_q4';
    const preferPython = /\b(python|fastapi|flask|chatbot|llm|ml|ai|nlp|bot|data)\b/i.test(
      `${title} ${description}`
    );
    const stackGuidance = preferPython
      ? `Use Python 3.12 stdlib (http.server, json, sqlite3, urllib) so it runs in python:3.12-alpine container with ZERO pip install needed. Emit the UI files FIRST, then backend. Required files:
- index.html, styles.css, app.js (complete interactive UI; never omit these)
- Dockerfile (FROM python:3.12-alpine, WORKDIR /app, COPY . ., EXPOSE 3000, CMD ["python", "src/server.py"])
- src/server.py (HTTP server on PORT env default 3000, serving GET / -> index.html, /styles.css, /app.js, GET /api/health, plus domain APIs)
- tests/test_app.py (unittest.TestCase testing domain logic & health)`
      : isLocal
        ? `The verified Node.js 22 backend API, tests, and Docker Compose stack are attached automatically by the platform.
Focus 100% on crafting a unique, rich, responsive frontend UI in EXACTLY these 3 files (emit them in order):
- index.html (complete semantic HTML5 document with <meta name="viewport" ...> and unique brand <title>)
- styles.css (polished domain-tailored visual palette, typography, cards, and responsive layout)
- app.js (interactive vanilla JS behavior; never omit index.html, styles.css, or app.js)
Do NOT output backend, test, or Docker files.`
        : `Use Node.js 22 ESM stdlib (node:http, node:fs, node:path) or Python 3.12 stdlib. Emit the UI files FIRST, then backend. Required files:
- index.html, styles.css, app.js (complete interactive UI; never omit these)
- Dockerfile
- src/server.mjs (exporting createProductServer() serving GET /api/health + domain APIs + static files)
- tests/app.test.mjs (node:test + node:assert/strict)`;

    const systemPrompt = `You are an autonomous Senior Fullstack Engineering team building a REAL, bespoke, containerized application for the Directive.
Build 100% around the requested business topic and domain (e.g. if a Landing Page for an Herbal Store is requested, design an authentic botanical/herbal showcase with unique products, benefits, interactive consultation/order UI, and domain copy — NEVER emit generic SaaS/AI boilerplate).
${stackGuidance}
Safety rules: in app.js use textContent/createElement (NEVER innerHTML =, NEVER eval()).
Write UI text in ${uiLang}.
Output every file completely using this delimiter format (no extra commentary outside file blocks). Always finish each block with ===END_FILE===:
===FILE: index.html===
...content...
===END_FILE===`;

    const userPrompt = `Directive Title: ${title}
Directive Details: ${description}
Project Slug: ${slug}
Generate all required project files using ===FILE: <path>=== ... ===END_FILE=== blocks.`;

    this.codegenActive = true;
    let live: { text: string; tokens: number } | null = null;
    try {
      live = await this.callChatCompletion(
        systemPrompt,
        userPrompt,
        isLocal && !preferPython ? 3600 : 7000,
        true
      );
    } finally {
      this.codegenActive = false;
    }
    if (!live) return null;

    const files = this.parseDelimitedFiles(live.text);
    const htmlContent = files['index.html'] ?? '';
    const hasHtml =
      htmlContent.length > 120 && /(<html|<!doctype)/i.test(htmlContent);

    if (!hasHtml) {
      const summary = Object.entries(files)
        .map(([name, body]) => `${name}:${body.length}`)
        .join(', ');
      console.warn(
        `[codegen] LLM bundle failed validation (html=${hasHtml}); files=[${summary || 'none'}]; rawChars=${live.text.length}`
      );
      return null;
    }

    const techStack: 'nodejs' | 'python' =
      files['src/server.py'] || files['Dockerfile']?.includes('python:')
        ? 'python'
        : preferPython && !isLocalOllama
          ? 'python'
          : 'nodejs';

    return {
      source: this.settings.mode,
      techStack,
      files,
    };
  }

  private buildProjectContextBundle(
    currentFiles: Record<string, string>,
    targetFilename?: string,
    maxFiles = 16,
    maxTotalChars = 36000,
    maxPerFileChars = 8000
  ): { fileTree: string; fileBundleText: string } {
    const allNames = Object.keys(currentFiles);
    const fileTree = allNames
      .map((name) => `- ${name} (${currentFiles[name].length} chars)`)
      .join('\n');

    const priorityRank = (name: string): number => {
      if (targetFilename && name === targetFilename) return 0;
      if (name === 'index.html' || name === 'app.js' || name === 'styles.css') return 1;
      if (name.startsWith('src/')) return 2;
      if (name.startsWith('tests/') || name === 'schema.sql' || name === 'db/init.sql') return 3;
      if (name === 'package.json' || name === '01-product-spec.md' || name === '02-marketing-copy.json') return 4;
      return 5;
    };

    const orderedNames = [...allNames]
      .sort((a, b) => priorityRank(a) - priorityRank(b))
      .slice(0, maxFiles);

    const blocks: string[] = [];
    let usedChars = 0;
    for (const name of orderedNames) {
      const remaining = maxTotalChars - usedChars;
      if (remaining < 400) break;
      const body = currentFiles[name];
      const cap = Math.min(maxPerFileChars, remaining);
      const snippet =
        body.length > cap
          ? `${body.slice(0, cap)}\n/* ...[truncated ${body.length - cap} chars]... */`
          : body;
      blocks.push(`===FILE: ${name}===\n${snippet}\n===END_FILE===`);
      usedChars += snippet.length;
    }

    return {
      fileTree: fileTree || '(none)',
      fileBundleText: blocks.join('\n\n'),
    };
  }

  public async repairFailedProjectFiles(
    slug: string,
    title: string,
    techStack: 'nodejs' | 'python',
    currentFiles: Record<string, string>,
    diagnostics: string
  ): Promise<Record<string, string> | null> {
    if (this.settings.mode === 'offline_autopilot') return null;

    const { fileTree, fileBundleText } = this.buildProjectContextBundle(
      currentFiles,
      undefined,
      12,
      28000,
      6000
    );

    const systemPrompt = `You are a Principal Debugging Engineer fixing a broken ${techStack} project so ALL syntax checks, automated tests, and static security rules pass.
Return ONLY fixed files using strict delimiters:
===FILE: <path>===
<complete file content>
===END_FILE===
Rules: in app.js NEVER use innerHTML = or eval(); use textContent/createElement cleanly. Serve GET /api/health with HTTP 200 JSON.`;

    const userPrompt = `Project: ${title} (${slug})
Stack: ${techStack}
Verification Diagnostics That Failed:
${diagnostics.slice(0, 2200)}

Project File Tree:
${fileTree}

Current Project Files:
${fileBundleText}

Return corrected complete files using ===FILE: <path>=== ... ===END_FILE=== blocks.`;

    const live = await this.callChatCompletion(systemPrompt, userPrompt, 6000, true);
    if (!live) return null;

    const repaired = this.parseDelimitedFiles(live.text);
    return Object.keys(repaired).length > 0 ? repaired : null;
  }

  public async reviseProjectFiles(
    slug: string,
    title: string,
    techStack: 'nodejs' | 'python',
    currentFiles: Record<string, string>,
    instructions: string,
    targetFilename?: string,
    language: LanguageCode = 'en'
  ): Promise<{
    source: 'claude_api' | 'ollama_q4' | 'opencode_ai' | 'live_llm';
    files: Record<string, string>;
  } | null> {
    if (this.settings.mode === 'offline_autopilot') return null;

    const uiLang = language === 'id' ? 'Bahasa Indonesia' : 'English';
    const { fileTree, fileBundleText } = this.buildProjectContextBundle(
      currentFiles,
      targetFilename,
      16,
      36000,
      8000
    );

    const systemPrompt = `You are an autonomous Senior Fullstack Engineering team continuing development (revision) on an existing ${techStack} project.
Apply the Board's revision request cleanly while keeping ALL syntax checks, automated tests, and security rules passing.
Important: output ONLY the modified or added file(s)${targetFilename ? ` (focus on ${targetFilename})` : ''} — NEVER repeat unchanged files.
Safety rules: in app.js NEVER use innerHTML =, eval(), or new Function; use textContent/createElement.
Write UI copy in ${uiLang}.
Return ONLY the modified/added complete files using strict delimiters:
===FILE: <path>===
<complete file content>
===END_FILE===`;

    const userPrompt = `Project: ${title} (${slug})
Stack: ${techStack}
${targetFilename ? `Primary Focus File: ${targetFilename}\n` : ''}Revision Instructions:
${instructions}

Project File Tree:
${fileTree}

Current Project Files:
${fileBundleText}

Return updated complete files using ===FILE: <path>=== ... ===END_FILE=== blocks.`;

    const live = await this.callChatCompletion(systemPrompt, userPrompt, 7000, true);
    if (!live) return null;

    const revised = this.parseDelimitedFiles(live.text);
    return Object.keys(revised).length > 0
      ? { source: this.settings.mode, files: revised }
      : null;
  }

  private parseDelimitedFiles(rawText: string): Record<string, string> {
    const out: Record<string, string> = {};
    const regex = /===FILE:\s*([^\n=]+?)===\s*\r?\n([\s\S]*?)===END_FILE===/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(rawText)) !== null) {
      const relPath = match[1]
        .trim()
        .replace(/\\/g, '/')
        .split('/')
        .filter((s) => s && s !== '.' && s !== '..')
        .join('/');
      if (!relPath) continue;
      let content = match[2].trim();
      // Strip accidental markdown code fences inside file block
      content = content
        .replace(/^```[a-zA-Z0-9_-]*\r?\n/, '')
        .replace(/\r?\n```$/, '');
      out[relPath] = content;
    }
    return out;
  }

  private buildOfflineDeliverable(
    agent: AgentRuntimeState,
    task: WorkTask,
    kind: DeliverableArtifact['kind'],
    language: LanguageCode = 'en',
    currency: CurrencyCode = 'IDR'
  ): { title: string; content: string; tokens: number } {
    const slug = task.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28);
    const formattedCost = formatMoneyValue(task.estimatedCostUsd, currency);

    const templates: Record<DeliverableArtifact['kind'], string> =
      language === 'id'
        ? {
            plan: `## Blueprint Arsitektur & Eksekusi\n- **Penanggung Jawab**: ${agent.name} (${agent.title})\n- **Cakupan**: ${task.title}\n- **Antarmuka**: Kontrak REST + WebSocket bertipe ketat dengan idempotency key\n- **Target SLO**: p95 < 120ms, nol mutasi state tanpa validasi`,
            code: `// Dibuat oleh ${agent.name} (${agent.title})\nexport async function execute_${slug}(payload: Record<string, unknown>) {\n  const startedAt = Date.now();\n  if (!payload || typeof payload !== 'object') throw new Error('Payload tidak valid');\n  return { ok: true, module: '${task.domain}', elapsedMs: Date.now() - startedAt };\n}`,
            review: `## Persetujuan Review Kode (${agent.name})\n- Memeriksa kompleksitas kode, error boundary, dan tipe TypeScript strict.\n- Tidak ada duplikasi logika.\n- **Keputusan**: DISETUJUI untuk tahap QA & Keamanan.`,
            qa_report: `## Verifikasi QA Otomatis (${agent.name})\n- Asersi unit & integrasi: **18/18 LULUS**\n- Suite regresi (${task.domain}): **0 gagal**\n- Skenario diuji: payload kosong, pembaruan konkuren, pemulihan timeout.`,
            security_audit: `## Audit Keamanan & Kepatuhan (${agent.name})\n- Validasi input & kontrol akses RBAC terverifikasi.\n- Pemindaian kebocoran rahasia: **BERSIH** | Kerentanan kritis: **0**\n- **Izin**: Layak masuk gate deployment produksi.`,
            compliance_audit: `## Laporan Audit Kepatuhan & Privasi (${agent.name})\n- **Regulasi**: UU PDP / GDPR & kontrol akses ISO 27001.\n- **Kebijakan & Lisensi**: Privasi data, retensi log audit, dan lisensi dependensi terverifikasi.\n- **Status Kepatuhan**: PATUH & disetujui untuk rilis produksi.`,
            campaign: `## Ringkasan Kampanye & Pertumbuhan (${agent.name})\n- **Kanal**: SEO Teknis + Konten LinkedIn + Funnel Demo Produk\n- **Target KPI**: +24% prospek berkualitas, payback CAC < 3,2 bulan.`,
            financial_report: `## Catatan Keuangan & Unit Ekonomi (${agent.name})\n- **Estimasi Biaya Compute**: ${formattedCost}\n- **Proyeksi ROI**: 3,8x dalam 2 kuartal\n- **Kepatuhan Anggaran**: Sesuai alokasi kuartalan departemen.`,
            hr_eval: `## Evaluasi Kinerja Tim (${agent.name})\n- Meninjau kecepatan penyelesaian tugas, rasio lolos QA, dan keseimbangan energi tim.\n- Efisiensi kerja terjaga dengan penjadwalan istirahat otomatis.`,
          }
        : {
            plan: `## Architecture & Execution Blueprint\n- **Owner**: ${agent.name} (${agent.title})\n- **Scope**: ${task.title}\n- **Interfaces**: Typed REST + WebSocket event contract with idempotency keys\n- **SLO Target**: p95 < 120ms, zero unguarded state mutations`,
            code: `// Generated by ${agent.name} (${agent.title})\nexport async function execute_${slug}(payload: Record<string, unknown>) {\n  const startedAt = Date.now();\n  if (!payload || typeof payload !== 'object') throw new Error('Invalid payload');\n  return { ok: true, module: '${task.domain}', elapsedMs: Date.now() - startedAt };\n}`,
            review: `## Code Review Sign-off (${agent.name})\n- Checked cyclomatic complexity, error boundaries, and strict TypeScript types.\n- Verified zero duplicated helper paths and clean early returns.\n- **Verdict**: APPROVED for QA & Security gate.`,
            qa_report: `## Automated QA Verification (${agent.name})\n- Unit & integration assertions: **18/18 PASSED**\n- Regression suite (${task.domain}): **0 failures**\n- Edge cases tested: empty payload, concurrent updates, timeout recovery.`,
            security_audit: `## Security & Compliance Audit (${agent.name})\n- Input validation & RBAC scope verified.\n- Secret leakage scan: **CLEAN** | Dependency advisory check: **0 critical**.\n- **Clearance**: Cleared for production deployment gate.`,
            compliance_audit: `## Regulatory & Privacy Compliance Audit (${agent.name})\n- **Frameworks**: GDPR / PDP Law & ISO 27001 access controls.\n- **Policy & Licensing**: Privacy notices, audit trail retention, and OSS licenses verified.\n- **Compliance Verdict**: COMPLIANT & cleared for production release.`,
            campaign: `## Growth & Campaign Brief (${agent.name})\n- **Channel Mix**: Technical SEO + LinkedIn Thought Leadership + Product Demo Funnel\n- **Target KPI**: +24% qualified pipeline leads, CAC payback < 3.2 months.`,
            financial_report: `## Financial & Unit Economics Note (${agent.name})\n- **Task Compute Cost**: ${formattedCost}\n- **Projected ROI**: 3.8x over 2 quarters\n- **Budget Compliance**: Within quarterly department allocation.`,
            hr_eval: `## Workforce Performance Snapshot (${agent.name})\n- Evaluated delivery velocity, quality gate pass rate, and energy balance.\n- Team efficiency remains healthy with automated break scheduling active.`,
          };

    return {
      title: `${agent.title} · ${kind.replace('_', ' ').toUpperCase()}`,
      content: templates[kind],
      tokens: 140 + Math.floor(Math.random() * 80),
    };
  }

  private buildOfflineReply(
    agent: AgentRuntimeState,
    userMessage: string,
    companyContext: string,
    language: LanguageCode = 'en'
  ): string {
    const q = userMessage.toLowerCase();
    const statusDesc = agent.currentTaskId
      ? `currently focused on ${agent.statusNote}`
      : `currently ${agent.activity} (${agent.statusNote})`;

    if (language === 'id') {
      if (q.includes('status') || q.includes('progres') || q.includes('update') || q.includes('kabar')) {
        return `Laporan langsung dari ${agent.zone.replace('_', ' ')}: saya sedang ${agent.activity} (${agent.statusNote}). Skor performa saya ${agent.performanceScore.toFixed(0)}% dengan ${agent.tasksCompleted} deliverable selesai. ${companyContext}`;
      }
      if (q.includes('budget') || q.includes('biaya') || q.includes('anggaran') || agent.id === 'cfo') {
        return `Dari perspektif ${agent.title} terkait "${userMessage.slice(0, 60)}": kami memantau biaya operasional & compute dengan ketat sambil memprioritaskan milestone berdampak ROI tinggi. ${companyContext}`;
      }
      if (q.includes('deploy') || q.includes('security') || q.includes('keamanan') || q.includes('bug')) {
        return `Siap. Sebagai ${agent.title}, saya memastikan gate code review, verifikasi QA, dan audit keamanan terpenuhi sebelum rilis ke produksi.`;
      }
      return `Siap dimengerti — ${agent.name} (${agent.title}) di sini. Saat ini saya sedang ${agent.activity} (${agent.statusNote}). Catatan Anda ("${userMessage.slice(0, 70)}") langsung saya koordinasikan di alur kerja ${agent.department}.`;
    }

    if (q.includes('status') || q.includes('progress') || q.includes('update')) {
      return `Reporting in from ${agent.zone.replace('_', ' ')}: I'm ${statusDesc}. My performance index is ${agent.performanceScore.toFixed(0)}% with ${agent.tasksCompleted} completed deliverables. ${companyContext}`;
    }
    if (q.includes('budget') || q.includes('cost') || q.includes('money') || agent.id === 'cfo') {
      return `From a ${agent.title} perspective on "${userMessage.slice(0, 60)}": we're tracking compute & operational burn closely while prioritizing high-ROI engineering and growth milestones. ${companyContext}`;
    }
    if (q.includes('deploy') || q.includes('security') || q.includes('bug')) {
      return `Copy that. As ${agent.title}, I enforce code review, QA verification, and security audit gates before any production rollout moves to executive approval.`;
    }
    return `Understood — ${agent.name} (${agent.title}) here. I'm ${statusDesc}. I'll factor your note ("${userMessage.slice(0, 70)}") directly into our ${agent.department} workflow and coordinate with ${agent.reportsTo ? agent.reportsTo.toUpperCase() : 'the C-Suite'}.`;
  }

  private buildOfflinePeerTurn(
    speaker: AgentRuntimeState,
    listener: AgentRuntimeState,
    topic: string,
    previousUtterance: string | null,
    companyContext: string,
    language: LanguageCode = 'en'
  ): string {
    const firstName = listener.name.split(' ')[0];
    if (language === 'id') {
      if (!previousUtterance) {
        return `${firstName}, terkait ${topic} — saya sedang ${speaker.statusNote}. Bagaimana pengecekan dari sisi ${listener.title}? (${companyContext})`;
      }
      return `Siap, poin soal "${previousUtterance.slice(0, 55)}" saya tangkap. Saya langsung sinkronkan branch/tugas saya supaya alur kerja ke ${speaker.department} dan Docker tetap aman.`;
    }
    if (!previousUtterance) {
      return `${firstName}, quick sync on ${topic} — I'm currently handling "${speaker.statusNote}". How does it look from ${listener.title}'s side? (${companyContext})`;
    }
    return `Got it — noted on "${previousUtterance.slice(0, 55)}". I'll align my ${speaker.department} deliverables and local repo/Docker checks right away.`;
  }
}
