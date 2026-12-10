import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { PersistedAgentTask } from './database.js';
import type { AgentTaskSummary } from '../../shared/types.js';

export type { AgentTaskSummary } from '../../shared/types.js';

// AgentRunner spawns the OpenCode CLI (`opencode run --format json`) as a
// child process per task, inside an isolated workspace directory under a
// configured root. The spawned agent picks up the project's MCP servers
// (opencode.json in parent dirs) exactly like an interactive OpenCode
// session. Output lines are streamed to subscribers (SSE in app.ts).
//
// Safety posture: enabled by default (directives execute directly via the code
// agent executes). Set AGENT_RUNNER_ENABLED=false to disable. Tasks run with
// the server process's environment and user.

export type AgentTaskStatus = 'running' | 'done' | 'error' | 'cancelled';

export interface AgentRunnerOptions {
  enabled?: boolean;
  /** Binary to spawn. Default: process.env.OPENCODE_BIN || 'opencode'. */
  binary?: string;
  /** Directory under which per-task slug directories are created. */
  workspaceRoot: string;
  timeoutMs?: number;
  model?: string;
  agent?: string;
  autoApprove?: boolean;
  standalone?: boolean;
  maxConcurrent?: number;
  /** Called on task created/finished/cancelled (e.g. WS broadcast in app.ts). */
  onTaskUpdate?: (task: AgentTaskSummary) => void;
  /** Called per output line (e.g. live monitor/log forwarding in app.ts). */
  onLine?: (task: AgentTaskSummary, line: AgentLine) => void;
  /** Persist a task snapshot (SQLite) so tasks survive server restarts. */
  persist?: (task: PersistedAgentTask) => void;
  /** Previously persisted tasks to restore on startup. */
  initialTasks?: PersistedAgentTask[];
}

export interface CreateAgentTaskInput {
  prompt?: unknown;
  slug?: unknown;
  model?: unknown;
  agent?: unknown;
  planAnalysis?: unknown;
  /** OpenCode session to resume (--session); created if it does not exist. */
  sessionId?: unknown;
  /** Resume the session of a finished task (same-session rerun). */
  resumeOfTaskId?: unknown;
  /** Branch the resumed session instead of continuing it in place (--fork). */
  fork?: unknown;
}

function summarizeToolPart(partInput: unknown): string {
  const part = (partInput ?? {}) as {
    tool?: unknown;
    toolName?: unknown;
    name?: unknown;
    status?: unknown;
    input?: unknown;
    state?: { status?: unknown; input?: unknown };
  };
  const toolRaw = part.tool ?? part.toolName ?? part.name;
  const tool = typeof toolRaw === 'string' ? toolRaw : 'tool';
  const input = (part.state?.input ?? part.input ?? {}) as Record<string, unknown>;
  const detailRaw =
    input.command ?? input.filePath ?? input.file_path ?? input.pattern ?? input.url ?? input.path;
  const detail =
    typeof detailRaw === 'string' ? (detailRaw.split('\n')[0] ?? '').slice(0, 60) : '';
  const statusRaw = part.state?.status ?? part.status;
  const status = typeof statusRaw === 'string' ? statusRaw : '';
  return [detail ? `${tool}: ${detail}` : tool, status].filter(Boolean).join(' · ');
}

function extractAgentLineText(
  line: AgentLine,
  partTexts: Map<string, string>
): string | null {
  if (line.data && typeof line.data === 'object') {
    const data = line.data as {
      part?: { id?: unknown; type?: unknown; text?: unknown };
      text?: unknown;
    };
    if (
      data.part?.type === 'text' &&
      typeof data.part.text === 'string' &&
      typeof data.part.id === 'string'
    ) {
      partTexts.set(data.part.id, data.part.text);
      return null;
    }
    if (typeof data.text === 'string' && data.text.trim()) return data.text;
    return null;
  }
  return line.text?.trim() ? line.text : null;
}

export interface AgentLine {
  stream: 'stdout' | 'stderr';
  text: string;
  /** Parsed JSON payload when the agent emits JSON lines (--format json). */
  data?: unknown;
  at: number;
}

export type AgentTaskEvent =
  | { type: 'snapshot'; task: AgentTaskSummary; lines: AgentLine[] }
  | { type: 'line'; taskId: string; line: AgentLine }
  | { type: 'status'; task: AgentTaskSummary };

