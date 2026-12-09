import {
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Container,
  Download,
  ExternalLink,
  FileCode2,
  FolderCode,
  Gamepad2,
  GitBranch,
  GitPullRequest,
  Layers,
  Lock,
  Maximize2,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Users,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AgentMessage,
  AgentRuntimeState,
  AgentTaskSummary,
  ApprovalRequest,
  CompanyDirective,
  CompanyKpis,
  DepartmentId,
  FinancialSnapshot,
  LanguageCode,
  MessagesPage,
  RealProjectState,
  SupportTicket,
  WorkTask,
} from '../../../shared/types';
import { formatAgentLabel } from '../../../shared/roster';
import { formatMoney, type CurrencyCode } from '../currency';
import { localizeTaskTitle, type UiTranslations } from '../i18n';
import type { LeaderboardEntry, PlayerStats } from '../gaming';
import { AgentAvatarFace } from './AgentAvatarFace';
import { GamingPanel } from './GamingHud';
import { StreamingText, useLiveTypingIds } from './StreamingText';
import { VoiceMicButton } from './VoiceMicButton';

type SidebarTab = 'comms' | 'workflows' | 'approvals' | 'org' | 'sdlc' | 'rpg';

function formatAgentLine(line: { text: string; data?: unknown }): string {
  if (line.data && typeof line.data === 'object') {
    const data = line.data as {
      part?: { type?: unknown; text?: unknown; tool?: unknown; state?: { status?: unknown } };
      text?: unknown;
    };
    if (data.part?.type === 'text' && typeof data.part.text === 'string') {
      return data.part.text;
    }
    if (data.part?.type === 'tool') {
      const tool = typeof data.part.tool === 'string' ? data.part.tool : 'tool';
      const status = typeof data.part.state?.status === 'string' ? data.part.state.status : '';
      return status ? `${tool} · ${status}` : tool;
    }
    if (typeof data.text === 'string' && data.text.trim()) return data.text;
    return line.text;
  }
  if (typeof line.data === 'string') return line.data;
  return line.text;
}

function agentStatusBadgeClass(status: AgentTaskSummary['status']): string {
  switch (status) {
    case 'running':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    case 'done':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'cancelled':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    default:
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  }
}

interface RightSidebarProps {
  agents: AgentRuntimeState[];
  messages: AgentMessage[];
  onLoadOlderMessages?: (opts: {
    beforeId?: string | null;
    channel?: string;
  }) => Promise<MessagesPage>;
  agentTasks?: AgentTaskSummary[];
  directives: CompanyDirective[];
  tasks: WorkTask[];
  approvals: ApprovalRequest[];
  financials: FinancialSnapshot;
  kpis: CompanyKpis;
  tickets: SupportTicket[];
  projects: RealProjectState[];
  selectedAgentId: string | null;
  currency: CurrencyCode;
  language: LanguageCode;
  isClientPortal?: boolean;
  authToken?: string;
  t: UiTranslations;
  onSelectAgent: (agentId: string) => void;
  onDecideApproval: (id: string, decision: 'approved' | 'rejected') => void;
  onInspectTask: (task: WorkTask) => void;
  onInspectProjectFile: (slug: string, filename: string) => void;
  onInspectPullRequest: (slug: string, ref: string, branch: string) => void;
  onInspectBuildStream: (slug: string) => void;
  onCreateCheckoutInvoice: (slug: string) => Promise<void>;
  onPushGitRemote: (slug: string, existingRemote?: string | null) => Promise<void>;
  onInspectDockerLogs: (slug: string) => void;
  onRemoveDockerContainer: (containerName: string) => Promise<void>;
  onPruneDockerContainers: () => Promise<void>;
  onDeployDocker: (slug: string) => Promise<void>;
  onStopDocker: (slug: string) => Promise<void>;
  onOpenProjectModal?: (
    slug: string,
    options?: { openRevision?: boolean; filename?: string }
  ) => void;
  onOpenDirectiveModal?: () => void;
  onSendMessage?: (agentId: string, text: string) => Promise<void>;
  playerStats?: PlayerStats | null;
  leaderboard?: LeaderboardEntry[];
  rpgOpenNonce?: number;
}

