import {
  Activity,
  Bot,
  Cpu,
  DollarSign,
  Languages,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  CompanyKpis,
  FinancialSnapshot,
  LanguageCode,
  LlmConfigStatus,
  SimulationConfig,
} from '../../../shared/types';
import { formatMoney, type CurrencyCode } from '../currency';
import type { UiTranslations } from '../i18n';

interface TopControlBarProps {
  config: SimulationConfig;
  llmStatus: LlmConfigStatus;
  financials: FinancialSnapshot;
  kpis: CompanyKpis;
  wsConnected: boolean;
  language: LanguageCode;
  currency: CurrencyCode;
  t: UiTranslations;
  onChangeLanguage: (lang: LanguageCode) => void;
  onChangeCurrency: (curr: CurrencyCode) => void;
  onControl: (patch: {
    paused?: boolean;
    speed?: 1 | 2 | 4;
    requireHumanBoardApproval?: boolean;
    autopilotEnabled?: boolean;
    reset?: boolean;
  }) => void;
  onOpenDirectiveModal: () => void;
  onOpenLlmModal: () => void;
}

export function TopControlBar({
  config,
  llmStatus,
  financials,
  kpis,
  wsConnected,
  language,
  currency,
  t,
  onChangeLanguage,
  onChangeCurrency,
  onControl,
  onOpenDirectiveModal,
  onOpenLlmModal,
}: TopControlBarProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-4 py-2.5">
      {/* Left Brand + Connection */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 shadow-lg shadow-cyan-500/20">
          <Bot className="h-5 w-5 text-white" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-bold tracking-wide text-white">
              {t.appTitle}
            </h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                wsConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-red-500/15 text-red-300 border border-red-500/30'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-red-400'
                }`}
              />
              {wsConnected ? t.cctvLive : t.reconnecting}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">{t.appSubtitle}</p>
        </div>
      </div>

      {/* Center Live Executive Metrics */}
      <div className="hidden lg:flex items-center gap-2.5">
        <div
          className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-xs cursor-help"
          title={`${t.cashHint} (${formatMoney(financials.cashBalanceUsd, currency)})`}
        >
          <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
          <span className="text-slate-400">{t.cash}</span>
          <span className="font-mono font-semibold text-emerald-300">
            {formatMoney(financials.cashBalanceUsd, currency, true)}
          </span>
        </div>
        <div
          className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-xs cursor-help"
          title={`${t.mrrHint} (${formatMoney(financials.monthlyRevenueUsd, currency)})`}
        >
          <TrendingUp className="h-3.5 w-3.5 text-cyan-400" />
          <span className="text-slate-400">{t.mrr}</span>
          <span className="font-mono font-semibold text-cyan-300">
            {formatMoney(financials.monthlyRevenueUsd, currency, true)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-xs">
          <Activity className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-slate-400">{t.efficiency}</span>
          <span className="font-mono font-semibold text-amber-300">
            {kpis.overallEfficiencyPct}%
          </span>
        </div>
      </div>

      {/* Right Simulation & Action Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Currency IDR / USD Toggle */}
        <div
          className="flex items-center rounded-md border border-slate-700 bg-slate-900 p-0.5"
          title="Currency: IDR (Rp) / USD ($)"
        >
          {(['IDR', 'USD'] as const).map((curr) => (
            <button
              key={curr}
              onClick={() => onChangeCurrency(curr)}
              className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                currency === curr
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {curr}
            </button>
          ))}
        </div>

        {/* Language EN / ID Toggle */}
        <div
          className="flex items-center rounded-md border border-slate-700 bg-slate-900 p-0.5"
          title="Switch Language / Ganti Bahasa"
        >
          <Languages className="mx-1.5 h-3.5 w-3.5 text-slate-400" />
          {(['en', 'id'] as const).map((lang) => (
            <button
              key={lang}
              onClick={() => onChangeLanguage(lang)}
              className={`rounded px-2 py-1 font-mono text-[11px] font-semibold uppercase transition cursor-pointer ${
                language === lang
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>

        {/* Play / Pause */}
        <button
          onClick={() => onControl({ paused: !config.paused })}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
            config.paused
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
              : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600'
          }`}
        >
          {config.paused ? (
            <>
              <Play className="h-3.5 w-3.5" /> {t.resume}
            </>
          ) : (
            <>
              <Pause className="h-3.5 w-3.5" /> {t.pause}
            </>
          )}
        </button>

        {/* Speed Selector */}
        <div className="flex items-center rounded-md border border-slate-700 bg-slate-900 p-0.5">
          {([1, 2, 4] as const).map((spd) => (
            <button
              key={spd}
              onClick={() => onControl({ speed: spd })}
              className={`rounded px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                config.speed === spd
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>

        {/* Real vs Dev Visualization Mode Toggle */}
        <button
          onClick={() =>
            onControl({ autopilotEnabled: !config.autopilotEnabled })
          }
          className={`hidden md:inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-mono text-[11px] font-medium transition cursor-pointer ${
            config.autopilotEnabled
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
              : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
          }`}
          title="Real Mode: tasks only come from Board Directives. Dev Sim: auto-generates sample visualization tasks."
        >
          {config.autopilotEnabled ? t.simModeDev : t.simModeReal}
        </button>

        {/* Approval Gate Toggle */}
        <button
          onClick={() =>
            onControl({
              requireHumanBoardApproval: !config.requireHumanBoardApproval,
            })
          }
          className={`hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
            config.requireHumanBoardApproval
              ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
              : 'border-slate-700 bg-slate-900 text-slate-400'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {t.gateLabel}{' '}
          {config.requireHumanBoardApproval ? t.gateBoard : t.gateAuto}
        </button>

        {/* AI Brain Config */}
        <button
          onClick={onOpenLlmModal}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
            llmStatus.mode === 'ollama_q4'
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
              : llmStatus.mode === 'claude_api'
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : llmStatus.mode === 'live_llm'
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
          }`}
          title={`AI Brain: ${llmStatus.mode} (${llmStatus.model})`}
        >
          <Cpu className="h-3.5 w-3.5" />
          {llmStatus.mode === 'ollama_q4'
            ? `Ollama Q4 · ${llmStatus.model}`
            : llmStatus.mode === 'claude_api'
              ? `Claude · ${llmStatus.model}`
              : llmStatus.mode === 'live_llm'
                ? t.liveLlm
                : t.offlineRules}
        </button>

        {/* Issue Directive */}
        <button
          onClick={onOpenDirectiveModal}
          className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-sm shadow-cyan-500/30 hover:bg-cyan-400 transition cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          {t.directiveBtn}
        </button>

        {/* Reset Company */}
        <button
          onClick={() => onControl({ reset: true })}
          className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-red-500/50 hover:text-red-300 transition cursor-pointer"
          title={t.resetTooltip}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