export class AgentTaskError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface TaskRecord {
  id: string;
  prompt: string;
  planAnalysis: string | null;
  agent: string | null;
  sessionId: string | null;
  resumedFromTaskId: string | null;
  slug: string | null;
  cwd: string;
  status: AgentTaskStatus;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  error: string | null;
  lines: AgentLine[];
  child: ChildProcess | null;
  emitter: EventEmitter;
  timeoutTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  endReason: 'exit' | 'cancelled' | 'timeout' | 'spawn-error' | null;
}

const SLUG_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/:#]{0,119}$/;
const AGENT_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_PROMPT_CHARS = 8000;
const MAX_STORED_LINES = 500;
const MAX_LINE_CHARS = 2000;
const KILL_GRACE_MS = 5000;

export class AgentRunner {
  readonly enabled: boolean;
  readonly binary: string;
  readonly model?: string;
  readonly agent?: string;
  readonly autoApprove: boolean;
  readonly standalone: boolean;
  readonly timeoutMs: number;
  readonly maxConcurrent: number;
  private readonly workspaceRoot: string;
  private readonly onTaskUpdate?: (task: AgentTaskSummary) => void;
  private readonly onLine?: (task: AgentTaskSummary, line: AgentLine) => void;
  private readonly persist?: (task: PersistedAgentTask) => void;
  private readonly tasks = new Map<string, TaskRecord>();

  constructor(options: AgentRunnerOptions) {
    this.enabled = options.enabled ?? true;
    this.binary = options.binary?.trim() || process.env.OPENCODE_BIN?.trim() || 'opencode';
    this.workspaceRoot = resolve(options.workspaceRoot);
    this.timeoutMs =
      options.timeoutMs && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? Math.floor(options.timeoutMs)
        : 600_000;
    this.model = options.model?.trim() || undefined;
    this.agent = options.agent?.trim() || undefined;
    this.autoApprove = options.autoApprove === true;
    this.standalone = options.standalone === true;
    this.maxConcurrent =
      options.maxConcurrent && Number.isFinite(options.maxConcurrent) && options.maxConcurrent > 0
        ? Math.floor(options.maxConcurrent)
        : 2;
    this.onTaskUpdate = options.onTaskUpdate;
    this.onLine = options.onLine;
    this.persist = options.persist;
    if (options.initialTasks) this.restore(options.initialTasks);
  }

  private restore(persisted: PersistedAgentTask[]): void {
    for (const saved of persisted) {
      if (!saved?.id || this.tasks.has(saved.id)) continue;
      const wasRunning = saved.status === 'running';
      const record: TaskRecord = {
        id: saved.id,
        prompt: saved.prompt ?? '',
        planAnalysis: saved.planAnalysis ?? null,
        agent: saved.agent ?? null,
        sessionId: saved.sessionId ?? null,
        resumedFromTaskId: saved.resumedFromTaskId ?? null,
        slug: saved.slug ?? null,
        cwd: saved.cwd ?? this.workspaceRoot,
        // A task that was running when the server died did not finish: mark
        // it errored/interrupted so it can be re-run in the same session.
        status: wasRunning ? 'error' : saved.status,
        startedAt: saved.startedAt ?? Date.now(),
        endedAt: saved.endedAt ?? (wasRunning ? Date.now() : null),
        exitCode: saved.exitCode ?? null,
        error: wasRunning
          ? 'Agent task interrupted by server restart.'
          : (saved.error ?? null),
        lines: Array.isArray(saved.lines) ? saved.lines.slice(-MAX_STORED_LINES) : [],
        child: null,
        emitter: new EventEmitter(),
        timeoutTimer: null,
        killTimer: null,
        endReason: wasRunning ? 'spawn-error' : null,
      };
      record.emitter.setMaxListeners(0);
      this.tasks.set(record.id, record);
      if (wasRunning) this.persistRecord(record);
    }
  }

  private persistRecord(record: TaskRecord): void {
    if (!this.persist) return;
    try {
      this.persist({
        ...this.summarize(record),
        cwd: record.cwd,
        lines: record.lines.slice(-200),
        payload: record.prompt,
      });
    } catch { /* persistence must never break execution */ }
  }

  private notify(record: TaskRecord): void {
    if (!this.onTaskUpdate) return;
    try {
      this.onTaskUpdate(this.summarize(record));
    } catch { /* a subscriber must never break the runner */ }
  }