export function RightSidebar({
  agents,
  messages,
  onLoadOlderMessages,
  agentTasks = [],
  directives,
  tasks,
  approvals,
  financials,
  kpis,
  tickets,
  projects,
  selectedAgentId,
  currency,
  language,
  isClientPortal = false,
  authToken = '',
  t,
  onSelectAgent,
  onDecideApproval,
  onInspectTask,
  onInspectProjectFile,
  onInspectPullRequest,
  onInspectBuildStream,
  onCreateCheckoutInvoice,
  onPushGitRemote,
  onInspectDockerLogs,
  onRemoveDockerContainer,
  onPruneDockerContainers,
  onDeployDocker,
  onStopDocker,
  onOpenProjectModal,
  onOpenDirectiveModal,
  onSendMessage,
  playerStats,
  leaderboard = [],
  rpgOpenNonce = 0,
}: RightSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>(isClientPortal ? 'workflows' : 'comms');
  // Progressive disclosure: project detail actions start collapsed (first
  // project expanded), subsection lists can be toggled per need.
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(
    () => new Set(projects.slice(0, 1).map((p) => p.slug))
  );
  const toggleProject = (slug: string) =>
    setExpandedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  const [showDirectives, setShowDirectives] = useState(false);
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);
  const [agentLines, setAgentLines] = useState<Record<string, string[]>>({});
  const [agentDetailMeta, setAgentDetailMeta] = useState<
    Record<
      string,
      {
        techStack: string | null;
        git: { branch: string | null; clean: boolean | null; changedFiles: string[]; error?: string };
      }
    >
  >({});
  const [agentPromptInput, setAgentPromptInput] = useState('');
  const [agentSlugInput, setAgentSlugInput] = useState('');
  const [submittingAgentTask, setSubmittingAgentTask] = useState(false);
  const [agentFormError, setAgentFormError] = useState<string | null>(null);

  useEffect(() => {
    if (isClientPortal && (tab === 'approvals' || tab === 'org' || tab === 'comms')) {
      setTab('workflows');
    }
  }, [isClientPortal, tab]);

  useEffect(() => {
    if (rpgOpenNonce > 0) setTab('rpg');
  }, [rpgOpenNonce]);
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<DepartmentId | 'all'>('all');
  const [chatTargetId, setChatTargetId] = useState<string>('ceo');
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatListening, setChatListening] = useState(false);
  const [loadingOlderMsgs, setLoadingOlderMsgs] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const chatVoiceBaseRef = useRef('');
  const commsEndRef = useRef<HTMLDivElement | null>(null);
  const commsScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollPreserveRef = useRef<{ height: number; top: number } | null>(null);
  const prevRunningCountRef = useRef(0);
  const { isLive, markComplete } = useLiveTypingIds(messages);
  const [dockerStatus, setDockerStatus] = useState<{
    mode: string;
    available: boolean;
    serverVersion: string | null;
  } | null>(null);
  const [showContainersPanel, setShowContainersPanel] = useState(false);
  const [hostContainers, setHostContainers] = useState<
    Array<{ containerName: string; image: string; status: string; ports: string }>
  >([]);

  const refreshHostContainers = () => {
    fetch('/api/docker/containers')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.containers) setHostContainers(d.containers);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (tab !== 'workflows') return;
    let active = true;
    fetch('/api/docker/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setDockerStatus(data);
      })
      .catch(() => {});
    if (showContainersPanel) refreshHostContainers();
    return () => {
      active = false;
    };
  }, [tab, showContainersPanel]);

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const pendingStageReviews = projects.reduce(
    (acc, project) =>
      acc + (project.reviews?.filter((r) => r.decision === 'pending').length ?? 0),
    0
  );

  const agentLookup = new Map(agents.map((a) => [a.id, a]));
  const linkedTasksByDirectiveId = new Map<string, AgentTaskSummary[]>();
  const renderedAgentTaskIds = new Set<string>();
  for (const dir of directives.slice(0, 4)) {
    const prj = projects.find((p) => p.directiveId === dir.id);
    const linked = prj ? agentTasks.filter((task) => task.slug === prj.slug) : [];
    linkedTasksByDirectiveId.set(dir.id, linked);
    linked.forEach((task) => renderedAgentTaskIds.add(task.id));
  }
  const orphanAgentTasks = agentTasks.filter((task) => !renderedAgentTaskIds.has(task.id));
  const selectedAgentTask = expandedAgentId
    ? agentTasks.find((task) => task.id === expandedAgentId) ?? null
    : null;
  const selectedAgentProject = selectedAgentTask?.slug
    ? projects.find((p) => p.slug === selectedAgentTask.slug)
    : undefined;
  const selectedExecutor = agentLookup.get('cto');
  const selectedPlanner = agentLookup.get('ceo');
  const selectedTitle = selectedAgentTask
    ? (
        selectedAgentTask.prompt
          .split('\n')
          .map((l) => l.trim())
          .find(
            (l) =>
              l &&
              !l.startsWith('Implement this board directive') &&
              !l.startsWith('Work in the directory')
          ) ?? selectedAgentTask.prompt
      ).replace(/^Title:\s*/, '')
    : '';
  const selectedLines: string[] = [];
  if (expandedAgentId) {
    for (const line of agentLines[expandedAgentId] ?? []) {
      const prevLine = selectedLines[selectedLines.length - 1];
      if (prevLine && (line.startsWith(prevLine) || prevLine.startsWith(line))) {
        if (line.length >= prevLine.length) selectedLines[selectedLines.length - 1] = line;
      } else {
        selectedLines.push(line);
      }
    }
  }
  const getAgentLabel = (id: string) => {
    if (id === 'board_user') return t.boardObserver;
    if (id === 'all') return t.allDepartments;
    const found = agentLookup.get(id);
    return found ? formatAgentLabel(found) : id.toUpperCase();
  };

  const filteredMessages = messages.filter(
    (m) => channelFilter === 'all' || m.channel === channelFilter
  );

  useEffect(() => {
    if (selectedAgentId) setChatTargetId(selectedAgentId);
  }, [selectedAgentId]);

  useEffect(() => {
    if (tab !== 'comms') return;
    const el = commsScrollRef.current;
    const pending = pendingScrollPreserveRef.current;
    if (pending && el) {
      pendingScrollPreserveRef.current = null;
      el.scrollTop = pending.top + (el.scrollHeight - pending.height);
      return;
    }
    if (commsEndRef.current) {
      commsEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [tab, filteredMessages.length]);

  useEffect(() => {
    setHasMoreMessages(true);
  }, [channelFilter]);

  const handleLoadOlder = async () => {
    if (!onLoadOlderMessages || loadingOlderMsgs || !hasMoreMessages) return;
    const container = commsScrollRef.current;
    const pending = container
      ? { height: container.scrollHeight, top: container.scrollTop }
      : null;
    if (pending) pendingScrollPreserveRef.current = pending;
    setLoadingOlderMsgs(true);
    try {
      const page = await onLoadOlderMessages({
        beforeId: filteredMessages[0]?.id ?? null,
        channel: channelFilter,
      });
      setHasMoreMessages(page.hasMore);
      if (pending) {
        window.setTimeout(() => {
          if (pendingScrollPreserveRef.current === pending) {
            pendingScrollPreserveRef.current = null;
          }
        }, 800);
      }
    } catch {
      pendingScrollPreserveRef.current = null;
    } finally {
      setLoadingOlderMsgs(false);
    }
  };

  const fetchAgentDetail = async (id: string) => {
    try {
      const res = await fetch(`/api/agent/tasks/${encodeURIComponent(id)}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (!res.ok) return;
      const detail = (await res.json()) as {
        lines?: Array<{ text: string; data?: unknown }>;
        techStack?: string | null;
        git?: { branch: string | null; clean: boolean | null; changedFiles: string[]; error?: string };
      };
      setAgentLines((prev) => ({
        ...prev,
        [id]: (detail.lines ?? []).map(formatAgentLine),
      }));
      if (detail.techStack !== undefined || detail.git) {
        setAgentDetailMeta((prev) => ({
          ...prev,
          [id]: {
            techStack: detail.techStack ?? null,
            git: detail.git ?? { branch: null, clean: null, changedFiles: [] },
          },
        }));
      }
    } catch { /* keep previous lines */ }
  };

  useEffect(() => {
    if (!expandedAgentId) return;
    void fetchAgentDetail(expandedAgentId);
    const task = agentTasks.find((task) => task.id === expandedAgentId);
    if (task?.status !== 'running') return;
    const timer = window.setInterval(() => void fetchAgentDetail(expandedAgentId), 2000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedAgentId, agentTasks]);

  // Keep a live last-line preview for running queue cards.
  useEffect(() => {
    const runningIds = agentTasks.filter((task) => task.status === 'running').map((task) => task.id);
    if (runningIds.length === 0) return;
    runningIds.forEach((id) => void fetchAgentDetail(id));
    const timer = window.setInterval(
      () => runningIds.forEach((id) => void fetchAgentDetail(id)),
      2500
    );
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentTasks]);

  // Auto-open the directives section when an Agent Code task starts, so its
  // live sub-rows are visible without hunting for the collapsed section.
  useEffect(() => {
    const running = agentTasks.filter((task) => task.status === 'running').length;
    if (running > 0 && prevRunningCountRef.current === 0) {
      setShowDirectives(true);
    }
    prevRunningCountRef.current = running;
  }, [agentTasks]);

  const handleRunAgentTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = agentPromptInput.trim();
    if (!prompt || submittingAgentTask) return;
    setSubmittingAgentTask(true);
    setAgentFormError(null);
    try {
      const res = await fetch('/api/agent/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          prompt,
          slug: agentSlugInput.trim() || undefined,
        }),
      });
      const out = (await res.json().catch(() => null)) as {
        task?: AgentTaskSummary;
        error?: string;
      } | null;
      if (!res.ok || !out?.task) {
        setAgentFormError(out?.error || `HTTP ${res.status}`);
        return;
      }
      setAgentPromptInput('');
      setExpandedAgentId(out.task.id);
    } catch (err) {
      setAgentFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingAgentTask(false);
    }
  };

  const handleCancelAgentTask = async (id: string) => {
    try {
      await fetch(`/api/agent/tasks/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({}),
      });
    } catch { /* WS status update will reconcile */ }
  };

  const renderAgentTaskRow = (task: AgentTaskSummary) => {
    const taskLines = agentLines[task.id] ?? [];
    const lastLine = taskLines.length ? taskLines[taskLines.length - 1] : '';
    const previewLine = lastLine.length > 140 ? lastLine.slice(-140) : lastLine;
    const executor = agentLookup.get('cto');
    const rowTitle = (
      task.prompt
        .split('\n')
        .map((l) => l.trim())
        .find(
          (l) =>
            l &&
            !l.startsWith('Implement this board directive') &&
            !l.startsWith('Work in the directory')
        ) ?? task.prompt
    ).replace(/^Title:\s*/, '');
    return (
      <div
        key={task.id}
        onClick={() => setExpandedAgentId(task.id)}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2 py-1.5 transition hover:border-violet-500/40"
        title={task.prompt}
      >
        <AgentAvatarFace agent={executor} size={22} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-medium text-slate-100">{rowTitle}</span>
          {task.status === 'running' && lastLine && (
            <span className="block truncate font-mono text-[9px] text-slate-500" title={lastLine}>
              {previewLine}
            </span>
          )}
        </span>
        <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-violet-200">
          {task.agent === 'plan' ? 'Plan' : 'Build'}
        </span>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-px font-mono text-[9px] font-bold uppercase ${agentStatusBadgeClass(task.status)}`}
        >
          {task.status === 'running' && (
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
          )}
          {task.status}
        </span>
        {task.status === 'running' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleCancelAgentTask(task.id);
            }}
            className="shrink-0 cursor-pointer rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
          >
            {t.agentCancelBtn}
          </button>
        )}
      </div>
    );
  };

  const handleCommsSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendMessage || !chatInput.trim() || chatSending) return;
    const txt = chatInput.trim();
    setChatInput('');
    setChatSending(true);
    try {
      await onSendMessage(chatTargetId, txt);
    } finally {
      setChatSending(false);
    }
  };

  const filteredAgents = agents.filter(
    (a) => deptFilter === 'all' || a.department === deptFilter
  );

  const maxChartVal = Math.max(
    1,
    ...financials.revenueHistory.map((h) => Math.max(h.revenue, h.expense))
  );

  return (
    <>
    <aside className="flex @container h-[44dvh] md:h-full w-full md:w-[330px] lg:w-[390px] xl:w-[430px] min-h-0 shrink-0 flex-col border-t md:border-t-0 md:border-l border-white/10 bg-slate-950/90 backdrop-blur-xl">
      {/* Apple-Style Segmented Tab Navigation */}
      {isClientPortal ? (
        <div className="mx-2.5 mt-2.5 space-y-2">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-200">
            {t.clientReadOnlyHint}
          </div>
          <nav className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
            <button
              onClick={() => setTab('workflows')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition cursor-pointer ${
                tab === 'workflows'
                  ? 'bg-white/15 text-cyan-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.tabTasks}</span>
            </button>
            <button
              onClick={() => setTab('sdlc')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition cursor-pointer ${
                tab === 'sdlc'
                  ? 'bg-white/15 text-cyan-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Workflow className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.tabSdlc}</span>
            </button>
            <button
              onClick={() => setTab('rpg')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition cursor-pointer ${
                tab === 'rpg'
                  ? 'bg-white/15 text-cyan-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">RPG</span>
              {playerStats && (
                <span className="shrink-0 rounded bg-fuchsia-500/25 px-1 font-mono text-[8px] font-bold text-fuchsia-200">
                  Lv{playerStats.level}
                </span>
              )}
            </button>
          </nav>
        </div>
      ) : (
        <nav className="mx-2.5 mt-2.5 grid grid-cols-6 gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
          <button
            onClick={() => setTab('comms')}
            title={t.tabComms}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'comms'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">{t.tabComms}</span>
          </button>

          <button
            onClick={() => setTab('workflows')}
            title={t.tabTasks}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'workflows'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">{t.tabTasks}</span>
            {tasks.filter((tk) => tk.status !== 'done').length > 0 && (
              <span className="absolute right-0.5 top-0.5 rounded-full bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                {tasks.filter((tk) => tk.status !== 'done').length}
              </span>
            )}
          </button>

          <button
            onClick={() => setTab('sdlc')}
            title={t.tabSdlc}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'sdlc'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Workflow className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">{t.tabSdlc}</span>
            {pendingStageReviews > 0 && (
              <span className="absolute right-0.5 top-0.5 rounded-full bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                {pendingStageReviews}
              </span>
            )}
          </button>

          <button
            onClick={() => setTab('approvals')}
            title={t.tabGates}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'approvals'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">{t.tabGates}</span>
            {pendingApprovals.length > 0 && (
              <span className="absolute right-0.5 top-0.5 rounded-full bg-amber-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                {pendingApprovals.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setTab('org')}
            title={t.tabOrgBi}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'org'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">{t.tabOrgBi}</span>
          </button>

          <button
            onClick={() => setTab('rpg')}
            className={`relative flex flex-col @min-[520px]:flex-row items-center justify-center gap-0.5 @min-[520px]:gap-1 rounded-lg px-0.5 py-1.5 text-[9px] @min-[520px]:text-[11px] font-medium transition cursor-pointer ${
              tab === 'rpg'
                ? 'bg-white/15 text-cyan-300 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title={language === 'id' ? 'Panel RPG — level, quest & achievement' : 'RPG panel — levels, quests & achievements'}
          >
            <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
            <span className="block max-w-full truncate leading-tight">RPG</span>
            {playerStats && (
              <span className="absolute right-0.5 top-0.5 shrink-0 rounded bg-fuchsia-500/25 px-1 font-mono text-[8px] font-bold text-fuchsia-200">
                Lv{playerStats.level}
              </span>
            )}
          </button>
        </nav>
      )}

      {/* Tab Body */}
      <div
        className={`flex-1 ${
          tab === 'comms' ? 'flex flex-col overflow-hidden p-3' : 'overflow-y-auto p-3'
        }`}
      >
        {/* TAB 1: COMMS (Messenger Style) */}
        {tab === 'comms' && (
          <div className="flex h-full flex-col gap-2.5 overflow-hidden">
            <div className="flex flex-wrap gap-1 shrink-0">
              {['all', 'executive', 'engineering', 'business', 'compliance', 'operations', 'direct'].map(
                (ch) => (
                  <button
                    key={ch}
                    onClick={() => setChannelFilter(ch)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize transition cursor-pointer ${
                      channelFilter === ch
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {ch}
                  </button>
                )
              )}
            </div>

            <div
              ref={commsScrollRef}
              onScroll={(e) => {
                if (e.currentTarget.scrollTop < 24) void handleLoadOlder();
              }}
              className="flex-1 space-y-3 overflow-y-auto pr-1"
            >
              {onLoadOlderMessages && hasMoreMessages && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlderMsgs}
                    onClick={() => void handleLoadOlder()}
                    className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] font-medium text-cyan-300 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-50 cursor-pointer"
                  >
                    {loadingOlderMsgs ? t.loadingOlderMessages : t.loadOlderMessages}
                  </button>
                </div>
              )}
              {filteredMessages.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-5 text-center text-xs text-slate-400">
                  {t.noCommsHint}
                </div>
              )}

              {filteredMessages.map((msg) => {
                const isUser = msg.fromAgentId === 'board_user';
                const senderAgent = agentLookup.get(msg.fromAgentId);

                if (isUser) {
                  return (
                    <div key={msg.id} className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 pr-1">
                        <span>→ {getAgentLabel(msg.toAgentId)}</span>
                        <span className="rounded-full bg-slate-800 px-1.5 py-0.2 font-mono text-[9px] uppercase text-cyan-300">
                          {msg.channel}
                        </span>
                      </div>
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-gradient-to-br from-cyan-500 to-sky-500 px-3.5 py-2 text-xs font-medium leading-relaxed text-slate-950 shadow-md">
                        {msg.content}
                      </div>
                      <span className="pr-1 text-[9px] text-slate-500">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (senderAgent) onSelectAgent(senderAgent.id);
                      }}
                      className={`relative shrink-0 mb-4 ${
                        senderAgent ? 'cursor-pointer hover:opacity-90' : ''
                      }`}
                      title={getAgentLabel(msg.fromAgentId)}
                    >
                      <AgentAvatarFace agent={senderAgent} size={32} />
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-slate-950 bg-emerald-400" />
                    </button>

                    <div className="min-w-0 max-w-[84%] space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 px-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() => {
                            if (senderAgent) onSelectAgent(senderAgent.id);
                          }}
                          className="font-semibold text-cyan-300 hover:underline cursor-pointer"
                        >
                          {getAgentLabel(msg.fromAgentId)}
                        </button>
                        <span className="text-slate-500">
                          → {getAgentLabel(msg.toAgentId)}
                        </span>
                        <span className="rounded-full bg-slate-800/90 px-1.5 py-0.2 font-mono text-[9px] uppercase text-slate-400">
                          {msg.channel}
                        </span>
                      </div>

                      <div className="rounded-2xl rounded-bl-sm border border-slate-700/75 bg-slate-800/90 px-3.5 py-2 text-xs leading-relaxed text-slate-100 shadow-sm">
                        <StreamingText
                          text={msg.content}
                          animate={isLive(msg.id)}
                          onComplete={() => markComplete(msg.id)}
                        />
                      </div>

                      <div className="px-1 text-[9px] text-slate-500">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={commsEndRef} />
            </div>

            {onSendMessage && (
              <form
                onSubmit={handleCommsSend}
                className="shrink-0 space-y-1.5 border-t border-slate-800/90 pt-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="text-slate-400">To:</span>
                  <select
                    value={chatTargetId}
                    onChange={(e) => setChatTargetId(e.target.value)}
                    className="flex-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-cyan-300 focus:border-cyan-500 focus:outline-none"
                  >
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {formatAgentLabel(ag)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <VoiceMicButton
                    language={language}
                    disabled={chatSending}
                    titleStart={t.voiceRecordStart}
                    titleStop={t.voiceRecordStop}
                    titleUnsupported={t.voiceUnsupported}
                    className="h-8 w-8 shrink-0 rounded-full"
                    onListeningChange={(isOn) => {
                      setChatListening(isOn);
                      if (isOn) chatVoiceBaseRef.current = chatInput.trim();
                    }}
                    onTranscript={(spoken) => {
                      const base = chatVoiceBaseRef.current;
                      setChatInput(base ? `${base} ${spoken}` : spoken);
                    }}
                  />
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={
                      chatListening
                        ? t.voiceListening
                        : `${t.messagePlaceholder} ${
                            agentLookup.get(chatTargetId)
                              ? formatAgentLabel(agentLookup.get(chatTargetId)!)
                              : 'Agent'
                          }...`
                    }
                    className="flex-1 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={chatSending || !chatInput.trim()}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-45 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB: RPG PANEL (level, quests, achievements, leaderboard) */}
        {tab === 'rpg' && playerStats && (
          <GamingPanel
            stats={playerStats}
            leaderboard={leaderboard}
            language={language}
          />
        )}

        {/* TAB 2: WORKFLOWS & TASKS */}
        {tab === 'workflows' && (
          <div className="space-y-4">
            {/* Real Digital Product / Landing Page Outputs */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  <FolderCode className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.realProjectsTitle}</span>
                  {projects.length > 0 && (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 font-mono text-[10px] text-emerald-300">
                      {projects.length}
                    </span>
                  )}
                </h3>
                {dockerStatus && (
                  <button
                    type="button"
                    onClick={() => setShowContainersPanel((v) => !v)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold cursor-pointer ${
                      dockerStatus.available
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                    title="Toggle host avc-* Docker containers"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        dockerStatus.available ? 'bg-emerald-400' : 'bg-slate-500'
                      }`}
                    />
                    {dockerStatus.available
                      ? `Docker${dockerStatus.serverVersion ? ` v${dockerStatus.serverVersion}` : ''}`
                      : t.dockerOfflineLabel}
                  </button>
                )}
              </div>

              {showContainersPanel && (
                <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-2 space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-300">
                    <span>
                      {t.containersBtn} (avc-*: {hostContainers.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {!isClientPortal && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onPruneDockerContainers();
                            refreshHostContainers();
                          }}
                          className="text-amber-300 hover:text-amber-200 cursor-pointer"
                        >
                          {t.pruneExitedBtn}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={refreshHostContainers}
                        className="text-cyan-400 hover:text-cyan-300 cursor-pointer"
                      >
                        Refresh
                      </button>
                    </div>
                  </div>
                  {hostContainers.length === 0 ? (
                    <p className="text-[10px] text-slate-500 font-mono">
                      No avc-* containers on host.
                    </p>
                  ) : (
                    hostContainers.map((c) => (
                      <div
                        key={c.containerName}
                        className="flex items-center justify-between gap-2 rounded bg-slate-900 px-2 py-1 font-mono text-[9px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="text-sky-300">{c.containerName}</span>{' '}
                          <span className="text-slate-500">· {c.status}</span>
                        </div>
                        {!isClientPortal && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onRemoveDockerContainer(c.containerName);
                              refreshHostContainers();
                            }}
                            className="shrink-0 text-rose-400 hover:text-rose-300 cursor-pointer"
                            title="Remove container"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {projects.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/70 p-4 text-center space-y-2.5">
                  <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                    <FolderCode className="h-4 w-4" />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t.realProjectsEmptyHint}
                  </p>
                  {onOpenDirectiveModal && (
                    <button
                      type="button"
                      onClick={onOpenDirectiveModal}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-sm shadow-cyan-500/25 hover:bg-cyan-400 transition cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t.directiveBtn}
                    </button>
                  )}
                </div>
              )}

              {projects.map((prj) => {
                const hasHtml = prj.files.some((f) => f.filename === 'index.html');
                const visibleFiles = prj.files.slice(0, 6);
                const hiddenFileCount = Math.max(0, prj.files.length - visibleFiles.length);
                const expanded = expandedProjects.has(prj.slug);
                const busy =
                  prj.codegenStatus === 'generating' || prj.deployment?.status === 'deploying';
                const buildLogs = prj.buildLogs ?? [];
                const lastBuildLine = buildLogs.length ? buildLogs[buildLogs.length - 1] : '';
                const dot = (ok: boolean) => (
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      ok ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                );
                return (
                  <div
                    key={prj.id}
                    className="space-y-2 rounded-xl border border-slate-800/90 bg-slate-950/90 p-2.5 shadow-sm"
                  >
                    <div className="flex items-start gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleProject(prj.slug)}
                        className="min-w-0 flex-1 cursor-pointer text-left"
                        title={expanded ? t.detailsHideBtn : t.detailsShowBtn}
                      >
                        <span className="block truncate text-xs font-semibold text-white">
                          {prj.title}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[9px] text-slate-500">
                          {prj.techStack && (
                            <span className="font-bold text-amber-300">{prj.techStack}</span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            {dot(prj.buildPassed)}BUILD
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {dot(prj.qaPassed)}
                            {t.qaBadge}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {dot(prj.securityPassed)}
                            {t.secBadge}
                          </span>
                          <span>LEADS {prj.leadsCaptured}</span>
                          <span
                            className={
                              prj.stage === 'live' ? 'text-emerald-300' : 'text-cyan-300'
                            }
                          >
                            {t.projectStageLabels[prj.stage] ?? prj.stage.replace('_', ' ')}
                          </span>
                          {prj.sdlcStage && (
                            <span className="text-violet-300">
                              {t.sdlcStageLabels[prj.sdlcStage] ?? prj.sdlcStage}
                            </span>
                          )}
                        </span>
                        {busy && lastBuildLine && (
                          <span className="mt-0.5 block truncate font-mono text-[9px] text-emerald-300/90">
                            {lastBuildLine}
                          </span>
                        )}
                      </button>
                      {onOpenProjectModal && (
                        <button
                          type="button"
                          onClick={() => onOpenProjectModal(prj.slug)}
                          className="inline-flex shrink-0 cursor-pointer items-center rounded border border-cyan-500/40 bg-cyan-500/15 p-1 text-cyan-200 transition hover:bg-cyan-500/25"
                          title={t.openFullPopupBtn}
                        >
                          <Maximize2 className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleProject(prj.slug)}
                        className="inline-flex shrink-0 cursor-pointer items-center rounded border border-slate-600 bg-white/[0.05] p-1 text-slate-200 transition hover:bg-white/10"
                        title={expanded ? t.detailsHideBtn : t.detailsShowBtn}
                      >
                        {expanded ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    </div>

                    {expanded && (
                      <div className="space-y-2.5 border-t border-slate-800/80 pt-2">
                        {prj.testSummary && (
                          <div className="rounded-md border border-emerald-500/25 bg-emerald-950/30 px-2 py-1 font-mono text-[10px] text-emerald-300">
                            Test: {prj.testSummary}
                          </div>
                        )}

                        <div>
                          <div className="mb-1 flex items-center justify-between font-mono text-[9px]">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  busy ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'
                                }`}
                              />
                              {t.buildConsoleBtn} ({buildLogs.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => onInspectBuildStream(prj.slug)}
                              className="cursor-pointer text-cyan-400 hover:text-cyan-300"
                            >
                              Console ↗
                            </button>
                          </div>
                          <div className="space-y-0.5 rounded border border-slate-800 bg-[#050b16] p-2">
                            {buildLogs.slice(-3).map((line, i) => (
                              <div
                                key={i}
                                className="truncate font-mono text-[9px] text-slate-300"
                              >
                                {line}
                              </div>
                            ))}
                          </div>
                        </div>

                        {prj.gitRepo && (
                          <div className="space-y-1 rounded border border-slate-800 bg-slate-900/70 p-2">
                            <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]">
                              <span className="inline-flex min-w-0 items-center gap-1 font-semibold text-sky-300">
                                <GitBranch className="h-3 w-3 shrink-0" />
                                <span className="truncate">{prj.gitRepo.defaultBranch}</span>
                                {prj.gitRepo.latestCommitSha && (
                                  <span className="truncate text-slate-400">
                                    @{prj.gitRepo.latestCommitSha}
                                  </span>
                                )}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="text-[9px] text-slate-400">
                                  PR ({prj.gitRepo.pullRequests.length})
                                </span>
                                {!isClientPortal && (
                                  <button
                                    type="button"
                                    onClick={() => void onPushGitRemote(prj.slug, prj.gitRepo?.remoteUrl)}
                                    className="cursor-pointer whitespace-nowrap rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.2 text-[9px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
                                  >
                                    {t.pushRemoteBtn}
                                  </button>
                                )}
                              </div>
                            </div>
                            {prj.gitRepo.pullRequests.slice(-2).map((pr) => (
                              <button
                                key={pr.id}
                                type="button"
                                onClick={() =>
                                  onInspectPullRequest(
                                    prj.slug,
                                    pr.commitSha ?? pr.mergeCommitSha ?? pr.branch,
                                    pr.branch
                                  )
                                }
                                className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded bg-slate-950/75 px-1.5 py-0.5 font-mono text-[9px] transition hover:bg-slate-800/80"
                                title={pr.diffSummary}
                              >
                                <span className="inline-flex min-w-0 items-center gap-1 truncate text-slate-300">
                                  <GitPullRequest className="h-2.5 w-2.5 shrink-0 text-purple-400" />
                                  <span className="truncate">
                                    {pr.branch} → {pr.baseBranch}
                                  </span>
                                </span>
                                <span
                                  className={`shrink-0 rounded px-1 font-bold uppercase ${
                                    pr.status === 'merged'
                                      ? 'bg-purple-500/20 text-purple-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                  }`}
                                >
                                  {pr.status}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {prj.files.length > 0 && (
                          <div>
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <span className="text-[10px] text-slate-400">
                                {t.generatedFilesLabel} ({prj.files.length})
                              </span>
                              {!isClientPortal && onOpenProjectModal && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenProjectModal(prj.slug, { openRevision: true })
                                  }
                                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-fuchsia-500/45 bg-fuchsia-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-fuchsia-200 transition hover:bg-fuchsia-500/25"
                                  title={t.continueDevTitle}
                                >
                                  <Sparkles className="h-2.5 w-2.5" />
                                  {t.revisionBtn}
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {visibleFiles.map((f) => (
                                <button
                                  key={f.filename}
                                  onClick={() =>
                                    onInspectProjectFile(prj.slug, f.filename)
                                  }
                                  className="max-w-full cursor-pointer truncate rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[9px] leading-tight text-cyan-300 transition hover:border-cyan-400"
                                >
                                  {f.filename}
                                </button>
                              ))}
                              {hiddenFileCount > 0 && onOpenProjectModal && (
                                <button
                                  type="button"
                                  onClick={() => onOpenProjectModal(prj.slug)}
                                  className="cursor-pointer rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] leading-tight text-cyan-200 transition hover:bg-cyan-500/20"
                                >
                                  +{hiddenFileCount} {language === 'id' ? 'lainnya' : 'more'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          {hasHtml && (
                            <div className="flex flex-wrap items-center gap-1">
                              <a
                                href={prj.previewUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded bg-cyan-500 px-2 py-1 text-[10px] leading-none font-bold text-slate-950 transition hover:bg-cyan-400"
                              >
                                <ExternalLink className="h-3 w-3" />
                                {t.openLivePreview}
                              </a>
                              <a
                                href={`/api/projects/${encodeURIComponent(prj.slug)}/export.zip${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}
                                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 text-[10px] leading-none font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
                              >
                                <Download className="h-3 w-3" />
                                {t.downloadZip}
                              </a>
                              <a
                                href={`/api/projects/${encodeURIComponent(prj.slug)}/invoice?currency=${currency}${authToken ? `&token=${encodeURIComponent(authToken)}` : ''}`}
                                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[10px] leading-none font-semibold text-amber-200 transition hover:bg-amber-500/25"
                                title="Download Client Delivery Statement & Invoice"
                              >
                                <FileCode2 className="h-3 w-3" />
                                {t.invoiceBtn}
                              </a>
                              {prj.latestInvoice?.status === 'paid' ? (
                                <span className="inline-flex items-center whitespace-nowrap rounded border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-1 font-mono text-[9px] leading-none font-bold text-emerald-300">
                                  ✓ {t.invoicePaidLabel}
                                </span>
                              ) : prj.latestInvoice?.paymentUrl ? (
                                <a
                                  href={prj.latestInvoice.paymentUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-sky-400/50 bg-sky-500/20 px-2 py-1 font-mono text-[10px] leading-none font-bold text-sky-200 transition hover:bg-sky-500/30"
                                >
                                  {t.payInvoiceBtn}
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void onCreateCheckoutInvoice(prj.slug)}
                                  className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-sky-400/50 bg-sky-500/15 px-2 py-1 font-mono text-[10px] leading-none font-bold text-sky-200 transition hover:bg-sky-500/25"
                                >
                                  {t.payInvoiceBtn}
                                </button>
                              )}
                            </div>
                          )}

                            <div className="flex flex-wrap items-center gap-1">
                              {prj.deployment?.status === 'running' && prj.deployment.liveUrl ? (
                                <>
                                  <a
                                    href={prj.deployment.liveUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded border border-sky-400/50 bg-sky-500/20 px-2 py-1 text-[10px] leading-none font-semibold text-sky-200 transition hover:bg-sky-500/30"
                                  >
                                    <Container className="h-3 w-3" />
                                    {t.openContainer} (:{prj.deployment.hostPort})
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => onInspectDockerLogs(prj.slug)}
                                    className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[10px] leading-none text-slate-300 transition hover:border-sky-400 hover:text-sky-200"
                                    title="Inspect container logs"
                                  >
                                    <Terminal className="h-2.5 w-2.5" />
                                    {t.viewLogsBtn}
                                  </button>
                                  {!isClientPortal && (
                                    <button
                                      onClick={() => void onStopDocker(prj.slug)}
                                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded border border-rose-500/50 bg-rose-500/15 px-2 py-1 text-[10px] leading-none font-semibold text-rose-300 transition hover:bg-rose-500/25"
                                    >
                                      <Square className="h-2.5 w-2.5" />
                                      {t.stopDocker}
                                    </button>
                                  )}
                                </>
                              ) : !isClientPortal ? (
                                <button
                                  disabled={prj.deployment?.status === 'deploying'}
                                  onClick={() => void onDeployDocker(prj.slug)}
                                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded border border-indigo-500/50 bg-indigo-500/15 px-2 py-1 text-[10px] leading-none font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
                                >
                                  <Container className="h-3 w-3" />
                                  {prj.deployment?.status === 'deploying'
                                    ? t.deployingDocker
                                    : t.deployDocker}
                                </button>
                              ) : null}
                            </div>
                            {prj.deployment?.domainUrl && (
                              <div className="font-mono text-[9px] text-cyan-300/90">
                                SSL Proxy (Caddy/Nginx/Traefik): {prj.deployment.domainUrl}
                              </div>
                            )}
                            {prj.deployment?.lastError && (
                              <div className="font-mono text-[10px] text-rose-400">
                                Docker: {prj.deployment.lastError}
                              </div>
                            )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {(!isClientPortal || directives.length > 0 || agentTasks.length > 0) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {t.companyDirectives}
                  </h3>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                    {directives.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDirectives((v) => !v)}
                    className="inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 text-slate-400 transition hover:text-white"
                    title={showDirectives ? t.detailsHideBtn : t.detailsShowBtn}
                  >
                    {showDirectives ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <p className="flex items-center gap-1 text-[10px] text-slate-500">
                  <Lock className="h-3 w-3 shrink-0" />
                  {t.directivesReadOnlyHint}
                </p>
                  {!isClientPortal && (
                    <>
                      <form onSubmit={handleRunAgentTask} className="flex gap-1.5">
                        <input
                          value={agentPromptInput}
                          onChange={(e) => setAgentPromptInput(e.target.value)}
                          placeholder={t.agentPromptPlaceholder}
                          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                        />
                        <input
                          value={agentSlugInput}
                          onChange={(e) => setAgentSlugInput(e.target.value)}
                          list="agent-project-slugs"
                          placeholder="slug"
                          className="w-20 shrink-0 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-[11px] text-white focus:border-violet-400 focus:outline-none"
                        />
                        <datalist id="agent-project-slugs">
                          {projects.map((p) => (
                            <option key={p.id} value={p.slug}>
                              {p.title}
                            </option>
                          ))}
                        </datalist>
                        <button
                          type="submit"
                          disabled={submittingAgentTask || !agentPromptInput.trim()}
                          className="shrink-0 cursor-pointer rounded-md bg-violet-500 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {t.agentRunBtn}
                        </button>
                      </form>
                      {agentFormError && (
                        <p className="text-[10px] text-rose-300">{agentFormError}</p>
                      )}
                    </>
                  )}
                {showDirectives && (
                  <>
                {directives.slice(0, 4).map((dir) => {
                  const linked = linkedTasksByDirectiveId.get(dir.id) ?? [];
                  const doneCount = linked.filter((task) => task.status === 'done').length;
                  const runningCount = linked.filter((task) => task.status === 'running').length;
                  const pct = linked.length
                    ? Math.round((doneCount / linked.length) * 100)
                    : dir.progressPct;
                  const badge = runningCount > 0
                    ? `${runningCount} running`
                    : linked.length
                      ? `${doneCount}/${linked.length}`
                      : `${dir.progressPct}%`;
                  return (
                  <div
                    key={dir.id}
                    className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-amber-300">
                            {t.priorityLabels[dir.priority] ?? dir.priority}
                          </span>
                          <span className="font-mono text-[10px] text-emerald-300">
                            {formatMoney(dir.budgetAllocatedUsd, currency, true)}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-white leading-snug">
                          {dir.title}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          runningCount > 0
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : linked.length > 0 && doneCount === linked.length
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : dir.status === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-cyan-500/20 text-cyan-300'
                        }`}
                      >
                        {badge}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-400 transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                    <div className="space-y-1 border-t border-slate-800/80 pt-2">
                      {linked.length === 0 ? (
                        <p className="text-[10px] text-slate-500">{t.agentNoTasks}</p>
                      ) : (
                        [...linked]
                          .sort((a, b) => a.startedAt - b.startedAt)
                          .map((task) => renderAgentTaskRow(task))
                      )}
                    </div>
                  </div>
                  );
                })}
                {orphanAgentTasks.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                      <Bot className="h-3.5 w-3.5" />
                      {t.agentBtn}
                    </h4>
                    {orphanAgentTasks.map((task) => renderAgentTaskRow(task))}
                  </div>
                )}
                  </>
                )}
              </div>
            )}

          </div>
        )}

        {/* TAB: STAGED SDLC REVIEWS */}
        {tab === 'sdlc' && (
          <div className="space-y-2.5">
            <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 p-2.5 text-[10px] leading-relaxed text-violet-200">
              {t.sdlcGateHint}
            </div>
            {projects.length === 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-center text-xs text-slate-400">
                {t.sdlcEmpty}
              </div>
            )}
            {projects.map((prj) => {
              const reviews = prj.reviews ?? [];
              return (
                <div
                  key={prj.id}
                  className="rounded-xl border border-slate-800/90 bg-slate-950/90 p-3 space-y-2.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold leading-snug text-white">
                      {prj.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-violet-500/20 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-violet-300">
                      {prj.sdlcStage
                        ? t.sdlcStageLabels[prj.sdlcStage] ?? prj.sdlcStage
                        : t.sdlcPending}
                    </span>
                  </div>

                  {prj.database && (
                    <div className="rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-1 font-mono text-[10px] text-sky-300">
                      {t.sdlcDatabase}: {prj.database.engine} · {prj.database.name} ·{' '}
                      {prj.database.initFile}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="font-mono text-[9px] uppercase tracking-wide text-slate-500">
                      {t.sdlcServices}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(prj.services ?? []).map((service) => (
                        <span
                          key={service.name}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                            service.status === 'running'
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                              : service.status === 'failed'
                                ? 'border-red-500/35 bg-red-500/10 text-red-300'
                                : 'border-slate-800 bg-slate-900/70 text-slate-400'
                          }`}
                        >
                          {service.name} · {service.status}
                          {service.hostPort ? ` :${service.hostPort}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {reviews.length === 0 && (
                      <div className="rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1.5 text-[10px] text-slate-400">
                        {t.sdlcEmpty}
                      </div>
                    )}
                    {reviews.map((review) => {
                      const decisionLabel =
                        review.decision === 'approved'
                          ? t.sdlcApproved
                          : review.decision === 'rejected'
                            ? t.sdlcRejected
                            : t.sdlcPending;
                      const badgeClass =
                        review.decision === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : review.decision === 'rejected'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/20 text-amber-300';
                      const dotClass =
                        review.decision === 'approved'
                          ? 'bg-emerald-400'
                          : review.decision === 'rejected'
                            ? 'bg-red-400'
                            : 'bg-amber-400';
                      return (
                        <div
                          key={review.id}
                          className="rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="inline-flex items-start gap-1.5 text-[11px] font-semibold text-slate-200">
                              <span
                                className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                              />
                              {review.title}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${badgeClass}`}
                            >
                              {decisionLabel}
                            </span>
                          </div>
                          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                            {review.notes}
                          </p>
                          <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-slate-500">
                            <span>
                              {t.sdlcReviewer}: {review.reviewerName}
                            </span>
                            {review.decidedAt && (
                              <span>
                                {new Date(review.decidedAt).toLocaleTimeString(
                                  language === 'id' ? 'id-ID' : 'en-US',
                                  { hour: '2-digit', minute: '2-digit' }
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: APPROVAL GATES */}
        {tab === 'approvals' && (
          <div className="space-y-2.5">
            {approvals.length === 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-center text-xs text-slate-400">
                {t.noApprovals}
              </div>
            )}
            {approvals.map((apr) => (
              <div
                key={apr.id}
                className={`rounded-lg border p-3 ${
                  apr.status === 'pending'
                    ? 'border-amber-500/50 bg-amber-950/20'
                    : 'border-slate-800 bg-slate-900/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{apr.title}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                      apr.status === 'pending'
                        ? 'bg-amber-500/20 text-amber-300'
                        : apr.status === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                    }`}
                  >
                    {apr.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300">{apr.summary}</p>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {t.requestedBy} {getAgentLabel(apr.requestedBy)}
                  </span>
                  {apr.amountUsd !== undefined && (
                    <span className="font-mono">
                      {formatMoney(apr.amountUsd, currency, true)}
                    </span>
                  )}
                </div>

                {apr.status === 'pending' && (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      onClick={() => onDecideApproval(apr.id, 'approved')}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-emerald-500 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t.approveDeploy}
                    </button>
                    <button
                      onClick={() => onDecideApproval(apr.id, 'rejected')}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-red-500/50 bg-red-500/15 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t.reject}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: ORG, HR & BI TELEMETRY */}
        {tab === 'org' && (
          <div className="space-y-4">
            {/* Financial Mini-Dashboard */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/75 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <BarChart3 className="h-3.5 w-3.5 text-emerald-400" />
                  {t.cfoPulse}
                </span>
                <span className="font-mono text-[11px] text-emerald-300">
                  {t.margin} {financials.profitMarginPct}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center mb-3">
                <div className="rounded bg-slate-950/80 p-1.5">
                  <div className="text-[10px] text-slate-400">{t.monthlyBurn}</div>
                  <div className="font-mono text-xs font-semibold text-rose-300">
                    {formatMoney(financials.monthlyBurnUsd, currency, true)}
                  </div>
                </div>
                <div className="rounded bg-slate-950/80 p-1.5">
                  <div className="text-[10px] text-slate-400">{t.leads}</div>
                  <div className="font-mono text-xs font-semibold text-cyan-300">
                    {kpis.marketingLeadsGenerated}
                  </div>
                </div>
                <div className="rounded bg-slate-950/80 p-1.5">
                  <div className="text-[10px] text-slate-400">{t.compute}</div>
                  <div className="font-mono text-xs font-semibold text-amber-300">
                    {formatMoney(financials.totalComputeCostUsd, currency, true)}
                  </div>
                </div>
              </div>

              {/* Revenue vs Expense Bar Chart */}
              <div className="flex h-20 items-end justify-between gap-2 pt-2">
                {financials.revenueHistory.map((item) => (
                  <div key={item.label} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex w-full items-end justify-center gap-0.5 h-14">
                      <div
                        className="w-2.5 rounded-t bg-emerald-400/85"
                        style={{ height: `${(item.revenue / maxChartVal) * 100}%` }}
                        title={`Rev: ${formatMoney(item.revenue, currency)}`}
                      />
                      <div
                        className="w-2.5 rounded-t bg-rose-400/70"
                        style={{ height: `${(item.expense / maxChartVal) * 100}%` }}
                        title={`Exp: ${formatMoney(item.expense, currency)}`}
                      />
                    </div>
                    <span className="font-mono text-[9px] text-slate-400">{item.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Active Support Tickets */}
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t.supportQueue} ({tickets.filter((tk) => tk.status !== 'resolved').length} {t.activeSuffix})
              </div>
              <div className="space-y-1.5">
                {tickets.slice(0, 3).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded bg-slate-950/70 px-2 py-1 text-[11px]"
                  >
                    <span className="truncate text-slate-200">
                      [{t.customerName}] {t.subject}
                    </span>
                    <span
                      className={`ml-2 shrink-0 font-mono text-[10px] uppercase ${
                        t.status === 'resolved' ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Department Filter + Employee Roster */}
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {(['all', 'executive', 'engineering', 'business', 'compliance'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDeptFilter(d)}
                    className={`flex-1 min-w-[60px] rounded-lg py-1 px-1.5 text-[10px] font-medium cursor-pointer transition ${
                      deptFilter === d
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {t.departmentLabels[d]}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                {filteredAgents.map((agent) => (
                  <button
                    key={agent.id}
                    onClick={() => onSelectAgent(agent.id)}
                    className={`w-full rounded-lg border p-2 text-left transition cursor-pointer ${
                      selectedAgentId === agent.id
                        ? 'border-cyan-400 bg-cyan-950/30'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AgentAvatarFace agent={agent} size={28} />
                        <div>
                          <div className="text-xs font-semibold text-white">
                            {formatAgentLabel(agent)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {agent.department.toUpperCase()} · {agent.gender === 'female' ? '♀' : '♂'}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-[10px] uppercase text-cyan-300">
                        {agent.activity}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="truncate max-w-[240px]">{agent.statusNote}</span>
                      <span className="font-mono text-[10px]">
                        KPI {Math.round(agent.performanceScore)}% · ⚡{Math.round(agent.energy)}%
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>

    {selectedAgentTask && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-4"
        onClick={() => setExpandedAgentId(null)}
      >
        <div
          className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <AgentAvatarFace agent={selectedExecutor} size={30} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{selectedTitle}</p>
                <p className="truncate font-mono text-[10px] text-slate-500">
                  {selectedAgentTask.slug ?? 'root'} ·{' '}
                  {new Date(selectedAgentTask.startedAt).toLocaleString()}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-violet-200">
                {selectedAgentTask.agent === 'plan' ? 'Plan' : 'Build'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-px font-mono text-[9px] font-bold uppercase ${agentStatusBadgeClass(selectedAgentTask.status)}`}
              >
                {selectedAgentTask.status === 'running' && (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                )}
                {selectedAgentTask.status}
              </span>
              {selectedAgentTask.status === 'running' && (
                <button
                  type="button"
                  onClick={() => void handleCancelAgentTask(selectedAgentTask.id)}
                  className="cursor-pointer rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
                >
                  {t.agentCancelBtn}
                </button>
              )}
              <button
                type="button"
                onClick={() => setExpandedAgentId(null)}
                className="cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                <AgentAvatarFace agent={selectedPlanner} size={20} />
                {selectedPlanner ? formatAgentLabel(selectedPlanner) : 'CEO'} · Brain Planner
              </div>
              <div className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-cyan-500/20 bg-cyan-950/10 p-2.5 text-[11px] leading-relaxed text-slate-200">
                {selectedAgentTask.planAnalysis?.trim() ? (
                  selectedAgentTask.planAnalysis
                ) : (
                  <span className="text-slate-500">—</span>
                )}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-violet-300">
                <Bot className="h-3.5 w-3.5" />
                {selectedExecutor ? formatAgentLabel(selectedExecutor) : 'CTO'} · {t.agentExecutorLabel}
              </div>
              <div className="max-h-56 space-y-0.5 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-black/50 p-2.5 font-mono text-[10px] leading-relaxed text-slate-300">
                {selectedLines.length === 0 ? (
                  <span className="text-slate-600">—</span>
                ) : (
                  selectedLines.map((line, i) => <div key={i}>{line}</div>)
                )}
                {selectedAgentTask.error && (
                  <div className="pt-1 text-rose-300">{selectedAgentTask.error}</div>
                )}
              </div>
            </div>

            <div className="border-t border-white/10 pt-2 font-mono text-[10px] leading-relaxed text-slate-400">
              <span>
                {selectedAgentTask.slug ?? 'root'}
                {(agentDetailMeta[selectedAgentTask.id]?.techStack ?? selectedAgentProject?.techStack) &&
                  ` · ${agentDetailMeta[selectedAgentTask.id]?.techStack ?? selectedAgentProject?.techStack}`}
                {(agentDetailMeta[selectedAgentTask.id]?.git.branch ?? selectedAgentProject?.gitRepo?.currentBranch) &&
                  ` · ${agentDetailMeta[selectedAgentTask.id]?.git.branch ?? selectedAgentProject?.gitRepo?.currentBranch}`}
                {agentDetailMeta[selectedAgentTask.id]?.git.clean === false && ' · dirty'}
                {agentDetailMeta[selectedAgentTask.id]?.git.clean === true && ' · clean'}
              </span>
              {(agentDetailMeta[selectedAgentTask.id]?.git.changedFiles.length ?? 0) > 0 && (
                <div className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-slate-300">
                  {(agentDetailMeta[selectedAgentTask.id]?.git.changedFiles ?? []).map((file, i) => (
                    <div key={i} className="truncate">{file}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
