import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  LlmBrainMode,
  LlmConfigStatus,
  TaskPriority,
  WorkTask,
} from '../../../shared/types';
import type { UiTranslations } from '../i18n';

export function DirectiveModal({
  t,
  onClose,
  onSubmit,
}: {
  t: UiTranslations;
  onClose: () => void;
  onSubmit: (data: {
    title: string;
    description: string;
    priority: TaskPriority;
    budgetUsd: number;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('high');
  const [budgetUsd, setBudgetUsd] = useState(9000);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || title.trim(),
        priority,
        budgetUsd,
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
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
            <label className="mb-1 block text-xs text-slate-300">
              {t.directiveObjLabel}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.directiveObjPlaceholder}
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
                {t.budgetLabel}
              </label>
              <input
                type="number"
                min={500}
                step={500}
                value={budgetUsd}
                onChange={(e) => setBudgetUsd(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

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
      if (!model || model === 'gpt-4o-mini') {
        setModel('qwen2.5-coder:3b');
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
        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-slate-900 p-1">
          {(
            [
              { id: 'ollama_q4', label: t.modeOllama },
              { id: 'live_llm', label: t.modeRemote },
              { id: 'offline_autopilot', label: t.modeOffline },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleModeSwitch(item.id)}
              className={`rounded-md py-1.5 text-xs font-semibold transition cursor-pointer ${
                mode === item.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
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

          {mode === 'live_llm' && (
            <div>
              <label className="mb-1 block text-xs text-slate-300">
                {t.apiKeyLabel}
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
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
  t,
  onClose,
}: {
  task: WorkTask;
  t: UiTranslations;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">{task.title}</h2>
            <p className="font-mono text-[11px] uppercase text-cyan-400">
              {t.statusPrefix} {task.status.replace('_', ' ')} · {t.domainPrefix}{' '}
              {task.domain}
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
                className="rounded-lg border border-slate-800 bg-slate-900/80 p-3.5"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-cyan-300">
                    {art.title}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-slate-400">
                    {art.kind}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap rounded bg-slate-950 p-3 font-mono text-[11px] text-slate-200 overflow-x-auto">
                  {art.content}
                </pre>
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
          <pre className="whitespace-pre-wrap rounded bg-slate-900 p-4 font-mono text-[11px] text-slate-200 overflow-x-auto">
            {file.content}
          </pre>
        </div>
      </div>
    </div>
  );
}
