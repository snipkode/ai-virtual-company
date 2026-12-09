import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Loader2,
  Play,
  Rocket,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import type { AgentTaskSummary, RealProjectState } from '../../../shared/types';
import type { UiTranslations } from '../i18n';

interface AgentLineView {
  stream: string;
  text: string;
  data?: unknown;
}

type AgentSseEvent =
  | { type: 'snapshot'; task: AgentTaskSummary; lines: AgentLineView[] }
  | { type: 'line'; taskId: string; line: AgentLineView }
  | { type: 'status'; task: AgentTaskSummary };

function formatLine(line: AgentLineView): string {
  if (line.data !== undefined) {
    return typeof line.data === 'string' ? line.data : JSON.stringify(line.data);
  }
  return line.text;
}

function statusBadgeClass(status: AgentTaskSummary['status']): string {
  switch (status) {
    case 'running':
      return 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300';
    case 'done':
      return 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300';
    case 'cancelled':
      return 'border-amber-400/40 bg-amber-500/15 text-amber-300';
    default:
      return 'border-rose-400/40 bg-rose-500/15 text-rose-300';
  }
}

export function AgentTaskPanel({
  projects,
  authToken,
  t,
  lastAgentTask,
  onClose,
}: {
  projects: RealProjectState[];
  authToken: string;
  t: UiTranslations;
  lastAgentTask: AgentTaskSummary | null;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [slug, setSlug] = useState('');
  const [model, setModel] = useState('');
  const [tasks, setTasks] = useState<AgentTaskSummary[]>([]);
  const [activeTask, setActiveTask] = useState<AgentTaskSummary | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [runnerEnabled, setRunnerEnabled] = useState<boolean | null>(null);
  const [showLog, setShowLog] = useState(true);
  const [showHistory, setShowHistory] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  const authHeaders = (): Record<string, string> =>
    authToken ? { Authorization: `Bearer ${authToken}` } : {};

  const closeStream = () => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
  };

  const refreshTasks = async () => {
    try {
      const res = await fetch('/api/agent/tasks', { headers: authHeaders() });
      if (!res.ok) return;
      const out = (await res.json()) as { tasks?: AgentTaskSummary[] };
      if (Array.isArray(out.tasks)) setTasks(out.tasks);
    } catch { /* keep previous list */ }
  };

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/agent/health', { headers: authHeaders() });
        if (res.ok) {
          const out = (await res.json()) as { agent?: { enabled?: boolean } };
          setRunnerEnabled(out.agent?.enabled === true);
        }
      } catch { /* health is best-effort */ }
      await refreshTasks();
    })();
    return closeStream;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [lines]);

  useEffect(() => {
    if (!lastAgentTask) return;
    void refreshTasks();
    setActiveTask((prev) => (prev?.id === lastAgentTask.id ? lastAgentTask : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAgentTask]);

  const attachStream = (taskId: string) => {
    closeStream();
    const qs = authToken ? `?token=${encodeURIComponent(authToken)}` : '';
    const source = new EventSource(`/api/agent/tasks/${encodeURIComponent(taskId)}/events${qs}`);
    eventSourceRef.current = source;
    source.onmessage = (evt) => {
      let event: AgentSseEvent;
      try {
        event = JSON.parse(evt.data as string) as AgentSseEvent;
      } catch {
        return;
      }
      if (event.type === 'snapshot') {
        setActiveTask(event.task);
        setLines(event.lines.map(formatLine));
        if (event.task.status !== 'running') {
          closeStream();
          void refreshTasks();
        }
      } else if (event.type === 'line') {
        setLines((prev) => [...prev.slice(-499), formatLine(event.line)]);
      } else if (event.type === 'status') {
        setActiveTask(event.task);
        closeStream();
        void refreshTasks();
      }
    };
    source.onerror = () => {
      // EventSource auto-reconnects; on final failure just refresh state.
      void refreshTasks();
    };
  };

  const openTask = async (task: AgentTaskSummary) => {
    setActiveTask(task);
    setErrorMsg(null);
    setActionMsg(null);
    closeStream();
    try {
      const res = await fetch(`/api/agent/tasks/${encodeURIComponent(task.id)}`, {
        headers: authHeaders(),
      });
      if (!res.ok) return;
      const detail = (await res.json()) as {
        task: AgentTaskSummary;
        lines?: AgentLineView[];
      };
      setActiveTask(detail.task);
      setLines((detail.lines ?? []).map(formatLine));
      if (detail.task.status === 'running') attachStream(detail.task.id);
    } catch { /* keep the summary we already have */ }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await fetch('/api/agent/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          prompt: trimmedPrompt,
          slug: slug.trim() || undefined,
          model: model.trim() || undefined,
        }),
      });
      const out = (await res.json().catch(() => null)) as {
        task?: AgentTaskSummary;
        error?: string;
      } | null;
      if (!res.ok || !out?.task) {
        setErrorMsg(res.status === 503 ? t.agentDisabledHint : out?.error || `HTTP ${res.status}`);
        return;
      }
      setActiveTask(out.task);
      setLines([]);
      setTasks((prev) => [out.task!, ...prev.filter((x) => x.id !== out.task!.id)]);
      attachStream(out.task.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!activeTask) return;
    try {
      const res = await fetch(`/api/agent/tasks/${encodeURIComponent(activeTask.id)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({}),
      });
      const out = (await res.json().catch(() => null)) as { task?: AgentTaskSummary } | null;
      if (out?.task) setActiveTask(out.task);
      void refreshTasks();
    } catch { /* status event over SSE will reconcile */ }
  };

  const runPipelineAction = async (label: string, path: string, body?: unknown) => {
    if (!activeTask?.slug) return;
    setActionMsg(`${label}: …`);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(body ?? {}),
      });
      const out = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const detail =
        (typeof out?.error === 'string' && out.error) ||
        (typeof out?.message === 'string' && out.message) ||
        (typeof out?.output === 'string' && out.output) ||
        `HTTP ${res.status}`;
      setActionMsg(
        `${label}: ${res.ok ? t.agentActionOk : t.agentActionFailed} — ${String(detail).slice(0, 300)}`
      );
    } catch (err) {
      setActionMsg(`${label}: ${t.agentActionFailed} — ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleGitPush = () => {
    if (!activeTask?.slug) return;
    const remoteUrl = window.prompt(
      'Enter target Git remote URL or local bare path (e.g. git@github.com:org/repo.git):'
    );
    if (!remoteUrl?.trim()) return;
    const token = remoteUrl.trim().startsWith('https://')
      ? window.prompt('Optional HTTPS access token (leave blank if not needed):') || ''
      : '';
    void runPipelineAction(
      t.agentGitPushBtn,
      `/api/projects/${encodeURIComponent(activeTask.slug)}/git-push`,
      { remoteUrl: remoteUrl.trim(), token: token || undefined }
    );
  };

  const isRunning = activeTask?.status === 'running';
  const canRunPipeline = activeTask?.status === 'done' && Boolean(activeTask?.slug);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94dvh] w-full max-w-2xl flex-col rounded-xl border border-slate-700 bg-slate-950 p-3 sm:p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Bot className="h-4 w-4 text-violet-300" />
            {t.agentModalTitle}
          </h2>
          <button onClick={onClose} className="cursor-pointer text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 rounded-md border border-violet-500/25 bg-violet-950/20 px-3 py-2 text-[11px] leading-relaxed text-violet-200">
          {t.agentExplain}
        </p>

        {runnerEnabled === false && (
          <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
            {t.agentDisabledHint}
          </p>
        )}
        {errorMsg && (
          <p className="mt-2 rounded-md border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-[11px] text-rose-200">
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleRun} className="mt-3 space-y-3">
          <div>
            <label className="mb-1 block text-xs text-slate-300">{t.agentSlugLabel}</label>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              list="agent-project-slugs"
              placeholder="workspace_outputs/…"
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-violet-400 focus:outline-none"
            />
            <datalist id="agent-project-slugs">
              {projects.map((p) => (
                <option key={p.id} value={p.slug}>
                  {p.title}
                </option>
              ))}
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-300">{t.agentPromptLabel}</label>
            <textarea
              required
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t.agentPromptPlaceholder}
              className="w-full resize-y rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={t.agentModelPlaceholder}
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-violet-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting || !prompt.trim() || runnerEnabled === false}
              className="inline-flex items-center gap-1.5 rounded-md bg-violet-500 px-3 py-2 text-xs font-bold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {t.agentRunBtn}
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={() => void handleCancel()}
                className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {t.agentCancelBtn}
              </button>
            )}
          </div>
        </form>

        {activeTask && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${statusBadgeClass(activeTask.status)}`}>
              {activeTask.status === 'done' && <Check className="h-3 w-3" />}
              {activeTask.status}
            </span>
            <span className="font-mono">{activeTask.slug ?? 'workspace root'}</span>
            <span className="font-mono">{activeTask.id}</span>
            <span>{activeTask.lineCount} lines</span>
            {activeTask.error && <span className="text-rose-300">{activeTask.error}</span>}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-300 transition hover:text-white"
          title={showLog ? t.detailsHideBtn : t.detailsShowBtn}
        >
          {showLog ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {t.agentLiveLog}
          <span className="font-mono text-[10px] text-slate-500">({lines.length})</span>
        </button>
        {showLog && (
        <div
          ref={logRef}
          className="mt-1.5 h-40 sm:h-52 shrink-0 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-slate-800 bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-slate-300"
        >
          {lines.length === 0 ? (
            <span className="text-slate-600">—</span>
          ) : (
            lines.map((line, i) => <div key={i}>{line}</div>)
          )}
        </div>
        )}

        {canRunPipeline && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                void runPipelineAction(
                  t.agentVerifyBtn,
                  `/api/projects/${encodeURIComponent(activeTask!.slug!)}/verify`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/25"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t.agentVerifyBtn}
            </button>
            <button
              onClick={() =>
                void runPipelineAction(
                  t.agentDeployBtn,
                  `/api/projects/${encodeURIComponent(activeTask!.slug!)}/deploy-docker`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
            >
              <Rocket className="h-3.5 w-3.5" />
              {t.agentDeployBtn}
            </button>
            <button
              onClick={handleGitPush}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-600 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-white/10"
            >
              <GitBranch className="h-3.5 w-3.5" />
              {t.agentGitPushBtn}
            </button>
          </div>
        )}
        {actionMsg && <p className="mt-2 break-words text-[11px] text-slate-300">{actionMsg}</p>}

        <div className="mt-3 min-h-0 flex-1">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="mb-1 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-300 transition hover:text-white"
            title={showHistory ? t.detailsHideBtn : t.detailsShowBtn}
          >
            {showHistory ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {t.agentHistory}
            <span className="font-mono text-[10px] text-slate-500">({tasks.length})</span>
          </button>
          {showHistory && (
          <div className="max-h-36 overflow-y-auto rounded-md border border-slate-800">
            {tasks.length === 0 ? (
              <p className="px-3 py-2 text-[11px] text-slate-500">{t.agentNoTasks}</p>
            ) : (
              tasks.map((task) => (
                <button
                  key={task.id}
                  onClick={() => void openTask(task)}
                  className={`flex w-full items-center gap-2 border-b border-slate-800/60 px-3 py-1.5 text-left text-[11px] transition last:border-b-0 ${
                    activeTask?.id === task.id ? 'bg-violet-500/10 text-slate-100' : 'text-slate-400 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className={`rounded-full border px-1.5 py-px font-mono text-[10px] ${statusBadgeClass(task.status)}`}>
                    {task.status}
                  </span>
                  <span className="font-mono">{task.slug ?? 'root'}</span>
                  <span className="min-w-0 flex-1 truncate">{task.prompt}</span>
                  <span className="shrink-0 text-slate-600">
                    {new Date(task.startedAt).toLocaleTimeString()}
                  </span>
                </button>
              ))
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
