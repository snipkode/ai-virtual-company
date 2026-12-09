import {
  ChevronDown,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgentMessage,
  AgentTaskSummary,
  AgentWorkLogEntry,
  AuthStatusResponse,
  CompanyStateSnapshot,
  LanguageCode,
  LlmBrainMode,
  MessagesPage,
  PortalRole,
  RealProjectState,
  TaskPriority,
  WorkTask,
  WsServerEvent,
} from '../../shared/types';
import { AgentInspectorDrawer } from './components/AgentInspectorDrawer';
import { GamingToasts } from './components/GamingHud';
import { computeLeaderboard, computePlayerStats } from './gaming';
import { RightSidebar } from './components/RightSidebar';
import { TopControlBar } from './components/TopControlBar';
import type { CurrencyCode } from './currency';
import { TRANSLATIONS } from './i18n';

const CctvMonitorPanel = lazy(() =>
  import('./components/CctvMonitorPanel').then((m) => ({ default: m.CctvMonitorPanel }))
);
const AuthLoginModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.AuthLoginModal }))
);
const DirectiveModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.DirectiveModal }))
);
const LlmSettingsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.LlmSettingsModal }))
);
const TaskDeliverablesModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.TaskDeliverablesModal }))
);
const ProjectFilePreviewModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.ProjectFilePreviewModal }))
);
const PullRequestDiffModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.PullRequestDiffModal }))
);
const ContainerLogsModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.ContainerLogsModal }))
);
const BuildStreamModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.BuildStreamModal }))
);
const ProjectDetailModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.ProjectDetailModal }))
);

function mergeMessages(existing: AgentMessage[], incoming: AgentMessage[]): AgentMessage[] {
  const byId = new Map<string, AgentMessage>();
  for (const m of [...existing, ...incoming]) {
    if (!byId.has(m.id)) byId.set(m.id, m);
  }
  return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp).slice(-300);
}

