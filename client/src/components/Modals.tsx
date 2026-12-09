import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  LanguageCode,
  LlmBrainMode,
  LlmConfigStatus,
  TaskPriority,
  WorkTask,
} from '../../../shared/types';
import { formatMoney, USD_TO_IDR_RATE, type CurrencyCode } from '../currency';
import { localizeTaskTitle, type UiTranslations } from '../i18n';
import { MarkdownRenderer } from './MarkdownRenderer';
import { VoiceMicButton } from './VoiceMicButton';

export function DirectiveModal({
  currency,
  language,
  t,
  onClose,
  onSubmit,
}: {
  currency: CurrencyCode;
  language: LanguageCode;
  t: UiTranslations;
  onClose: () => void;
  onSubmit: (data: {
    title: string;
    description: string;
    priority: TaskPriority;
    budgetUsd: number;
    createRealOutput: boolean;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('high');
  const [budgetInput, setBudgetInput] = useState(() =>
    currency === 'IDR' ? 9000 * USD_TO_IDR_RATE : 9000
  );
  const [createRealOutput, setCreateRealOutput] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [listeningVoice, setListeningVoice] = useState(false);
  const voiceDescBaseRef = useRef('');

  const resolvedBudgetUsd =
    currency === 'IDR'
      ? Math.max(100, Math.round(budgetInput / USD_TO_IDR_RATE))
      : Math.max(100, Math.round(budgetInput));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || title.trim(),
        priority,
        budgetUsd: resolvedBudgetUsd,
        createRealOutput,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-950 p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-sm font-bold text-white">
            {t.directiveModalTitle}
          </h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 rounded-md border border-cyan-500/25 bg-cyan-950/20 px-3 py-2 text-[11px] leading-relaxed text-cyan-200">
          {t.directiveExplain}
        </p>

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          <div>
            <label className="mb-1 block text-xs text-slate-300">
              {t.directiveTitleLabel}
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.directiveTitlePlaceholder}
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs text-slate-300">
                {t.directiveObjLabel}
              </label>
              <VoiceMicButton
                language={language}
                disabled={submitting}
                titleStart={t.voiceRecordStart}
                titleStop={t.voiceRecordStop}
                titleUnsupported={t.voiceUnsupported}
                popupAlign="right"
                className="h-6 px-2 text-[10px] gap-1"
                onListeningChange={(isOn) => {
                  setListeningVoice(isOn);
                  if (isOn) voiceDescBaseRef.current = description.trim();
                }}
                onTranscript={(spoken) => {
                  const base = voiceDescBaseRef.current;
                  setDescription(base ? `${base} ${spoken}` : spoken);
                }}
              />
            </div>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                listeningVoice ? t.voiceListening : t.directiveObjPlaceholder
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                {t.priorityLabel}
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-300">
                {t.budgetLabel} ({currency === 'IDR' ? 'Rp' : '$'})
              </label>
              <input
                type="number"
                min={currency === 'IDR' ? 1000000 : 500}
                step={currency === 'IDR' ? 1000000 : 500}
                value={budgetInput}
                onChange={(e) => setBudgetInput(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
              <p className="mt-1 font-mono text-[10px] text-emerald-400">
                {currency === 'IDR'
                  ? `Rp ${Math.max(0, budgetInput).toLocaleString('id-ID')} (≈ ${formatMoney(resolvedBudgetUsd, 'USD')})`
                  : `${formatMoney(resolvedBudgetUsd, 'USD')} (≈ ${formatMoney(resolvedBudgetUsd, 'IDR')})`}
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={createRealOutput}
              onChange={(e) => setCreateRealOutput(e.target.checked)}
              className="accent-emerald-500"
            />
            {t.createRealOutputLabel}
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-900 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? t.dispatching : t.dispatchBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface DetectedOllamaModel {
  name: string;
  sizeBytes: number;
  quantization: string;
  parameterSize: string;
}

export function LlmSettingsModal({
  status,
  t,
  onClose,
  onSave,
}: {
  status: LlmConfigStatus;
  t: UiTranslations;
  onClose: () => void;
  onSave: (data: {
    mode: LlmBrainMode;
    apiKey: string;
    baseUrl: string;
    model: string;
  }) => Promise<void>;
}) {
  const [mode, setMode] = useState<LlmBrainMode>(status.mode);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(status.providerUrl);
  const [model, setModel] = useState(status.model);
  const [saving, setSaving] = useState(false);
  const [ollamaProbe, setOllamaProbe] = useState<{
    checked: boolean;
    reachable: boolean;
    models: DetectedOllamaModel[];
  }>({ checked: false, reachable: false, models: [] });

  useEffect(() => {
    let active = true;
    void fetch('/api/settings/llm/models')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: { reachable: boolean; models: DetectedOllamaModel[] } | null
        ) => {
          if (!active || !data) return;
          setOllamaProbe({
            checked: true,
            reachable: data.reachable,
            models: data.models,
          });
        }
      )
      .catch(() => {
        if (active) {
          setOllamaProbe({ checked: true, reachable: false, models: [] });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleModeSwitch = (nextMode: LlmBrainMode) => {
    setMode(nextMode);
    if (nextMode === 'ollama_q4') {
      if (!baseUrl.includes('11434')) {
        setBaseUrl('http://localhost:11434/v1');
      }
      if (!model || model.startsWith('claude-') || model === 'gpt-4o-mini') {
        setModel('qwen2.5-coder:3b');
      }
    } else if (nextMode === 'claude_api') {
      if (!baseUrl.includes('anthropic.com')) {
        setBaseUrl('https://api.anthropic.com/v1');
      }
      if (!model || !model.startsWith('claude-')) {
        setModel('claude-sonnet-4-20250514');
      }
    } else if (nextMode === 'opencode_ai') {
      if (!baseUrl.includes('opencode.ai')) {
        setBaseUrl('https://opencode.ai/zen/v1');
      }
      if (
        !model ||
        model.startsWith('claude-') ||
        model === 'gpt-4o-mini' ||
        model.includes(':')
      ) {
        setModel('big-pickle');
      }
    } else if (nextMode === 'live_llm') {
      if (baseUrl.includes('11434') || baseUrl.includes('anthropic.com')) {
        setBaseUrl('https://api.openai.com/v1');
      }
      if (!model || model.startsWith('claude-') || model.includes(':')) {
        setModel('gpt-4o-mini');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ mode, apiKey, baseUrl, model });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-950 p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-sm font-bold text-white">{t.llmModalTitle}</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-slate-900 p-1">
          {(
            [
              { id: 'ollama_q4', label: t.modeOllama },
              { id: 'claude_api', label: t.modeClaude },
              { id: 'opencode_ai', label: t.modeOpencode },
              { id: 'live_llm', label: t.modeRemote },
              { id: 'offline_autopilot', label: t.modeOffline },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleModeSwitch(item.id)}
              className={`rounded-md py-1.5 px-1 text-[11px] font-semibold transition cursor-pointer ${
                mode === item.id
                  ? item.id === 'claude_api'
                    ? 'bg-amber-400 text-slate-950'
                    : item.id === 'opencode_ai'
                      ? 'bg-violet-400 text-slate-950'
                      : 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Claude Model Presets */}
        {mode === 'claude_api' && (
          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-amber-200">
              Anthropic Claude Models
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                'claude-sonnet-4-20250514',
                'claude-3-7-sonnet-latest',
                'claude-3-5-haiku-latest',
              ].map((cm) => (
                <button
                  key={cm}
                  type="button"
                  onClick={() => setModel(cm)}
                  className={`rounded border px-2 py-1 font-mono text-[10px] transition cursor-pointer ${
                    model === cm
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {cm}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* OpenCode Zen Model Presets */}
        {mode === 'opencode_ai' && (
          <div className="mt-3 rounded-lg border border-violet-500/30 bg-violet-950/20 p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-violet-200">
              OpenCode Zen Models
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['big-pickle', 'qwen3-coder', 'glm-4.6', 'kimi-k2.5'].map((om) => (
                <button
                  key={om}
                  type="button"
                  onClick={() => setModel(om)}
                  className={`rounded border px-2 py-1 font-mono text-[10px] transition cursor-pointer ${
                    model === om
                      ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {om}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Detected Ollama Models */}
        {mode === 'ollama_q4' && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900/80 p-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-300">
                {t.ollamaStatusLabel}
              </span>
              <span
                className={`font-mono ${
                  !ollamaProbe.checked
                    ? 'text-slate-400'
                    : ollamaProbe.reachable
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                }`}
              >
                {!ollamaProbe.checked
                  ? t.checkingOllama
                  : ollamaProbe.reachable
                    ? `${t.connectedLabel} (${ollamaProbe.models.length} ${t.modelsSuffix})`
                    : t.unreachableFallback}
              </span>
            </div>

            {ollamaProbe.models.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {ollamaProbe.models.map((m) => (
                  <button
                    key={m.name}
                    type="button"
                    onClick={() => setModel(m.name)}
                    className={`rounded border px-2 py-1 font-mono text-[10px] transition cursor-pointer ${
                      model === m.name
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {m.name} {m.quantization ? `(${m.quantization})` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <p className="mt-2.5 rounded-md border border-cyan-500/25 bg-cyan-950/20 px-3 py-2 text-[11px] leading-relaxed text-cyan-200">
          {t.directiveExplain}
        </p>

        <form onSubmit={handleSubmit} className="mt-3 space-y-3">
          {mode !== 'offline_autopilot' && (
            <>
              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  {t.endpointUrlLabel}
                </label>
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-300">
                  {t.modelNameLabel}
                </label>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="qwen2.5-coder:3b"
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </>
          )}

          {(mode === 'live_llm' ||
            mode === 'claude_api' ||
            mode === 'opencode_ai') && (
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                {t.apiKeyLabel}
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  mode === 'claude_api'
                    ? 'sk-ant-api03-...'
                    : mode === 'opencode_ai'
                      ? 'OPENCODE_API_KEY'
                      : 'sk-...'
                }
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
              {status.hasApiKey && (
                <p className="mt-1 text-[10px] text-emerald-400">
                  {t.keyStoredBadge}
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-900 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
            >
              {saving ? t.saving : t.saveBrainBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function TaskDeliverablesModal({
  task,
  language,
  t,
  onClose,
}: {
  task: WorkTask;
  language: LanguageCode;
  t: UiTranslations;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              {localizeTaskTitle(task.title, language)}
            </h2>
            <p className="font-mono text-[11px] uppercase text-cyan-400">
              {t.statusPrefix} {t.taskStatusLabels[task.status]} · {t.domainPrefix}{' '}
              {t.taskDomainLabels[task.domain]}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {task.deliverables.length === 0 ? (
            <p className="text-xs text-slate-400">{t.noDeliverables}</p>
          ) : (
            task.deliverables.map((art) => (
              <div
                key={art.id}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-4"
              >
                <div className="mb-2.5 flex items-center justify-between border-b border-slate-800/80 pb-2">
                  <span className="text-xs font-semibold text-cyan-300">
                    {art.title}
                  </span>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                    {t.deliverableKindLabels[art.kind] ?? art.kind}
                  </span>
                </div>
                <div className="rounded-lg bg-slate-950/90 p-3.5">
                  <MarkdownRenderer content={art.content} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function ProjectFilePreviewModal({
  file,
  onClose,
}: {
  file: { slug: string; filename: string; content: string };
  onClose: () => void;
}) {
  const isMarkdown = file.filename.toLowerCase().endsWith('.md');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="font-mono text-sm font-bold text-white">
              workspace_outputs/{file.slug}/{file.filename}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {isMarkdown ? (
            <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
              <MarkdownRenderer content={file.content} />
            </div>
          ) : (
            <pre className="whitespace-pre-wrap rounded bg-slate-900 p-4 font-mono text-[11px] text-slate-200 overflow-x-auto">
              {file.content}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

export function PullRequestDiffModal({
  info,
  onClose,
}: {
  info: { slug: string; branch: string; ref: string; diff: string };
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-purple-500/40 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="font-mono text-sm font-bold text-white">
              PR {info.branch} · {info.slug} ({info.ref})
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <pre className="whitespace-pre-wrap rounded bg-slate-900 p-4 font-mono text-[11px] text-slate-200 overflow-x-auto">
            {info.diff}
          </pre>
        </div>
      </div>
    </div>
  );
}

export function ContainerLogsModal({
  info,
  onRefresh,
  onClose,
}: {
  info: {
    slug: string;
    containerName: string;
    logs: string;
    cpu?: string;
    memory?: string;
    netIo?: string;
  };
  onRefresh: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-sky-500/40 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="font-mono text-sm font-bold text-sky-300">
              docker logs {info.containerName}
            </h2>
            {info.cpu && (
              <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                CPU: {info.cpu} · RAM: {info.memory} · Net: {info.netIo}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onRefresh}
              className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-mono text-[11px] text-sky-200 hover:bg-sky-500/25 cursor-pointer"
            >
              Refresh
            </button>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <pre className="whitespace-pre-wrap rounded bg-slate-900 p-4 font-mono text-[11px] text-emerald-200 overflow-x-auto">
            {info.logs}
          </pre>
        </div>
      </div>
    </div>
  );
}

export function BuildStreamModal({
  project,
  onClose,
}: {
  project: {
    slug: string;
    title: string;
    stage: string;
    codegenStatus?: string;
    deploymentStatus?: string;
    lines: string[];
  };
  onClose: () => void;
}) {
  const isActive =
    project.codegenStatus === 'generating' ||
    project.deploymentStatus === 'deploying';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-emerald-500/40 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isActive ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'
              }`}
            />
            <div>
              <h2 className="font-mono text-sm font-bold text-white">
                LIVE BUILD STREAM · {project.slug}
              </h2>
              <p className="text-[11px] text-slate-400">
                {project.title} · Stage: {project.stage}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto bg-[#040914] p-4 font-mono text-[11px] space-y-1">
          {project.lines.length === 0 ? (
            <p className="text-slate-500">
              Waiting for build, verification, or docker build events...
            </p>
          ) : (
            project.lines.map((line, idx) => (
              <div
                key={idx}
                className={
                  line.includes('ERROR') || line.includes('FAIL')
                    ? 'text-rose-300'
                    : line.includes('[docker_build]')
                      ? 'text-sky-300'
                      : line.includes('[git_pr]')
                        ? 'text-purple-300'
                        : 'text-emerald-300'
                }
              >
                {line}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function AuthLoginModal({
  clientPortalEnabled,
  t,
  onLogin,
}: {
  clientPortalEnabled: boolean;
  t: UiTranslations;
  onLogin: (token: string) => Promise<string | null>;
}) {
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim() || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const err = await onLogin(token.trim());
      if (err) setErrorMsg(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-cyan-500/30 bg-slate-900/95 p-6 shadow-2xl space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-white">{t.loginTitle}</h2>
          <p className="mt-1 text-xs text-slate-400">{t.loginSubtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2 font-mono text-[10px]">
          <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-cyan-200">
            {t.roleBoardAdmin} · Full Control
          </span>
          {clientPortalEnabled && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-amber-200">
              {t.roleClientPortal} · Read-Only
            </span>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            {t.loginTokenLabel}
          </label>
          <input
            type="password"
            required
            autoFocus
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="AVC_BOARD_TOKEN / AVC_CLIENT_TOKEN"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !token.trim()}
          className="w-full rounded-lg bg-cyan-500 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 transition cursor-pointer"
        >
          {submitting ? '...' : t.loginBtn}
        </button>
      </form>
    </div>
  );
}
