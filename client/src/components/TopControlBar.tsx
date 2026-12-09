import {
  Activity,
  Bot,
  ChevronUp,
  Cpu,
  DollarSign,
  Languages,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { useState } from 'react';
import type {
  CompanyKpis,
  FinancialSnapshot,
  LanguageCode,
  LlmConfigStatus,
  PortalRole,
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
  sidebarHidden: boolean;
  isFullscreen: boolean;
  activeRole: PortalRole;
  authRequired: boolean;
  t: UiTranslations;
  onChangeLanguage: (lang: LanguageCode) => void;
  onChangeCurrency: (curr: CurrencyCode) => void;
  onControl: (patch: {
    paused?: boolean;
    halted?: boolean;
    speed?: 1 | 2 | 4;
    requireHumanBoardApproval?: boolean;
    autopilotEnabled?: boolean;
    reset?: boolean;
  }) => void;
  onToggleRolePreview: () => void;
  onLogout: () => void;
  onOpenDirectiveModal: () => void;
  onOpenLlmModal: () => void;
  onToggleSidebar: () => void;
  onHideTopBar: () => void;
  onToggleFullscreen: () => void;
  player?: {
    level: number;
    xpProgressPct: number;
    rank: string;
    title: string;
  } | null;
  onOpenRpg?: () => void;
}

export function TopControlBar({
  config,
  llmStatus,
  financials,
  kpis,
  wsConnected,
  language,
  currency,
  sidebarHidden,
  isFullscreen,
  activeRole,
  authRequired,
  t,
  onChangeLanguage,
  onChangeCurrency,
  onControl,
  onToggleRolePreview,
  onLogout,
  onOpenDirectiveModal,
  onOpenLlmModal,
  onToggleSidebar,
  onHideTopBar,
  onToggleFullscreen,
  player,
  onOpenRpg,
}: TopControlBarProps) {
  const [showMoreControls, setShowMoreControls] = useState(false);

  return (
    <header className="relative border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
      <div className="neon-top-line absolute inset-x-0 top-0 h-[2px]" aria-hidden="true" />
      {/* Compact Apple-style Single-Row Toolbar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Left Brand + Connection + Tablet/Desktop Metrics Pill */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-indigo-600 shadow-md shadow-fuchsia-500/30">
            <Bot className="h-4 w-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-xs font-semibold tracking-tight text-white">
                {t.appTitle}
              </h1>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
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
                <span className="hidden sm:inline">
                  {wsConnected ? t.cctvLive : t.reconnecting}
                </span>
              </span>
            </div>
            <div className="hidden items-center gap-1.5 xl:flex">
              <p className="min-w-0 truncate text-[10px] text-slate-400">{t.appSubtitle}</p>
              {player && (
                <button
                  type="button"
                  onClick={onOpenRpg}
                  title={`${player.title} — Lv.${player.level}`}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-px font-mono text-[9px] font-bold text-fuchsia-200 transition hover:bg-fuchsia-500/25 active:scale-95"
                >
                  Lv.{player.level} · {player.rank} · {player.xpProgressPct}% XP
                </button>
              )}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px]">
            <div
              className="flex items-center gap-1 cursor-help"
              title={`${t.cashHint} (${formatMoney(financials.cashBalanceUsd, currency)})`}
            >
              <DollarSign className="h-3 w-3 text-emerald-400" />
              <span className="font-mono font-semibold text-emerald-300">
                {formatMoney(financials.cashBalanceUsd, currency, true)}
              </span>
            </div>
            <span className="text-white/15">|</span>
            <div
              className="flex items-center gap-1 cursor-help"
              title={`${t.mrrHint} (${formatMoney(financials.monthlyRevenueUsd, currency)})`}
            >
              <TrendingUp className="h-3 w-3 text-cyan-400" />
              <span className="font-mono font-semibold text-cyan-300">
                {formatMoney(financials.monthlyRevenueUsd, currency, true)}
              </span>
            </div>
            <span className="hidden lg:inline text-white/15">|</span>
            <div className="hidden lg:flex items-center gap-1">
              <Activity className="h-3 w-3 text-amber-400" />
              <span className="font-mono font-semibold text-amber-300">
                {kpis.overallEfficiencyPct}%
              </span>
            </div>
          </div>
        </div>

        {/* Right Compact Frosted Pill Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Active Role / Client Portal Switcher */}
          <button
            type="button"
            onClick={authRequired ? onLogout : onToggleRolePreview}
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 font-mono text-[10px] font-semibold transition active:scale-95 cursor-pointer ${
              activeRole === 'client_viewer'
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
            }`}
            title={authRequired ? t.logoutBtn : 'Switch Board Admin / Client Portal preview'}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {activeRole === 'client_viewer' ? t.roleClientPortal : t.roleBoardAdmin}
            </span>
          </button>

          {activeRole === 'board_admin' && (
            <>
              {/* Unified Play/Pause + Speed Segmented Pill */}
              <div className="flex items-center rounded-xl border border-white/10 bg-white/[0.05] p-0.5">
            <button
              onClick={() => onControl({ paused: !config.paused })}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
                config.paused
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
              title={config.paused ? t.resume : t.pause}
            >
              {config.paused ? (
                <Play className="h-3 w-3" />
              ) : (
                <Pause className="h-3 w-3" />
              )}
              <span className="hidden lg:inline">
                {config.paused ? t.resume : t.pause}
              </span>
            </button>
            <div className="mx-0.5 h-3.5 w-px bg-white/10" />
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                onClick={() => onControl({ speed: spd })}
                className={`rounded-lg px-1.5 py-1 font-mono text-[10px] font-semibold transition active:scale-95 cursor-pointer ${
                  config.speed === spd
                    ? 'bg-cyan-400 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            onClick={() => onControl({ halted: !config.halted })}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
              config.halted
                ? 'border-rose-400/50 bg-rose-500/25 text-rose-100'
                : 'border-white/10 bg-white/[0.05] text-slate-200 hover:bg-rose-500/15 hover:text-rose-200'
            }`}
            title={config.halted ? t.resumeWork : t.haltWork}
          >
            <Square className={`h-3 w-3 ${config.halted ? 'fill-current' : ''}`} />
            <span className="hidden lg:inline">
              {config.halted ? t.resumeWork : t.haltWork}
            </span>
          </button>

          {/* AI Brain Config Pill */}
          <button
            onClick={onOpenLlmModal}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1.5 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
              llmStatus.mode === 'ollama_q4'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                : llmStatus.mode === 'claude_api'
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                  : llmStatus.mode === 'opencode_ai'
                    ? 'border-violet-400/40 bg-violet-500/15 text-violet-300'
                    : llmStatus.mode === 'live_llm'
                      ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300'
                      : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
            }`}
            title={`AI Brain: ${llmStatus.mode} (${llmStatus.model})`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span className="hidden lg:inline max-w-[140px] truncate">
              {llmStatus.mode === 'ollama_q4'
                ? `Ollama · ${llmStatus.model}`
                : llmStatus.mode === 'claude_api'
                  ? `Claude · ${llmStatus.model}`
                  : llmStatus.mode === 'opencode_ai'
                    ? `OpenCode · ${llmStatus.model}`
                    : llmStatus.mode === 'live_llm'
                      ? t.liveLlm
                      : t.offlineRules}
            </span>
          </button>

          {/* Primary Action: Issue Directive */}
          <button
            onClick={onOpenDirectiveModal}
            className="inline-flex items-center gap-1 rounded-xl bg-cyan-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 shadow-sm shadow-cyan-500/30 hover:bg-cyan-300 transition active:scale-95 cursor-pointer"
            title={t.directiveBtn}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.directiveBtn}</span>
          </button>
            </>
          )}

          {/* Secondary Settings Toggle */}
          <button
            onClick={() => setShowMoreControls((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
              showMoreControls
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10'
            }`}
            title={t.controlsBtn}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t.controlsBtn}</span>
          </button>

          {/* Window / Panel / Fullscreen Capsule */}
          <div className="flex items-center rounded-xl border border-white/10 bg-white/[0.05] p-0.5">
            <button
              onClick={onToggleSidebar}
              className={`rounded-lg p-1.5 transition active:scale-95 cursor-pointer ${
                sidebarHidden
                  ? 'bg-cyan-500/25 text-cyan-200'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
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
              onClick={onHideTopBar}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition active:scale-95 cursor-pointer"
              title={t.hideTopBar}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onToggleFullscreen}
              className={`rounded-lg p-1.5 transition active:scale-95 cursor-pointer ${
                isFullscreen
                  ? 'bg-emerald-500/25 text-emerald-200'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
              title={isFullscreen ? t.exitFullscreen : t.enterFullscreen}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Apple Frosted Secondary Control Strip */}
      {showMoreControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-900/65 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Compact Metrics visible on small mobile when hidden in top row */}
            <div className="flex md:hidden items-center gap-1.5 rounded-lg border border-white/10 bg-slate-950/70 px-2 py-0.5 font-mono text-[10px]">
              <span className="text-emerald-300">
                {formatMoney(financials.cashBalanceUsd, currency, true)}
              </span>
              <span className="text-white/20">·</span>
              <span className="text-cyan-300">
                {formatMoney(financials.monthlyRevenueUsd, currency, true)}
              </span>
              <span className="text-white/20">·</span>
              <span className="text-amber-300">{kpis.overallEfficiencyPct}%</span>
            </div>

            {/* Currency */}
            <div className="flex items-center rounded-lg border border-white/10 bg-slate-950/70 p-0.5">
              {(['IDR', 'USD'] as const).map((curr) => (
                <button
                  key={curr}
                  onClick={() => onChangeCurrency(curr)}
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition cursor-pointer ${
                    currency === curr
                      ? 'bg-emerald-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {curr}
                </button>
              ))}
            </div>

            {/* Language */}
            <div className="flex items-center rounded-lg border border-white/10 bg-slate-950/70 p-0.5">
              <Languages className="mx-1 h-3 w-3 text-slate-400" />
              {(['en', 'id'] as const).map((lang) => (
                <button
                  key={lang}
                  onClick={() => onChangeLanguage(lang)}
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase transition cursor-pointer ${
                    language === lang
                      ? 'bg-cyan-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>

            {activeRole === 'board_admin' && (
              <>
                {/* Real vs Dev Mode */}
                <button
                  onClick={() =>
                    onControl({ autopilotEnabled: !config.autopilotEnabled })
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-medium transition cursor-pointer ${
                    config.autopilotEnabled
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                      : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  {config.autopilotEnabled ? t.simModeDev : t.simModeReal}
                </button>

                {/* Approval Gate */}
                <button
                  onClick={() =>
                    onControl({
                      requireHumanBoardApproval: !config.requireHumanBoardApproval,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition cursor-pointer ${
                    config.requireHumanBoardApproval
                      ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
                      : 'border-white/10 bg-slate-950/70 text-slate-400'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {t.gateLabel}{' '}
                  {config.requireHumanBoardApproval ? t.gateBoard : t.gateAuto}
                </button>
              </>
            )}
          </div>

          {activeRole === 'board_admin' && (
            <button
              onClick={() => onControl({ reset: true })}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1 text-[10px] font-medium text-slate-400 hover:border-red-500/50 hover:text-red-300 transition cursor-pointer"
              title={t.resetTooltip}
            >
              <RotateCcw className="h-3 w-3" />
              {t.resetTooltip}
            </button>
          )}
        </div>
      )}
    </header>
  );
}
