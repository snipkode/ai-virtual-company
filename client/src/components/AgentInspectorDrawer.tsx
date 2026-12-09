import { Eye, Laptop, MessageSquare, Send, Terminal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AgentLogKind,
  AgentMessage,
  AgentRuntimeState,
  LanguageCode,
  WorkTask,
} from '../../../shared/types';
import { formatAgentLabel } from '../../../shared/roster';
import type { UiTranslations } from '../i18n';
import { AgentAvatarFace } from './AgentAvatarFace';
import { StreamingText, useLiveTypingIds } from './StreamingText';
import { VoiceMicButton } from './VoiceMicButton';

interface AgentInspectorDrawerProps {
  agent: AgentRuntimeState;
  currentTask: WorkTask | null;
  messages: AgentMessage[];
  language: LanguageCode;
  isClientPortal?: boolean;
  t: UiTranslations;
  onClose: () => void;
  onFocusLaptop3D: () => void;
  onSendMessage: (agentId: string, text: string) => Promise<void>;
}

const LOG_KIND_BADGES: Record<AgentLogKind, string> = {
  movement: 'text-sky-300 bg-sky-500/15',
  work: 'text-emerald-300 bg-emerald-500/15',
  review: 'text-purple-300 bg-purple-500/15',
  qa: 'text-lime-300 bg-lime-500/15',
  security: 'text-rose-300 bg-rose-500/15',
  deploy: 'text-amber-300 bg-amber-500/15',
  llm: 'text-cyan-300 bg-cyan-500/15',
  comms: 'text-indigo-300 bg-indigo-500/15',
};

