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

  public async generateExecutionPlan(input: {
    title: string;
    description: string;
    language?: LanguageCode;
  }): Promise<{ plan: string; source: 'llm' | 'fallback' }> {
    const language = input.language ?? 'en';
    const system =
      language === 'id'
        ? 'Anda adalah arsitek solusi untuk perusahaan AI virtual. Hasilkan rencana eksekusi yang konkret untuk coding agent: langkah implementasi berurutan (file/modul yang disentuh, logika inti, pengujian), singkat dan dapat langsung dieksekusi. Gunakan Bahasa Indonesia.'
        : 'You are a solutions architect for an AI virtual company. Produce a concrete execution plan for a coding agent: ordered implementation steps (files/modules to touch, core logic, tests), concise and directly executable.';
    const live = await this.callChatCompletion(
      system,
      `Board directive title: ${input.title}\nDirective description: ${input.description}`,
      700,
      true
    );
    if (live?.text?.trim()) {
      return { plan: live.text.trim(), source: 'llm' };
    }
    return {
      plan: this.buildOfflineExecutionPlan(input.title, input.description, language),
      source: 'fallback',
    };
  }

  private buildOfflineExecutionPlan(
    title: string,
    description: string,
    language: LanguageCode
  ): string {
    return language === 'id'
      ? [
          `Rencana eksekusi untuk "${title}":`,
          `1. Pahami kebutuhan: ${description}`,
          '2. Siapkan struktur project di workspace yang ditentukan (entrypoint, modul inti, dependensi minimal).',
          '3. Implementasikan fitur inti sesuai deskripsi, dengan pemisahan modul yang jelas.',
          '4. Tambahkan test yang relevan dan pastikan project ter-build tanpa error.',
          '5. Dokumentasikan cara menjalankan di README singkat bila relevan.',
        ].join('\n')
      : [
          `Execution plan for "${title}":`,
          `1. Clarify the requirement: ${description}`,
          '2. Scaffold the project structure in the designated workspace (entrypoint, core modules, minimal dependencies).',
          '3. Implement the core feature per the description with clear module boundaries.',
          '4. Add relevant tests and ensure the project builds cleanly.',
          '5. Document how to run it in a short README if relevant.',
        ].join('\n');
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

}
