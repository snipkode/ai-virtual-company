import { Send, X } from 'lucide-react';
import { useState } from 'react';
import type { AgentMessage, AgentRuntimeState } from '../../../shared/types';
import type { UiTranslations } from '../i18n';
import { AgentAvatarFace } from './AgentAvatarFace';

interface AgentInspectorDrawerProps {
  agent: AgentRuntimeState;
  messages: AgentMessage[];
  t: UiTranslations;
  onClose: () => void;
  onSendMessage: (agentId: string, text: string) => Promise<void>;
}

export function AgentInspectorDrawer({
  agent,
  messages,
  t,
  onClose,
  onSendMessage,
}: AgentInspectorDrawerProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const directHistory = messages
    .filter(
      (m) =>
        m.channel === 'direct' &&
        (m.fromAgentId === agent.id || m.toAgentId === agent.id)
    )
    .slice(-8);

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
    <div className="absolute bottom-16 left-3 z-40 w-[340px] rounded-xl border border-cyan-500/40 bg-slate-950/95 p-3.5 shadow-2xl backdrop-blur-lg">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2.5">
          <AgentAvatarFace agent={agent} size={40} />
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white">{agent.title}</h3>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                {agent.gender === 'female' ? '♀' : '♂'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {agent.name} · {agent.department.toUpperCase()} ·{' '}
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

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold text-slate-400">{t.currentFocus} </span>
        {agent.statusNote}
      </div>

      {/* Direct Chat Log */}
      <div className="mt-2.5 max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900/70 p-2">
        {directHistory.length === 0 ? (
          <p className="text-[11px] text-slate-500">{t.chatEmptyHint}</p>
        ) : (
          directHistory.map((m) => (
            <div
              key={m.id}
              className={`rounded px-2 py-1 text-[11px] ${
                m.fromAgentId === 'board_user'
                  ? 'ml-4 bg-cyan-500/20 text-cyan-100'
                  : 'mr-4 bg-slate-800 text-slate-200'
              }`}
            >
              {m.content}
            </div>
          ))
        )}
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="mt-2 flex gap-1.5">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`${t.messagePlaceholder} ${agent.title}...`}
          className="flex-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center justify-center rounded-md bg-cyan-500 px-2.5 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