export function AgentInspectorDrawer({
  agent,
  currentTask,
  messages,
  language,
  isClientPortal = false,
  t,
  onClose,
  onFocusLaptop3D,
  onSendMessage,
}: AgentInspectorDrawerProps) {
  const [activeTab, setActiveTab] = useState<'screen' | 'logs' | 'chat'>('screen');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listeningVoice, setListeningVoice] = useState(false);
  const voiceBaseRef = useRef('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const { isLive, markComplete } = useLiveTypingIds(messages);

  const directHistory = messages
    .filter(
      (m) =>
        m.channel === 'direct' &&
        (m.fromAgentId === agent.id || m.toAgentId === agent.id)
    )
    .slice(-16);

  useEffect(() => {
    if (activeTab === 'chat' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [activeTab, directHistory.length]);

  const agentLogs = (agent.logs ?? []).slice().reverse();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput('');
    setSending(true);
    try {
      await onSendMessage(agent.id, text);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="absolute bottom-14 left-2.5 z-40 w-[340px] sm:w-[375px] max-w-[calc(100%-20px)] rounded-2xl border border-white/15 bg-slate-950/85 p-3.5 shadow-2xl backdrop-blur-xl">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2.5">
          <AgentAvatarFace agent={agent} size={42} />
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white">{formatAgentLabel(agent)}</h3>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                {agent.gender === 'female' ? '♀' : '♂'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {agent.department.toUpperCase()} ·{' '}
              {(agent.appearance?.outfitStyle ?? 'executive_suit').replace('_', ' ')}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Telemetry */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center font-mono text-[11px]">
        <div className="rounded bg-slate-900 p-1.5">
          <div className="text-[10px] text-slate-400">{t.stateLabel}</div>
          <div className="font-semibold uppercase text-cyan-300">{agent.activity}</div>
        </div>
        <div className="rounded bg-slate-900 p-1.5">
          <div className="text-[10px] text-slate-400">{t.energyLabel}</div>
          <div className="font-semibold text-emerald-300">{Math.round(agent.energy)}%</div>
        </div>
        <div className="rounded bg-slate-900 p-1.5">
          <div className="text-[10px] text-slate-400">{t.doneLabel}</div>
          <div className="font-semibold text-amber-300">{agent.tasksCompleted}</div>
        </div>
      </div>

      {/* Current Focus + Task Progress Bar */}
      <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/60 px-2.5 py-1.5 text-[11px] text-slate-300">
        <div>
          <span className="font-semibold text-slate-400">{t.currentFocus} </span>
          {agent.statusNote}
        </div>
        {currentTask && (
          <div className="mt-1.5">
            <div className="flex justify-between font-mono text-[10px] text-cyan-300">
              <span className="truncate max-w-[260px]">{currentTask.title}</span>
              <span>{Math.round(currentTask.progress)}%</span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${Math.round(currentTask.progress)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Sub-Tabs: Virtual Laptop Screen vs Live Logs vs Direct Chat */}
      <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
        <button
          type="button"
          onClick={() => setActiveTab('screen')}
          className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10px] font-semibold transition cursor-pointer ${
            activeTab === 'screen'
              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Laptop className="h-3.5 w-3.5" />
          {t.tabLaptopScreen}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10px] font-semibold transition cursor-pointer ${
            activeTab === 'logs'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          {t.tabWorkLogs} ({agentLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10px] font-semibold transition cursor-pointer ${
            activeTab === 'chat'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          {t.tabDirectChat}
        </button>
      </div>

      {/* Tab Body: Virtual Laptop Screen */}
      {activeTab === 'screen' ? (
        <div className="mt-2">
          <div className="rounded-lg border-2 border-slate-700 bg-slate-950 shadow-inner overflow-hidden">
            {/* Laptop Bezel Camera Dot + Titlebar */}
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="ml-1 font-mono text-[10px] text-slate-300">
                  {agent.id}@avc-laptop:~
                </span>
              </div>
              <button
                type="button"
                onClick={onFocusLaptop3D}
                className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-cyan-300 hover:bg-cyan-500/25 cursor-pointer"
              >
                <Eye className="h-2.5 w-2.5" />
                {t.focusLaptop3dBtn}
              </button>
            </div>

            {/* Virtual IDE / Terminal Viewport */}
            <div className="h-44 overflow-y-auto bg-[#050b16] p-2.5 font-mono text-[10px] leading-relaxed text-slate-200">
              <div className="flex items-center justify-between text-[9px] text-slate-400 border-b border-slate-800/80 pb-1 mb-1.5">
                <span>
                  WORKSPACE: <span className="text-cyan-300">{agent.department}/workspace</span>
                </span>
                <span className="uppercase text-emerald-400">● {agent.activity}</span>
              </div>

              {currentTask ? (
                <div className="mb-2 rounded border border-slate-800 bg-slate-900/60 p-1.5">
                  <div className="text-sky-300 font-semibold truncate">
                    # {currentTask.title}
                  </div>
                  <div className="text-[9px] text-slate-400 truncate mt-0.5">
                    {currentTask.deliverables.length > 0
                      ? currentTask.deliverables[
                          currentTask.deliverables.length - 1
                        ].content.slice(0, 140)
                      : currentTask.description}
                  </div>
                </div>
              ) : (
                <div className="mb-2 text-[9px] text-slate-500">
                  // {t.laptopStandbyHint}
                </div>
              )}

              <div className="space-y-1 text-[10px]">
                <div className="text-cyan-400">
                  $ avc-worker --agent={agent.id} --focus=&quot;{agent.statusNote}&quot;
                </div>
                {agentLogs.slice(0, 4).map((entry) => (
                  <div key={entry.id} className="text-emerald-300/90 break-words">
                    <span className="text-slate-500">[{entry.kind}]</span> {entry.message}
                  </div>
                ))}
                <div className="text-cyan-300 flex items-center gap-1 pt-0.5">
                  <span>&gt;</span>
                  <span className="inline-block h-3 w-1.5 bg-cyan-400 animate-pulse" />
                </div>
              </div>
            </div>
          </div>
          {/* Stylized Laptop Hinge Lip */}
          <div className="mx-auto h-1.5 w-24 rounded-b-md bg-slate-700/90" />
        </div>
      ) : activeTab === 'logs' ? (
        <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900/75 p-2 font-mono text-[10px]">
          {agentLogs.length === 0 ? (
            <p className="font-sans text-[11px] text-slate-500">{t.noWorkLogs}</p>
          ) : (
            agentLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-start gap-1.5 rounded bg-slate-950/70 px-2 py-1"
              >
                <span className="shrink-0 text-slate-500">
                  {new Date(log.timestamp).toLocaleTimeString([], {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                <span
                  className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-bold uppercase ${
                    LOG_KIND_BADGES[log.kind] ?? 'text-slate-300 bg-slate-800'
                  }`}
                >
                  {log.kind}
                </span>
                <span className="text-slate-200 leading-snug">{log.message}</span>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          <div
            ref={chatScrollRef}
            className="mt-2 max-h-48 space-y-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/75 p-2.5"
          >
            {directHistory.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-slate-500">
                {t.chatEmptyHint}
              </p>
            ) : (
              directHistory.map((m) => {
                const isUser = m.fromAgentId === 'board_user';
                return (
                  <div
                    key={m.id}
                    className={`flex items-end gap-1.5 ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {!isUser && (
                      <div className="shrink-0 mb-0.5">
                        <AgentAvatarFace agent={agent} size={22} />
                      </div>
                    )}
                    <div
                      className={`max-w-[82%] px-3 py-1.5 text-[11px] leading-relaxed shadow-sm ${
                        isUser
                          ? 'rounded-2xl rounded-br-sm bg-gradient-to-br from-cyan-500 to-sky-500 font-medium text-slate-950'
                          : 'rounded-2xl rounded-bl-sm border border-slate-700/70 bg-slate-800/95 text-slate-100'
                      }`}
                    >
                      {isUser ? (
                        m.content
                      ) : (
                        <StreamingText
                          text={m.content}
                          animate={isLive(m.id)}
                          onComplete={() => markComplete(m.id)}
                        />
                      )}
                      <div
                        className={`mt-0.5 text-[9px] ${
                          isUser ? 'text-slate-900/70 text-right' : 'text-slate-400'
                        }`}
                      >
                        {new Date(m.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {!isClientPortal && (
            <form onSubmit={handleSubmit} className="mt-2 flex items-center gap-1.5">
              <VoiceMicButton
                language={language}
                disabled={sending}
                titleStart={t.voiceRecordStart}
                titleStop={t.voiceRecordStop}
                titleUnsupported={t.voiceUnsupported}
                className="h-8 w-8 shrink-0 rounded-full"
                onListeningChange={(isOn) => {
                  setListeningVoice(isOn);
                  if (isOn) voiceBaseRef.current = input.trim();
                }}
                onTranscript={(spoken) => {
                  const base = voiceBaseRef.current;
                  setInput(base ? `${base} ${spoken}` : spoken);
                }}
              />
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  listeningVoice
                    ? t.voiceListening
                    : `${t.messagePlaceholder} ${formatAgentLabel(agent)}...`
                }
                className="flex-1 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-45 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