  health() {
    return {
      enabled: this.enabled,
      binary: this.binary,
      workspaceRoot: this.workspaceRoot,
      model: this.model ?? null,
      agent: this.agent ?? null,
      autoApprove: this.autoApprove,
      standalone: this.standalone,
      timeoutMs: this.timeoutMs,
      maxConcurrent: this.maxConcurrent,
      activeTasks: this.activeCount(),
      totalTasks: this.tasks.size,
    };
  }

  list(): AgentTaskSummary[] {
    return [...this.tasks.values()]
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((t) => this.summarize(t));
  }

  get(id: string): AgentTaskSummary | null {
    const task = this.tasks.get(id);
    return task ? this.summarize(task) : null;
  }

  getDetail(id: string): { task: AgentTaskSummary; lines: AgentLine[] } | null {
    const task = this.tasks.get(id);
    return task ? { task: this.summarize(task), lines: [...task.lines] } : null;
  }

  createTask(input: CreateAgentTaskInput): AgentTaskSummary {
    if (!this.enabled) {
      throw new AgentTaskError(
        503,
        'Agent runner is disabled. Set AGENT_RUNNER_ENABLED=true on the server to enable.'
      );
    }
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) throw new AgentTaskError(400, 'prompt is required.');
    if (prompt.length > MAX_PROMPT_CHARS) {
      throw new AgentTaskError(400, `prompt exceeds ${MAX_PROMPT_CHARS} characters.`);
    }

    let slug: string | null = null;
    if (input.slug !== undefined && input.slug !== null && input.slug !== '') {
      slug = String(input.slug);
      if (!SLUG_RE.test(slug)) throw new AgentTaskError(400, 'Invalid slug.');
    }

    const model =
      typeof input.model === 'string' && input.model.trim()
        ? input.model.trim()
        : this.model;
    if (model && !MODEL_RE.test(model)) {
      throw new AgentTaskError(400, 'Invalid model (expected provider/model format).');
    }
    const agent =
      typeof input.agent === 'string' && input.agent.trim()
        ? input.agent.trim()
        : this.agent;
    if (agent && !AGENT_NAME_RE.test(agent)) {
      throw new AgentTaskError(400, 'Invalid agent name.');
    }

    if (this.activeCount() >= this.maxConcurrent) {
      throw new AgentTaskError(429, 'Agent runner is at capacity; try again later.');
    }

    const cwd = slug ? join(this.workspaceRoot, slug) : this.workspaceRoot;
    const resolvedCwd = resolve(cwd);
    if (resolvedCwd !== this.workspaceRoot && !resolvedCwd.startsWith(this.workspaceRoot + sep)) {
      throw new AgentTaskError(400, 'Invalid workspace directory.');
    }
    mkdirSync(resolvedCwd, { recursive: true });

    const id = `agt_${randomUUID().slice(0, 12)}`;
    let sessionId: string | null = null;
    let resumedFromTaskId: string | null = null;
    const fork = input.fork === true;
    if (typeof input.resumeOfTaskId === 'string' && input.resumeOfTaskId.trim()) {
      const source = this.tasks.get(input.resumeOfTaskId.trim());
      if (!source) throw new AgentTaskError(404, `Task not found for resume: ${input.resumeOfTaskId}`);
      if (source.status === 'running') {
        throw new AgentTaskError(409, 'Cannot resume a running task; cancel it first.');
      }
      if (!source.sessionId) {
        throw new AgentTaskError(409, 'Source task has no OpenCode session to resume.');
      }
      sessionId = source.sessionId;
      resumedFromTaskId = source.id;
    } else if (typeof input.sessionId === 'string' && input.sessionId.trim()) {
      sessionId = input.sessionId.trim();
    }

    const record: TaskRecord = {
      id,
      prompt,
      planAnalysis:
        typeof input.planAnalysis === 'string' && input.planAnalysis.trim()
          ? input.planAnalysis.trim().slice(0, 6000)
          : null,
      agent: agent ?? null,
      sessionId,
      resumedFromTaskId,
      slug,
      cwd: resolvedCwd,
      status: 'running',
      startedAt: Date.now(),
      endedAt: null,
      exitCode: null,
      error: null,
      lines: [],
      child: null,
      emitter: new EventEmitter(),
      timeoutTimer: null,
      killTimer: null,
      endReason: null,
    };
    record.emitter.setMaxListeners(0);
    this.tasks.set(id, record);
    this.persistRecord(record);
    this.notify(record);

