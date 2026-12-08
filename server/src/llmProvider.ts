import type {
  AgentRuntimeState,
  DeliverableArtifact,
  LanguageCode,
  LlmBrainMode,
  LlmConfigStatus,
  WorkTask,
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

export class HybridAiBrain {
  private settings: LlmRuntimeSettings;
  private activeCalls = 0;
  private readonly maxConcurrentCalls = 2;

  constructor(initial?: Partial<LlmRuntimeSettings>) {
    const baseUrl = (
      initial?.baseUrl?.trim() || 'http://localhost:11434/v1'
    ).replace(/\/+$/, '');
    const apiKey = initial?.apiKey?.trim() ?? '';
    const model = initial?.model?.trim() || 'qwen2.5-coder:3b';

    let mode: LlmBrainMode = initial?.mode ?? 'ollama_q4';
    if (!initial?.mode) {
      if (apiKey && !this.isLocalUrl(baseUrl)) {
        mode = 'live_llm';
      } else {
        mode = 'ollama_q4';
      }
    }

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
    if (next.apiKey !== undefined) {
      this.settings.apiKey = next.apiKey.trim();
    }
    if (next.baseUrl !== undefined && next.baseUrl.trim()) {
      this.settings.baseUrl = next.baseUrl.trim().replace(/\/+$/, '');
    }
    if (next.model !== undefined && next.model.trim()) {
      this.settings.model = next.model.trim();
    }
    return this.getStatus();
  }

  public getStatus(): LlmConfigStatus {
    const configured =
      this.settings.mode === 'ollama_q4' ||
      (this.settings.mode === 'live_llm' &&
        (Boolean(this.settings.apiKey) || this.isLocalUrl(this.settings.baseUrl)));

    return {
      configured,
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
      const origin = new URL(this.settings.baseUrl).origin;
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

  private async callChatCompletion(
    systemPrompt: string,
    userPrompt: string,
    maxTokens = 320,
    isInteractive = false
  ): Promise<{ text: string; tokens: number } | null> {
    if (this.settings.mode === 'offline_autopilot') return null;

    const isLocal = this.isLocalUrl(this.settings.baseUrl);
    if (!this.settings.apiKey && !isLocal) return null;

    // Prevent background task bursts from saturating local Ollama inference
    if (!isInteractive && this.activeCalls >= this.maxConcurrentCalls) {
      return null;
    }

    const controller = new AbortController();
    const timeoutMs = isLocal ? 45000 : 15000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    this.activeCalls += 1;

    try {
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
          stream: false,
        }),
        signal: controller.signal,
      });

      if (!response.ok) return null;
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { total_tokens?: number };
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) return null;
      return {
        text,
        tokens: data.usage?.total_tokens ?? Math.ceil(text.length / 3.5),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      this.activeCalls = Math.max(0, this.activeCalls - 1);
    }
  }

  public async generateDeliverable(
    agent: AgentRuntimeState,
    task: WorkTask,
    kind: DeliverableArtifact['kind']
  ): Promise<{ title: string; content: string; tokens: number }> {
    const live = await this.callChatCompletion(
      `You are ${agent.name}, ${agent.title} in an autonomous AI Virtual Company. Responsibilities: ${agent.responsibilities.join('; ')}. Produce a concise, concrete production-grade ${kind} artifact.`,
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

    return this.buildOfflineDeliverable(agent, task, kind);
  }

  public async generateAgentReply(
    agent: AgentRuntimeState,
    userMessage: string,
    companyContext: string,
    language: LanguageCode = 'en'
  ): Promise<{ reply: string; tokens: number; source: 'llm' | 'fallback' }> {
    const langInstruction =
      language === 'id'
        ? 'Reply in natural, professional Bahasa Indonesia.'
        : 'Reply in concise, professional English.';

    const live = await this.callChatCompletion(
      `You are ${agent.name}, the ${agent.title} (${agent.department} department) inside an AI Virtual Company monitored via office CCTV. ${langInstruction} Stay in character, be practical and concise (2-4 sentences). Responsibilities: ${agent.responsibilities.join('; ')}. Company snapshot: ${companyContext}`,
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

  private buildOfflineDeliverable(
    agent: AgentRuntimeState,
    task: WorkTask,
    kind: DeliverableArtifact['kind']
  ): { title: string; content: string; tokens: number } {
    const slug = task.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 28);

    const templates: Record<DeliverableArtifact['kind'], string> = {
      plan: `## Architecture & Execution Blueprint\n- **Owner**: ${agent.name} (${agent.title})\n- **Scope**: ${task.title}\n- **Interfaces**: Typed REST + WebSocket event contract with idempotency keys\n- **SLO Target**: p95 < 120ms, zero unguarded state mutations`,
      code: `// Generated by ${agent.name} (${agent.title})\nexport async function execute_${slug}(payload: Record<string, unknown>) {\n  const startedAt = Date.now();\n  if (!payload || typeof payload !== 'object') throw new Error('Invalid payload');\n  return { ok: true, module: '${task.domain}', elapsedMs: Date.now() - startedAt };\n}`,
      review: `## Code Review Sign-off (${agent.name})\n- Checked cyclomatic complexity, error boundaries, and strict TypeScript types.\n- Verified zero duplicated helper paths and clean early returns.\n- **Verdict**: APPROVED for QA & Security gate.`,
      qa_report: `## Automated QA Verification (${agent.name})\n- Unit & integration assertions: **18/18 PASSED**\n- Regression suite (${task.domain}): **0 failures**\n- Edge cases tested: empty payload, concurrent updates, timeout recovery.`,
      security_audit: `## Security & Compliance Audit (${agent.name})\n- Input validation & RBAC scope verified.\n- Secret leakage scan: **CLEAN** | Dependency advisory check: **0 critical**.\n- **Clearance**: Cleared for production deployment gate.`,
      campaign: `## Growth & Campaign Brief (${agent.name})\n- **Channel Mix**: Technical SEO + LinkedIn Thought Leadership + Product Demo Funnel\n- **Target KPI**: +24% qualified pipeline leads, CAC payback < 3.2 months.`,
      financial_report: `## Financial & Unit Economics Note (${agent.name})\n- **Task Compute Cost**: $${task.estimatedCostUsd.toFixed(2)}\n- **Projected ROI**: 3.8x over 2 quarters\n- **Budget Compliance**: Within quarterly department allocation.`,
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
}
