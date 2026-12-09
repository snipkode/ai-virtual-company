import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { AgentTaskSummary } from '../../shared/types.js';

export type { AgentTaskSummary } from '../../shared/types.js';

// AgentRunner spawns the OpenCode CLI (`opencode run --format json`) as a
// child process per task, inside an isolated workspace directory under a
// configured root. The spawned agent picks up the project's MCP servers
// (opencode.json in parent dirs) exactly like an interactive OpenCode
// session. Output lines are streamed to subscribers (SSE in app.ts).
//
// Safety posture: DISABLED unless explicitly enabled by the operator
// (AGENT_RUNNER_ENABLED=true). Tasks run with the server process's
// environment and user, so only enable on a host where running a local
// coding agent is acceptable.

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
  private readonly tasks = new Map<string, TaskRecord>();

  constructor(options: AgentRunnerOptions) {
    this.enabled = options.enabled === true;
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

  createTask(input: {
    prompt?: unknown;
    slug?: unknown;
    model?: unknown;
    agent?: unknown;
  }): AgentTaskSummary {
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
    const record: TaskRecord = {
      id,
      prompt,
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
    this.notify(record);

    const args = ['run', '--format', 'json', '--title', `avc-agent-${id}`];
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
    const text = raw.length > MAX_LINE_CHARS ? `${raw.slice(0, MAX_LINE_CHARS)}…` : raw;
    let data: unknown;
    if (stream === 'stdout') {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    return data === undefined
      ? { stream, text, at: Date.now() }
      : { stream, text, data, at: Date.now() };
  }

  private pushLine(record: TaskRecord, line: AgentLine): void {
    record.lines.push(line);
    if (record.lines.length > MAX_STORED_LINES) {
      record.lines.splice(0, record.lines.length - MAX_STORED_LINES);
    }
    record.emitter.emit('event', { type: 'line', taskId: record.id, line } satisfies AgentTaskEvent);
  }

  private terminate(record: TaskRecord): void {
    const child = record.child;
    if (!child || child.exitCode !== null) return;
    try {
      child.kill('SIGTERM');
    } catch { /* already gone */ }
    if (record.killTimer) clearTimeout(record.killTimer);
    record.killTimer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch { /* already gone */ }
    }, KILL_GRACE_MS);
    record.killTimer.unref?.();
  }

  private finish(record: TaskRecord, code: number | null): void {
    if (record.status !== 'running') return;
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
    record.emitter.emit('event', { type: 'status', task: this.summarize(record) } satisfies AgentTaskEvent);
    this.notify(record);
  }
}