    const args = ['run', '--format', 'json', '--title', `avc-agent-${id}`];
    if (sessionId) args.push('--session', sessionId);
    if (fork && sessionId) args.push('--fork');
    if (model) args.push('--model', model);
    if (agent) args.push('--agent', agent);
    if (this.autoApprove) args.push('--auto');
    if (this.standalone) args.push('--standalone');
    // OpenCode resolves its project directory to the git/project root rather
    // than the child process cwd, so tell the agent explicitly where this
    // task's files belong when a slug workspace was requested.
    const effectivePrompt = slug
      ? `Work in the directory ${resolvedCwd} for this task. Create and edit all project files under that directory only (do not write to the repository root).\n\nTask: ${prompt}`
      : prompt;
    args.push(effectivePrompt);

    let child: ChildProcess;
    try {
      child = spawn(this.binary, args, {
        cwd: resolvedCwd,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        // Own process group (POSIX) so cancel can kill the whole tree —
        // otherwise grandchildren outlive the agent and hold its pipes open.
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      record.endReason = 'spawn-error';
      record.error = `Failed to start agent binary "${this.binary}": ${err instanceof Error ? err.message : String(err)}`;
      this.finish(record, null);
      return this.summarize(record);
    }
    record.child = child;

    this.pipeLines(record, child, 'stdout');
    this.pipeLines(record, child, 'stderr');

    child.on('error', (err) => {
      if (record.endReason === null) record.endReason = 'spawn-error';
      if (!record.error) {
        record.error = `Failed to start agent binary "${this.binary}": ${err.message}`;
      }
      this.finish(record, null);
    });
    child.on('close', (code) => {
      this.finish(record, code);
    });

    record.timeoutTimer = setTimeout(() => {
      if (record.status !== 'running') return;
      record.endReason = 'timeout';
      record.error = `Agent task timed out after ${this.timeoutMs}ms.`;
      this.pushLine(record, {
        stream: 'stderr',
        text: `[agent-runner] timeout after ${this.timeoutMs}ms, terminating agent`,
        at: Date.now(),
      });
      this.terminate(record);
    }, this.timeoutMs);
    record.timeoutTimer.unref?.();

    return this.summarize(record);
  }

  // Run a task and collect its textual output once it finishes.
  public async runTaskAndCollect(
    input: CreateAgentTaskInput,
    options: { timeoutMs?: number } = {}
  ): Promise<{ task: AgentTaskSummary; output: string }> {
    const task = this.createTask(input);
    const partTexts = new Map<string, string>();
    const plainLines: string[] = [];
    const collectLine = (line: AgentLine) => {
      const text = extractAgentLineText(line, partTexts);
      if (text) plainLines.push(text);
    };
    const buildOutput = () =>
      partTexts.size > 0 ? [...partTexts.values()].join('\n') : plainLines.join('\n');
    return await new Promise((resolve) => {
      let settled = false;
      let unsubscribe: (() => void) | null = null;
      const finish = (finalTask: AgentTaskSummary) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe?.();
        resolve({ task: finalTask, output: buildOutput().trim() });
      };
      const timer = setTimeout(
        () => {
          this.cancel(task.id);
        },
        Math.max(1000, Math.floor(options.timeoutMs ?? Math.min(this.timeoutMs, 180_000)))
      );
      timer.unref?.();
      unsubscribe =
        this.subscribe(task.id, (event) => {
          if (event.type === 'snapshot') {
            for (const line of event.lines) collectLine(line);
            if (event.task.status !== 'running') finish(event.task);
          } else if (event.type === 'line') {
            collectLine(event.line);
          } else if (event.type === 'status') {
            finish(event.task);
          }
        }) ?? (() => {});
      if (settled) unsubscribe();
      const current = this.get(task.id);
      if (current && current.status !== 'running') finish(current);
    });
  }

