import { useCallback, useEffect, useState } from 'react';
import type {
  AgentWorkLogEntry,
  CompanyStateSnapshot,
  LanguageCode,
  LlmBrainMode,
  RealProjectState,
  TaskPriority,
  WorkTask,
  WsServerEvent,
} from '../../shared/types';
import { AgentInspectorDrawer } from './components/AgentInspectorDrawer';
import { CctvMonitorPanel } from './components/CctvMonitorPanel';
import {
  DirectiveModal,
  LlmSettingsModal,
  ProjectFilePreviewModal,
  TaskDeliverablesModal,
} from './components/Modals';
import { RightSidebar } from './components/RightSidebar';
import { TopControlBar } from './components/TopControlBar';
import type { CurrencyCode } from './currency';
import { TRANSLATIONS } from './i18n';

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
  const [showDirectiveModal, setShowDirectiveModal] = useState(false);
  const [showLlmModal, setShowLlmModal] = useState(false);
  const [language, setLanguage] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('avc_lang');
    return saved === 'id' ? 'id' : 'en';
  });
  const [currency, setCurrency] = useState<CurrencyCode>(() => {
    const saved = localStorage.getItem('avc_currency');
    return saved === 'USD' ? 'USD' : 'IDR';
  });

  const t = TRANSLATIONS[language];

  const loadInitialState = useCallback(async () => {
    const res = await fetch('/api/state');
    if (res.ok) {
      const snap = (await res.json()) as CompanyStateSnapshot;
      setState(snap);
    }
  }, []);

  useEffect(() => {
    void loadInitialState();

    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let disposed = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${proto}//${window.location.host}/ws`);

      socket.onopen = () => setWsConnected(true);
      socket.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      };

      socket.onmessage = (evt) => {
        const msg = JSON.parse(evt.data as string) as WsServerEvent;
        setState((prev) => {
          if (msg.type === 'snapshot') return msg.payload;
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
            return {
              ...prev,
              messages: [...prev.messages.slice(-119), msg.payload],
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

  const handleControl = async (patch: {
    paused?: boolean;
    speed?: 1 | 2 | 4;
    requireHumanBoardApproval?: boolean;
    autopilotEnabled?: boolean;
    language?: LanguageCode;
    currency?: CurrencyCode;
    reset?: boolean;
  }) => {
    const res = await fetch('/api/simulation/control', {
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
    await fetch('/api/directives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  };

  const handleDecideApproval = async (
    id: string,
    decision: 'approved' | 'rejected'
  ) => {
    await fetch(`/api/approvals/${id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
  };

  const handleSendAgentMessage = async (agentId: string, message: string) => {
    await fetch(`/api/agents/${agentId}/chat`, {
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
    await fetch('/api/settings/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  };

  const handleInspectProjectFile = async (slug: string, filename: string) => {
    const encodedPath = filename
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const res = await fetch(
      `/api/projects/${encodeURIComponent(slug)}/files/${encodedPath}`
    );
    if (res.ok) {
      const data = (await res.json()) as { filename: string; content: string };
      setInspectedProjectFile({
        slug,
        filename: data.filename,
        content: data.content,
      });
    }
  };

  const handleDeployDocker = async (slug: string) => {
    await fetch(`/api/projects/${encodeURIComponent(slug)}/deploy-docker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  };

  const handleStopDocker = async (slug: string) => {
    await fetch(`/api/projects/${encodeURIComponent(slug)}/stop-docker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
  };

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 font-mono text-sm text-cyan-400">
        {t.loadingTelemetry}
      </div>
    );
  }

  const selectedAgent = state.agents.find((a) => a.id === selectedAgentId) ?? null;
  const inspectedTask: WorkTask | null =
    state.tasks.find((t) => t.id === inspectedTaskId) ?? null;
  const liveAgentLogs: AgentWorkLogEntry[] = state.agents
    .flatMap((a) => a.logs ?? [])
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-18);

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <TopControlBar
        config={state.config}
        llmStatus={state.llmStatus}
        financials={state.financials}
        kpis={state.kpis}
        wsConnected={wsConnected}
        language={language}
        currency={currency}
        t={t}
        onChangeLanguage={handleToggleLanguage}
        onChangeCurrency={handleToggleCurrency}
        onControl={handleControl}
        onOpenDirectiveModal={() => setShowDirectiveModal(true)}
        onOpenLlmModal={() => setShowLlmModal(true)}
      />

      <main className="relative flex flex-1 flex-col lg:flex-row overflow-hidden">
        <div className="relative flex flex-1 overflow-hidden">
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

          {selectedAgent && (
            <AgentInspectorDrawer
              agent={selectedAgent}
              currentTask={
                state.tasks.find((tk) => tk.id === selectedAgent.currentTaskId) ??
                null
              }
              messages={state.messages}
              t={t}
              onClose={() => setSelectedAgentId(null)}
              onFocusLaptop3D={() => setLaptopFocusNonce((n) => n + 1)}
              onSendMessage={handleSendAgentMessage}
            />
          )}
        </div>

        <RightSidebar
          agents={state.agents}
          messages={state.messages}
          directives={state.directives}
          tasks={state.tasks}
          approvals={state.approvals}
          financials={state.financials}
          kpis={state.kpis}
          tickets={state.tickets}
          projects={state.projects ?? []}
          selectedAgentId={selectedAgentId}
          currency={currency}
          t={t}
          onSelectAgent={(id) => setSelectedAgentId(id)}
          onDecideApproval={handleDecideApproval}
          onInspectTask={(task) => setInspectedTaskId(task.id)}
          onInspectProjectFile={handleInspectProjectFile}
          onDeployDocker={handleDeployDocker}
          onStopDocker={handleStopDocker}
        />
      </main>

      {showDirectiveModal && (
        <DirectiveModal
          currency={currency}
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
          t={t}
          onClose={() => setInspectedTaskId(null)}
        />
      )}

      {inspectedProjectFile && (
        <ProjectFilePreviewModal
          file={inspectedProjectFile}
          onClose={() => setInspectedProjectFile(null)}
        />
      )}
    </div>
  );
}
export default App;