export function App() {
  const [state, setState] = useState<CompanyStateSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [laptopFocusNonce, setLaptopFocusNonce] = useState(0);
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [inspectedProjectFile, setInspectedProjectFile] = useState<{
    slug: string;
    filename: string;
    content: string;
  } | null>(null);
  const [inspectedPullRequest, setInspectedPullRequest] = useState<{
    slug: string;
    branch: string;
    ref: string;
    diff: string;
  } | null>(null);
  const [inspectedDockerLogs, setInspectedDockerLogs] = useState<{
    slug: string;
    containerName: string;
    logs: string;
    cpu?: string;
    memory?: string;
    netIo?: string;
  } | null>(null);
  const [inspectedBuildStreamSlug, setInspectedBuildStreamSlug] = useState<string | null>(null);
  const [inspectedProjectModal, setInspectedProjectModal] = useState<{
    slug: string;
    openRevision: boolean;
    filename?: string;
  } | null>(null);
  const [showDirectiveModal, setShowDirectiveModal] = useState(false);
  const [showLlmModal, setShowLlmModal] = useState(false);
  const [agentTasksById, setAgentTasksById] = useState<Record<string, AgentTaskSummary>>({});
  const [topBarHidden, setTopBarHidden] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [rpgTabNonce, setRpgTabNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const preFullscreenRef = useRef<{ top: boolean; side: boolean }>({
    top: false,
    side: false,
  });
  const [language, setLanguage] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('avc_lang');
    return saved === 'id' ? 'id' : 'en';
  });
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    const saved = localStorage.getItem('avc_currency');
    return saved === 'USD' ? 'USD' : 'IDR';
  });

  const [authToken, setAuthToken] = useState<string>(
    () => localStorage.getItem('avc_session_token') || ''
  );
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    required: false,
    clientPortalEnabled: true,
    authenticated: true,
    role: 'board_admin',
    allowedSlugs: null,
  });
  const [previewRole, setPreviewRole] = useState<PortalRole>('board_admin');

  const t = TRANSLATIONS[language];

  const playerStats = useMemo(
    () =>
      state
        ? computePlayerStats({
            agents: state.agents,
            tasks: state.tasks,
            kpis: state.kpis,
            financials: state.financials,
            projects: state.projects ?? [],
          })
        : null,
    [state]
  );
  const leaderboard = useMemo(
    () => (state ? computeLeaderboard(state.agents, state.tasks) : []),
    [state]
  );
  const handleOpenRpg = useCallback(() => {
    setSidebarHidden(false);
    setRpgTabNonce((n) => n + 1);
  }, []);

  const authHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => ({
      ...(extra ?? {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    }),
    [authToken]
  );

  const loadInitialState = useCallback(async () => {
    const statusRes = await fetch('/api/auth/status', {
      headers: authHeaders(),
    });
    if (statusRes.ok) {
      const st = (await statusRes.json()) as AuthStatusResponse;
      setAuthStatus(st);
      if (st.required && !st.authenticated) {
        setState(null);
        return;
      }
    }
    const res = await fetch('/api/state', { headers: authHeaders() });
    if (res.ok) {
      const snap = (await res.json()) as CompanyStateSnapshot;
      setState(snap);
      void fetch('/api/agent/tasks', { headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const list = (data as { tasks?: AgentTaskSummary[] } | null)?.tasks;
          if (Array.isArray(list)) {
            setAgentTasksById(Object.fromEntries(list.map((task) => [task.id, task])));
          }
        })
        .catch(() => {});
    }
  }, [authHeaders]);

  const loadOlderMessages = useCallback(
    async (opts: { beforeId?: string | null; channel?: string } = {}): Promise<MessagesPage> => {
      const params = new URLSearchParams({ limit: '5' });
      if (opts.beforeId) params.set('before', opts.beforeId);
      if (opts.channel && opts.channel !== 'all') params.set('channel', opts.channel);
      const res = await fetch(`/api/messages?${params.toString()}`, { headers: authHeaders() });
      if (!res.ok) return { messages: [], hasMore: false, nextCursor: null };
      const page = (await res.json()) as MessagesPage;
      if (page.messages?.length) {
        setState((prev) =>
          prev ? { ...prev, messages: mergeMessages(prev.messages, page.messages) } : prev
        );
      }
      return page;
    },
    [authHeaders]
  );

  useEffect(() => {
    void loadInitialState();

    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let disposed = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = authToken ? `?token=${encodeURIComponent(authToken)}` : '';
      socket = new WebSocket(`${proto}//${window.location.host}/ws${qs}`);

      socket.onopen = () => setWsConnected(true);
      socket.onclose = (ev) => {
        setWsConnected(false);
        if (ev.code === 4401) {
          setAuthStatus((prev) => ({ ...prev, required: true, authenticated: false }));
          return;
        }
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };

      socket.onmessage = (evt) => {
        const msg = JSON.parse(evt.data as string) as WsServerEvent;
        if (msg.type === 'agent_task_upsert') {
          setAgentTasksById((prev) => ({ ...prev, [msg.payload.id]: msg.payload }));
        }
        setState((prev) => {
          if (msg.type === 'snapshot') {
            if (!prev) return msg.payload;
            // Keep older pages already loaded, unless this snapshot is a reset.
            const isReset =
              prev.config.tickCount > 0 && msg.payload.config.tickCount === 0;
            return isReset
              ? msg.payload
              : {
                  ...msg.payload,
                  messages: mergeMessages(prev.messages, msg.payload.messages),
                };
          }
          if (!prev) return prev;

          if (msg.type === 'tick') {
            const tickAgentMap = new Map(
              msg.payload.agents.map((a) => [a.id, a])
            );
            return {
              ...prev,
              config: msg.payload.config,
              kpis: msg.payload.kpis,
              financials: msg.payload.financials,
              agents: prev.agents.map((a) => {
                const patch = tickAgentMap.get(a.id);
                return patch ? { ...a, ...patch } : a;
              }),
            };
          }

          if (msg.type === 'message') {
            if (prev.messages.some((m) => m.id === msg.payload.id)) return prev;
            return {
              ...prev,
              messages: [...prev.messages, msg.payload].slice(-300),
            };
          }

          if (msg.type === 'task_upsert') {
            const idx = prev.tasks.findIndex((t) => t.id === msg.payload.id);
            const nextTasks =
              idx >= 0
                ? prev.tasks.map((t, i) => (i === idx ? msg.payload : t))
                : [msg.payload, ...prev.tasks];
            return { ...prev, tasks: nextTasks };
          }

          if (msg.type === 'directive_upsert') {
            const idx = prev.directives.findIndex((d) => d.id === msg.payload.id);
            const nextDirs =
              idx >= 0
                ? prev.directives.map((d, i) => (i === idx ? msg.payload : d))
                : [msg.payload, ...prev.directives];
            return { ...prev, directives: nextDirs };
          }

          if (msg.type === 'approval_upsert') {
            const idx = prev.approvals.findIndex((a) => a.id === msg.payload.id);
            const nextAps =
              idx >= 0
                ? prev.approvals.map((a, i) => (i === idx ? msg.payload : a))
                : [msg.payload, ...prev.approvals];
            return { ...prev, approvals: nextAps };
          }

          if (msg.type === 'ticket_upsert') {
            const idx = prev.tickets.findIndex((t) => t.id === msg.payload.id);
            const nextTickets =
              idx >= 0
                ? prev.tickets.map((t, i) => (i === idx ? msg.payload : t))
                : [msg.payload, ...prev.tickets];
            return { ...prev, tickets: nextTickets };
          }

          if (msg.type === 'project_upsert') {
            const idx = (prev.projects ?? []).findIndex(
              (p) => p.id === msg.payload.id
            );
            const nextProjects: RealProjectState[] =
              idx >= 0
                ? (prev.projects ?? []).map((p, i) =>
                    i === idx ? msg.payload : p
                  )
                : [msg.payload, ...(prev.projects ?? [])];
            return { ...prev, projects: nextProjects };
          }

          if (msg.type === 'project_build_log') {
            return {
              ...prev,
              projects: (prev.projects ?? []).map((p) =>
                p.slug === msg.payload.slug
                  ? {
                      ...p,
                      buildLogs: [...(p.buildLogs ?? []).slice(-59), msg.payload.line],
                    }
                  : p
              ),
            };
          }

          if (msg.type === 'agent_log') {
            return {
              ...prev,
              agents: prev.agents.map((a) =>
                a.id === msg.payload.agentId
                  ? {
                      ...a,
                      logs: [...(a.logs ?? []).slice(-29), msg.payload],
                    }
                  : a
              ),
            };
          }

          if (msg.type === 'llm_status') {
            return { ...prev, llmStatus: msg.payload };
          }

          return prev;
        });
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [loadInitialState]);

  const handlePortalLogin = async (enteredToken: string): Promise<string | null> => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: enteredToken }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
      return errBody?.error || 'Authentication failed';
    }
    const data = (await res.json()) as {
      sessionToken: string;
      role: PortalRole;
      allowedSlugs: string[] | null;
    };
    localStorage.setItem('avc_session_token', data.sessionToken);
    setAuthToken(data.sessionToken);
    setAuthStatus((prev) => ({
      ...prev,
      authenticated: true,
      role: data.role,
      allowedSlugs: data.allowedSlugs,
    }));
    return null;
  };

  const handleLogout = () => {
    localStorage.removeItem('avc_session_token');
    setAuthToken('');
    setState(null);
    setAuthStatus((prev) => ({ ...prev, authenticated: false }));
  };

  const apiMutate = async (url: string, init: RequestInit): Promise<Response> => {
    const res = await fetch(url, {
      ...init,
      headers: authHeaders(init.headers as Record<string, string> | undefined),
    });
    if (res.status === 401) {
      setAuthStatus((prev) => ({ ...prev, required: true, authenticated: false }));
    }
    return res;
  };

  const handleControl = async (patch: {
    paused?: boolean;
    halted?: boolean;
    speed?: 1 | 2 | 4;
    requireHumanBoardApproval?: boolean;
    autopilotEnabled?: boolean;
    language?: LanguageCode;
    currency?: CurrencyCode;
    reset?: boolean;
  }) => {
    const res = await apiMutate('/api/simulation/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const snap = (await res.json()) as CompanyStateSnapshot;
      setState(snap);
    }
  };

  const handleToggleLanguage = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    localStorage.setItem('avc_lang', nextLang);
    await handleControl({ language: nextLang });
  };

  const handleToggleCurrency = async (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    localStorage.setItem('avc_currency', nextCurrency);
    await handleControl({ currency: nextCurrency });
  };

  const handleIssueDirective = async (data: {
    title: string;
    description: string;
    priority: TaskPriority;
    budgetUsd: number;
    createRealOutput: boolean;
  }) => {
    await apiMutate('/api/directives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, language, currency }),
    });
  };

  const handleDecideApproval = async (
    id: string,
    decision: 'approved' | 'rejected'
  ) => {
    await apiMutate(`/api/approvals/${id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
  };

  const handleSendAgentMessage = async (agentId: string, message: string) => {
    await apiMutate(`/api/agents/${agentId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, language, currency }),
    });
  };

  const handleSaveLlm = async (data: {
    mode: LlmBrainMode;
    apiKey: string;
    baseUrl: string;
    model: string;
  }) => {
    await apiMutate('/api/settings/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  };

  const fetchProjectFileContent = async (
    slug: string,
    filename: string
  ): Promise<string | null> => {
    const encodedPath = filename
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const res = await fetch(
      `/api/projects/${encodeURIComponent(slug)}/files/${encodedPath}`,
      { headers: authHeaders() }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { filename: string; content: string };
    return data.content;
  };

  const handleInspectProjectFile = async (slug: string, filename: string) => {
    const content = await fetchProjectFileContent(slug, filename);
    if (content !== null) {
      setInspectedProjectFile({
        slug,
        filename,
        content,
      });
    }
  };

  const handleReviseProject = async (
    slug: string,
    instructions: string,
    filename?: string
  ): Promise<boolean> => {
    const res = await apiMutate(
      `/api/projects/${encodeURIComponent(slug)}/revise`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions, filename }),
      }
    );
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      project?: RealProjectState;
    } | null;
    if (data?.project) {
      const revised = data.project;
      setState((prev) =>
        prev
          ? {
              ...prev,
              projects: (prev.projects ?? []).map((p) =>
                p.slug === revised.slug ? revised : p
              ),
            }
          : prev
      );
    }
    return true;
  };

  const handleInspectPullRequest = async (
    slug: string,
    ref: string,
    branch: string
  ) => {
    const res = await fetch(
      `/api/projects/${encodeURIComponent(slug)}/prs/${encodeURIComponent(ref)}`,
      { headers: authHeaders() }
    );
    if (res.ok) {
      const data = (await res.json()) as { diff: string };
      setInspectedPullRequest({ slug, ref, branch, diff: data.diff });
    }
  };

  const handleInspectDockerLogs = async (slug: string) => {
    const [logsRes, statsRes] = await Promise.all([
      fetch(`/api/projects/${encodeURIComponent(slug)}/docker-logs`, {
        headers: authHeaders(),
      }),
      fetch(`/api/projects/${encodeURIComponent(slug)}/docker-stats`, {
        headers: authHeaders(),
      }),
    ]);
    if (logsRes.ok) {
      const data = (await logsRes.json()) as {
        containerName: string;
        logs: string;
      };
      const stats = statsRes.ok
        ? ((await statsRes.json()) as { cpu?: string; memory?: string; netIo?: string })
        : {};
      setInspectedDockerLogs({
        slug,
        containerName: data.containerName,
        logs: data.logs,
        cpu: stats.cpu,
        memory: stats.memory,
        netIo: stats.netIo,
      });
    }
  };

  const handlePushGitRemote = async (
    slug: string,
    existingRemote?: string | null
  ) => {
    const remoteUrl = window.prompt(
      'Enter target Git remote URL or local bare path (e.g. git@github.com:org/repo.git):',
      existingRemote || ''
    );
    if (!remoteUrl || !remoteUrl.trim()) return;
    const token =
      remoteUrl.trim().startsWith('https://')
        ? window.prompt('Optional HTTPS access token (leave blank if not needed):') || ''
        : '';
    const res = await apiMutate(
      `/api/projects/${encodeURIComponent(slug)}/git-push`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remoteUrl: remoteUrl.trim(), token: token || undefined }),
      }
    );
    const out = (await res.json().catch(() => null)) as { ok?: boolean; output?: string } | null;
    if (out?.output) {
      window.alert(`${out.ok ? 'Git Push OK' : 'Git Push Failed'}:\n${out.output}`);
    }
  };

  const handleRemoveDockerContainer = async (containerName: string) => {
    await apiMutate(
      `/api/docker/containers/${encodeURIComponent(containerName)}`,
      { method: 'DELETE' }
    );
  };

  const handlePruneDockerContainers = async () => {
    await apiMutate('/api/docker/prune', { method: 'POST' });
  };

  const handleDeployDocker = async (slug: string) => {
    await apiMutate(`/api/projects/${encodeURIComponent(slug)}/deploy-docker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  };

  const handleStopDocker = async (slug: string) => {
    await apiMutate(`/api/projects/${encodeURIComponent(slug)}/stop-docker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handleCreateCheckoutInvoice = async (slug: string) => {
    const res = await apiMutate(
      `/api/projects/${encodeURIComponent(slug)}/invoice/checkout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currency, provider: 'midtrans' }),
      }
    );
    if (res.ok) {
      const inv = (await res.json()) as { paymentUrl?: string };
      if (inv.paymentUrl) {
        window.open(inv.paymentUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (!fsActive) {
        setTopBarHidden(preFullscreenRef.current.top);
        setSidebarHidden(preFullscreenRef.current.side);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    if (!document.fullscreenElement) {
      preFullscreenRef.current = { top: topBarHidden, side: sidebarHidden };
      try {
        await document.documentElement.requestFullscreen();
        setTopBarHidden(true);
        setSidebarHidden(true);
      } catch {
        setTopBarHidden(true);
        setSidebarHidden(true);
        setIsFullscreen(true);
      }
    } else {
      try {
        await document.exitFullscreen();
      } catch {
        setIsFullscreen(false);
      }
      setTopBarHidden(preFullscreenRef.current.top);
      setSidebarHidden(preFullscreenRef.current.side);
    }
  }, [topBarHidden, sidebarHidden]);

  if (authStatus.required && !authStatus.authenticated) {
    return (
      <Suspense fallback={null}>
        <AuthLoginModal
          clientPortalEnabled={authStatus.clientPortalEnabled}
          t={t}
          onLogin={handlePortalLogin}
        />
      </Suspense>
    );
  }

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 font-mono text-sm text-cyan-400">
        {t.loadingTelemetry}
      </div>
    );
  }

  const effectiveRole: PortalRole = authStatus.required ? authStatus.role : previewRole;
  const isClientPortal = effectiveRole === 'client_viewer';

  const selectedAgent = state.agents.find((a) => a.id === selectedAgentId) ?? null;
  const inspectedTask: WorkTask | null =
    state.tasks.find((t) => t.id === inspectedTaskId) ?? null;
  const liveAgentLogs: AgentWorkLogEntry[] = state.agents
    .flatMap((a) => a.logs ?? [])
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-18);

  return (
    <div className="relative flex h-screen flex-col bg-slate-950 text-slate-100">
      {!topBarHidden && (
        <TopControlBar
          config={state.config}
          llmStatus={state.llmStatus}
          financials={state.financials}
          kpis={state.kpis}
          wsConnected={wsConnected}
          language={language}
          currency={currency}
          sidebarHidden={sidebarHidden}
          isFullscreen={isFullscreen}
          activeRole={effectiveRole}
          authRequired={authStatus.required}
          t={t}
          onChangeLanguage={handleToggleLanguage}
          onChangeCurrency={handleToggleCurrency}
          onControl={handleControl}
          onToggleRolePreview={() =>
            setPreviewRole((r) => (r === 'board_admin' ? 'client_viewer' : 'board_admin'))
          }
          onLogout={handleLogout}
          onOpenDirectiveModal={() => setShowDirectiveModal(true)}
          onOpenLlmModal={() => setShowLlmModal(true)}
          onToggleSidebar={() => setSidebarHidden((v) => !v)}
          onHideTopBar={() => setTopBarHidden(true)}
          onToggleFullscreen={() => void handleToggleFullscreen()}
          player={
            playerStats
              ? {
                  level: playerStats.level,
                  xpProgressPct: playerStats.xpProgressPct,
                  rank: playerStats.rank,
                  title: playerStats.title,
                }
              : null
          }
          onOpenRpg={handleOpenRpg}
        />
      )}

      {topBarHidden && (
        <div className="absolute left-1/2 top-3 z-40 -translate-x-1/2 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/90 p-1 shadow-xl backdrop-blur">
          <button
            onClick={() => setTopBarHidden(false)}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 hover:text-cyan-300 transition cursor-pointer"
            title={t.showTopBar}
          >
            <ChevronDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.showTopBar}</span>
          </button>
          <button
            onClick={() => setSidebarHidden((v) => !v)}
            className={`rounded p-1.5 transition cursor-pointer ${
              sidebarHidden
                ? 'text-slate-300 hover:bg-slate-800 hover:text-cyan-300'
                : 'bg-cyan-500/20 text-cyan-300'
            }`}
            title={sidebarHidden ? t.showSidebar : t.hideSidebar}
          >
            {sidebarHidden ? (
              <PanelRightOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelRightClose className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            onClick={() => void handleToggleFullscreen()}
            className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-emerald-300 transition cursor-pointer"
            title={isFullscreen ? t.exitFullscreen : t.enterFullscreen}
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center bg-slate-950 font-mono text-xs text-cyan-400">
                {t.loadingTelemetry}
              </div>
            }
          >
            <CctvMonitorPanel
              cameras={state.cameras}
              agents={state.agents}
              liveLogs={liveAgentLogs}
              simTimeIso={state.config.simTimeIso}
              selectedAgentId={selectedAgentId}
              laptopFocusNonce={laptopFocusNonce}
              t={t}
              onSelectAgent={setSelectedAgentId}
            />
          </Suspense>

          {selectedAgent && (
            <AgentInspectorDrawer
              agent={selectedAgent}
              currentTask={
                state.tasks.find((tk) => tk.id === selectedAgent.currentTaskId) ??
                null
              }
              messages={state.messages}
              language={language}
              isClientPortal={isClientPortal}
              t={t}
              onClose={() => setSelectedAgentId(null)}
              onFocusLaptop3D={() => setLaptopFocusNonce((n) => n + 1)}
              onSendMessage={handleSendAgentMessage}
            />
          )}
        </div>

        {!sidebarHidden && (
          <RightSidebar
            agents={state.agents}
            messages={state.messages}
            onLoadOlderMessages={loadOlderMessages}
            agentTasks={Object.values(agentTasksById).sort((a, b) => b.startedAt - a.startedAt)}
            directives={state.directives}
            tasks={state.tasks}
            approvals={state.approvals}
            financials={state.financials}
            kpis={state.kpis}
            tickets={state.tickets}
            projects={state.projects ?? []}
            selectedAgentId={selectedAgentId}
            currency={currency}
            language={language}
            isClientPortal={isClientPortal}
            authToken={authToken}
            t={t}
            onSelectAgent={(id) => setSelectedAgentId(id)}
            onDecideApproval={handleDecideApproval}
            onInspectTask={(task) => setInspectedTaskId(task.id)}
            onInspectProjectFile={handleInspectProjectFile}
            onInspectPullRequest={handleInspectPullRequest}
            onInspectBuildStream={(slug) => setInspectedBuildStreamSlug(slug)}
            onCreateCheckoutInvoice={handleCreateCheckoutInvoice}
            onPushGitRemote={handlePushGitRemote}
            onInspectDockerLogs={handleInspectDockerLogs}
            onRemoveDockerContainer={handleRemoveDockerContainer}
            onPruneDockerContainers={handlePruneDockerContainers}
            onDeployDocker={handleDeployDocker}
            onStopDocker={handleStopDocker}
            onOpenProjectModal={(slug, options) =>
              setInspectedProjectModal({
                slug,
                openRevision: Boolean(options?.openRevision),
                filename: options?.filename,
              })
            }
            onOpenDirectiveModal={() => setShowDirectiveModal(true)}
            onSendMessage={handleSendAgentMessage}
            playerStats={playerStats}
            leaderboard={leaderboard}
            rpgOpenNonce={rpgTabNonce}
          />
        )}
      </main>

      {playerStats && (
        <GamingToasts stats={playerStats} language={language} />
      )}

      <Suspense fallback={null}>
        {showDirectiveModal && (
          <DirectiveModal
            currency={currency}
            language={language}
            t={t}
            onClose={() => setShowDirectiveModal(false)}
            onSubmit={handleIssueDirective}
          />
        )}

        {showLlmModal && (
          <LlmSettingsModal
            status={state.llmStatus}
            t={t}
            onClose={() => setShowLlmModal(false)}
            onSave={handleSaveLlm}
          />
        )}

        {inspectedTask && (
          <TaskDeliverablesModal
            task={inspectedTask}
            language={language}
            t={t}
            onClose={() => setInspectedTaskId(null)}
          />
        )}

        {inspectedProjectFile && (
          <ProjectFilePreviewModal
            file={inspectedProjectFile}
            revisionLabel={t.revisionBtn}
            onStartRevision={
              isClientPortal
                ? undefined
                : () => {
                    const target = inspectedProjectFile;
                    setInspectedProjectFile(null);
                    setInspectedProjectModal({
                      slug: target.slug,
                      openRevision: true,
                      filename: target.filename,
                    });
                  }
            }
            onClose={() => setInspectedProjectFile(null)}
          />
        )}

        {inspectedPullRequest && (
          <PullRequestDiffModal
            info={inspectedPullRequest}
            onClose={() => setInspectedPullRequest(null)}
          />
        )}

        {inspectedDockerLogs && (
          <ContainerLogsModal
            info={inspectedDockerLogs}
            onRefresh={() => void handleInspectDockerLogs(inspectedDockerLogs.slug)}
            onClose={() => setInspectedDockerLogs(null)}
          />
        )}

        {inspectedBuildStreamSlug && (() => {
          const bp = (state.projects ?? []).find((p) => p.slug === inspectedBuildStreamSlug);
          if (!bp) return null;
          return (
            <BuildStreamModal
              project={{
                slug: bp.slug,
                title: bp.title,
                stage: bp.stage,
                codegenStatus: bp.codegenStatus,
                deploymentStatus: bp.deployment?.status,
                lines: bp.buildLogs ?? [],
              }}
              onClose={() => setInspectedBuildStreamSlug(null)}
            />
          );
        })()}

        {inspectedProjectModal && (() => {
          const prj = (state.projects ?? []).find(
            (p) => p.slug === inspectedProjectModal.slug
          );
          if (!prj) return null;
          return (
            <ProjectDetailModal
              project={prj}
              currency={currency}
              language={language}
              isClientPortal={isClientPortal}
              authToken={authToken}
              initialRevisionOpen={inspectedProjectModal.openRevision}
              initialFilename={inspectedProjectModal.filename}
              t={t}
              onClose={() => setInspectedProjectModal(null)}
              onFetchFile={fetchProjectFileContent}
              onReviseProject={handleReviseProject}
              onInspectPullRequest={handleInspectPullRequest}
              onCreateCheckoutInvoice={handleCreateCheckoutInvoice}
              onPushGitRemote={handlePushGitRemote}
              onInspectDockerLogs={handleInspectDockerLogs}
              onDeployDocker={handleDeployDocker}
              onStopDocker={handleStopDocker}
            />
          );
        })()}
      </Suspense>
    </div>
  );
}
export default App;