  // Human-readable final text of a task, extracted from its streamed
  // output lines (text parts and plain lines; tool/other JSON events skipped).
  // JSON events without a part (session idle, errors, …) must not leak their
  // raw envelope into the result — only a top-level `text` field counts there.
  public getTaskFinalText(id: string): string {
    const detail = this.getDetail(id);
    if (!detail) return '';
    const partTexts = new Map<string, string>();
    const plainTexts: string[] = [];
    let anonymousPart = 0;
    for (const line of detail.lines) {
      const data =
        line.data && typeof line.data === 'object'
          ? (line.data as { part?: { id?: unknown; type?: unknown; text?: unknown }; text?: unknown })
          : undefined;
      if (data) {
        const part = data.part;
        if (part?.type === 'text' && typeof part.text === 'string') {
          const key = typeof part.id === 'string' ? part.id : `__anon_${anonymousPart++}`;
          partTexts.set(key, part.text);
        } else if (!part && typeof data.text === 'string' && data.text.trim()) {
          plainTexts.push(data.text);
        }
        continue;
      }
      const text = line.text.trim();
      if (text) plainTexts.push(line.text);
    }
    const texts = partTexts.size > 0 ? [...partTexts.values()] : plainTexts;
    const joined = texts.join('\n').trim();
    return joined.length > 2000 ? joined.slice(-2000) : joined;
  }

  // Re-run a finished (error/cancelled/done) task in its SAME OpenCode
  // session, so the new process continues the conversation and workspace
  // state instead of starting from scratch. Pass fork=true to branch.
  retryTask(id: string, input: { prompt?: unknown; fork?: unknown } = {}): AgentTaskSummary {
    const source = this.tasks.get(id);
    if (!source) throw new AgentTaskError(404, `Task not found: ${id}`);
    if (source.status === 'running') {
      throw new AgentTaskError(409, 'Task is still running; cancel it before retrying.');
    }
    const prompt =
      typeof input.prompt === 'string' && input.prompt.trim()
        ? input.prompt.trim()
        : source.prompt;
    return this.createTask({
      prompt,
      slug: source.slug ?? undefined,
      agent: source.agent ?? undefined,
      planAnalysis: source.planAnalysis ?? undefined,
      resumeOfTaskId: source.id,
      fork: input.fork === true,
    });
  }

  cancel(id: string): AgentTaskSummary | null {
    const record = this.tasks.get(id);
    if (!record) return null;
    if (record.status === 'running') {
      if (record.endReason === null) record.endReason = 'cancelled';
      this.terminate(record);
      this.notify(record);
      // If the process somehow never closes, force-finish shortly after SIGKILL.
      setTimeout(() => {
        if (record.status === 'running') this.finish(record, null);
      }, KILL_GRACE_MS + 2000).unref?.();
    }
    return this.summarize(record);
  }

  subscribe(id: string, listener: (event: AgentTaskEvent) => void): (() => void) | null {
    const record = this.tasks.get(id);
    if (!record) return null;
    listener({ type: 'snapshot', task: this.summarize(record), lines: [...record.lines] });
    record.emitter.on('event', listener);
    return () => {
      record.emitter.off('event', listener);
    };
  }

  shutdown(): void {
    for (const record of this.tasks.values()) {
      if (record.status === 'running') {
        if (record.endReason === null) record.endReason = 'cancelled';
        this.terminate(record);
      }
    }
  }

  private activeCount(): number {
    let n = 0;
    for (const t of this.tasks.values()) if (t.status === 'running') n++;
    return n;
  }

  private summarize(record: TaskRecord): AgentTaskSummary {
    return {
      id: record.id,
      prompt: record.prompt.slice(0, 500),
      slug: record.slug,
      cwd: record.cwd,
      status: record.status,
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      exitCode: record.exitCode,
      error: record.error,
      planAnalysis: record.planAnalysis ?? undefined,
      agent: record.agent ?? undefined,
      sessionId: record.sessionId ?? undefined,
      resumedFromTaskId: record.resumedFromTaskId ?? undefined,
      lineCount: record.lines.length,
    };
  }

  private pipeLines(record: TaskRecord, child: ChildProcess, stream: 'stdout' | 'stderr'): void {
    const source = stream === 'stdout' ? child.stdout : child.stderr;
    if (!source) return;
    let buffer = '';
    source.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf-8');
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const raw = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        if (raw.trim()) this.pushLine(record, this.toLine(stream, raw));
      }
    });
    source.on('end', () => {
      const raw = buffer.replace(/\r$/, '');
      buffer = '';
      if (raw.trim()) this.pushLine(record, this.toLine(stream, raw));
    });
  }

  private toLine(stream: 'stdout' | 'stderr', raw: string): AgentLine {
    let text = raw.length > MAX_LINE_CHARS ? `${raw.slice(0, MAX_LINE_CHARS)}…` : raw;
    let data: unknown;
    if (stream === 'stdout') {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    // OpenCode --format json streams cumulative text-part snapshots; surface
    // the readable text instead of the raw JSON envelope.
    if (data && typeof data === 'object') {
      const part = (data as { part?: { type?: unknown; text?: unknown } }).part;
      if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        text =
          part.text.length > MAX_LINE_CHARS
            ? `${part.text.slice(0, MAX_LINE_CHARS)}…`
            : part.text;
      } else if (
        part &&
        (typeof (part as { tool?: unknown }).tool === 'string' ||
          typeof (part as { toolName?: unknown }).toolName === 'string' ||
          (data as { type?: unknown }).type === 'tool_use')
      ) {
        text = summarizeToolPart(part);
      }
    }
    return data === undefined
      ? { stream, text, at: Date.now() }
      : { stream, text, data, at: Date.now() };
  }

  private pushLine(record: TaskRecord, line: AgentLine): void {
    // Capture the OpenCode session id from the event stream so this task can
    // later be resumed in the same session (--session) even if the process dies.
    if (!record.sessionId && line.data && typeof line.data === 'object') {
      const evt = line.data as {
        sessionID?: unknown;
        sessionId?: unknown;
        part?: { sessionID?: unknown; sessionId?: unknown };
      };
      const candidate = evt.sessionID ?? evt.sessionId ?? evt.part?.sessionID ?? evt.part?.sessionId;
      if (typeof candidate === 'string' && candidate.trim()) {
        record.sessionId = candidate.trim();
        this.persistRecord(record);
        this.notify(record);
      }
    }
    // Coalesce cumulative text-part snapshots (same part id): replace the
    // previous snapshot instead of appending growing duplicates.
    const part = (line.data as { part?: { id?: unknown; type?: unknown } } | undefined)?.part;
    if (part?.type === 'text' && typeof part.id === 'string') {
      for (let i = record.lines.length - 1; i >= 0; i--) {
        const prev = record.lines[i]?.data as { part?: { id?: unknown } } | undefined;
        if (prev?.part?.id === part.id) {
          record.lines[i] = line;
          record.emitter.emit('event', {
            type: 'line',
            taskId: record.id,
            line,
          } satisfies AgentTaskEvent);
          this.notifyLine(record, line);
          return;
        }
      }
    }
    record.lines.push(line);
    if (record.lines.length > MAX_STORED_LINES) {
      record.lines.splice(0, record.lines.length - MAX_STORED_LINES);
    }
    record.emitter.emit('event', { type: 'line', taskId: record.id, line } satisfies AgentTaskEvent);
    this.notifyLine(record, line);
  }

  private notifyLine(record: TaskRecord, line: AgentLine): void {
    if (!this.onLine) return;
    try {
      this.onLine(this.summarize(record), line);
    } catch { /* a line subscriber must never break the runner */ }
  }

  private terminate(record: TaskRecord): void {
    const child = record.child;
    if (!child || child.exitCode !== null) return;
    const signalTree = (signal: NodeJS.Signals): boolean => {
      if (process.platform !== 'win32' && typeof child.pid === 'number') {
        try {
          process.kill(-child.pid, signal);
          return true;
        } catch { /* group already gone; fall through to the child */ }
      }
      try {
        child.kill(signal);
        return true;
      } catch {
        return false;
      }
    };
    signalTree('SIGTERM');
    if (record.killTimer) clearTimeout(record.killTimer);
    record.killTimer = setTimeout(() => {
      signalTree('SIGKILL');
    }, KILL_GRACE_MS);
    record.killTimer.unref?.();
  }

  private finish(record: TaskRecord, code: number | null): void {
    if (record.status !== 'running') return;
    const finalize = () => this.persistRecord(record);
    if (record.timeoutTimer) clearTimeout(record.timeoutTimer);
    if (record.killTimer) clearTimeout(record.killTimer);
    record.timeoutTimer = null;
    record.killTimer = null;
    record.exitCode = code;
    record.endedAt = Date.now();
    if (record.endReason === 'cancelled') {
      record.status = 'cancelled';
    } else if (record.endReason === 'timeout' || record.endReason === 'spawn-error') {
      record.status = 'error';
    } else if (code === 0) {
      record.status = 'done';
    } else {
      record.status = 'error';
      if (!record.error) {
        record.error = code === null ? 'Agent process terminated abnormally.' : `Agent exited with code ${code}.`;
      }
    }
    finalize();
    record.emitter.emit('event', { type: 'status', task: this.summarize(record) } satisfies AgentTaskEvent);
    this.notify(record);
  }
}
