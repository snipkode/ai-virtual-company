import {
  Crown,
  Flame,
  Gamepad2,
  Medal,
  Swords,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LanguageCode } from '../../../shared/types';
import type {
  AchievementDef,
  LeaderboardEntry,
  PlayerStats,
} from '../gaming';

const RANK_STYLE: Record<string, string> = {
  S: 'border-amber-400/60 bg-amber-500/20 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.45)]',
  A: 'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_10px_rgba(217,70,239,0.4)]',
  B: 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.35)]',
  C: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  D: 'border-slate-600 bg-slate-800 text-slate-300',
};

function achievementIcon(id: string) {
  switch (id) {
    case 'deploy_hero':
      return <Zap className="h-4 w-4" />;
    case 'level_10':
      return <Crown className="h-4 w-4" />;
    case 'level_5':
      return <Swords className="h-4 w-4" />;
    case 'revenue_10k':
      return <Medal className="h-4 w-4" />;
    default:
      return <Trophy className="h-4 w-4" />;
  }
}

/**
 * Full RPG panel content. Rendered inside the RightSidebar "RPG" tab, whose
 * container already provides overflow-y-auto — so this never overlays the
 * CCTV view or clips on tablet/small screens.
 */
export function GamingPanel({
  stats,
  leaderboard,
  language,
}: {
  stats: PlayerStats;
  leaderboard: LeaderboardEntry[];
  language: LanguageCode;
}) {
  const isId = language === 'id';
  const doneQuests = stats.quests.filter((q) => q.done).length;

  return (
    <div className="gaming-panel space-y-3 rounded-2xl border border-fuchsia-500/25 bg-slate-950/60 p-3">
      {/* Player header */}
      <div className="flex items-center gap-2.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/50 bg-gradient-to-br from-cyan-500/30 to-fuchsia-600/30 shadow-[0_0_16px_rgba(34,211,238,0.4)]">
          <Gamepad2 className="h-5 w-5 text-cyan-200" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-black tracking-wider text-cyan-300">
              Lv.{stats.level}
            </span>
            <span
              className={`inline-flex h-5 w-5 items-center justify-center rounded-md border font-mono text-[11px] font-black ${RANK_STYLE[stats.rank] ?? RANK_STYLE.D}`}
            >
              {stats.rank}
            </span>
            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-bold text-orange-300">
              <Flame className="h-3 w-3" />
              {stats.streak}
            </span>
          </div>
          <p className="truncate text-xs font-bold text-white">{stats.title}</p>
          <p className="font-mono text-[10px] text-slate-400">
            {stats.xp.toLocaleString()} XP · {stats.xpIntoLevel}/
            {stats.xpForNextLevel} → Lv.{stats.level + 1}
          </p>
        </div>
      </div>

      {/* XP bar */}
      <div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-800">
          <div
            className="xp-shine h-full rounded-full bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-amber-400 transition-all duration-500"
            style={{ width: `${Math.max(3, stats.xpProgressPct)}%` }}
          />
        </div>
        <p className="mt-1 text-right font-mono text-[9px] text-slate-500">
          {stats.xpProgressPct}%
        </p>
      </div>

      {/* Quests */}
      <div>
        <h4 className="mb-1.5 flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-fuchsia-300">
          <Target className="h-3 w-3" />
          {isId ? 'Quest Aktif' : 'Active Quests'} ({doneQuests}/
          {stats.quests.length})
        </h4>
        <div className="space-y-1.5">
          {stats.quests.map((q) => (
            <div
              key={q.id}
              className={`rounded-lg border p-2 ${
                q.done
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-900/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={
                    q.done
                      ? 'font-semibold text-emerald-200'
                      : 'text-slate-200'
                  }
                >
                  {q.done ? '✓ ' : ''}
                  {isId ? q.titleId : q.title}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-cyan-300">
                  +{q.xpReward} XP
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="xp-shine h-full rounded-full bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-amber-400 transition-all duration-500"
                    style={{
                      width: `${Math.min(100, Math.max(2, (q.current / q.target) * 100))}%`,
                    }}
                  />
                </div>
                <span className="shrink-0 font-mono text-[9px] text-slate-400">
                  {Math.round(q.current)}/{q.target}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Achievements */}
      <div>
        <h4 className="mb-1.5 flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300">
          <Trophy className="h-3 w-3" />
          {isId ? 'Achievement' : 'Achievements'} (
          {stats.achievements.filter((a) => a.unlocked).length}/
          {stats.achievements.length})
        </h4>
        <div className="grid grid-cols-4 gap-1.5">
          {stats.achievements.map((a) => (
            <div
              key={a.id}
              title={`${isId ? a.nameId : a.name} — ${isId ? a.descriptionId : a.description}`}
              className={`flex min-w-0 flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center ${
                a.unlocked
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                  : 'border-slate-800 bg-slate-900/60 text-slate-600'
              }`}
            >
              {achievementIcon(a.id)}
              <span className="w-full truncate text-[8px] font-semibold leading-tight">
                {isId ? a.nameId : a.name}
              </span>
              {!a.unlocked && (
                <span className="font-mono text-[8px]">
                  {Math.round(a.progressPct)}%
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Leaderboard */}
      <div>
        <h4 className="mb-1.5 flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300">
          <Medal className="h-3 w-3" />
          {isId ? 'Leaderboard Agent' : 'Agent Leaderboard'}
        </h4>
        <div className="space-y-1">
          {leaderboard.map((entry, i) => (
            <div
              key={entry.agentId}
              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1.5 text-[11px]"
            >
              <span
                className={`w-5 shrink-0 text-center font-mono font-black ${
                  i === 0
                    ? 'text-amber-300'
                    : i === 1
                      ? 'text-slate-200'
                      : i === 2
                        ? 'text-orange-300'
                        : 'text-slate-500'
                }`}
              >
                #{i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-100">
                {entry.name}
                <span className="block truncate text-[9px] font-normal text-slate-500">
                  {entry.title}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[9px] text-slate-400">
                Lv.{entry.level}
              </span>
              <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px] font-black ${RANK_STYLE[entry.rank] ?? RANK_STYLE.D}`}
              >
                {entry.rank}
              </span>
              <span className="w-12 shrink-0 text-right font-mono text-[10px] font-bold text-fuchsia-300">
                {entry.xp.toLocaleString()} XP
              </span>
            </div>
          ))}
          {leaderboard.length === 0 && (
            <p className="text-[11px] text-slate-500">
              {isId ? 'Belum ada agent.' : 'No agents yet.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Achievement / level-up toast. Docked top-right below the TopControlBar so
 * it never collides with the CCTV camera dock (bottom), ghost HUD
 * (bottom-left) or live-logs overlay (bottom-right).
 */
export function GamingToasts({
  stats,
  language,
}: {
  stats: PlayerStats;
  language: LanguageCode;
}) {
  const isId = language === 'id';
  const [toast, setToast] = useState<{
    kind: 'achievement' | 'levelup';
    achievement?: AchievementDef;
    level?: number;
  } | null>(null);
  const seenRef = useRef<Set<string> | null>(null);
  const prevLevelRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);

  if (seenRef.current === null) {
    try {
      const raw = localStorage.getItem('avc_seen_achievements');
      seenRef.current = new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      seenRef.current = new Set();
    }
  }

  useEffect(() => {
    const seen = seenRef.current ?? new Set<string>();
    const fresh = stats.achievements.find(
      (a) => a.unlocked && !seen.has(a.id)
    );
    const prevLevel = prevLevelRef.current;
    prevLevelRef.current = stats.level;

    let next:
      | {
          kind: 'achievement' | 'levelup';
          achievement?: AchievementDef;
          level?: number;
        }
      | null = null;
    if (fresh) {
      seen.add(fresh.id);
      seenRef.current = seen;
      try {
        localStorage.setItem(
          'avc_seen_achievements',
          JSON.stringify([...seen])
        );
      } catch {
        /* storage unavailable */
      }
      next = { kind: 'achievement', achievement: fresh };
    } else if (prevLevel !== null && stats.level > prevLevel) {
      next = { kind: 'levelup', level: stats.level };
    }
    if (!next) return;
    setToast(next);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 6000);
  }, [stats.achievements, stats.level]);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  if (!toast) return null;

  const achievement = toast.achievement;
  return (
    <div className="gaming-toast fixed right-3 top-14 z-[60] flex w-[min(320px,calc(100vw-1.5rem))] items-start gap-2.5 rounded-2xl border border-fuchsia-400/50 bg-slate-950/95 p-3 shadow-[0_0_28px_rgba(217,70,239,0.45)] backdrop-blur-xl">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-cyan-400 text-white shadow-[0_0_16px_rgba(34,211,238,0.5)]">
        {toast.kind === 'levelup' ? (
          <Crown className="h-5 w-5" />
        ) : (
          <Trophy className="h-5 w-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-fuchsia-300">
          {toast.kind === 'levelup'
            ? isId
              ? '⬆ Naik Level!'
              : '⬆ Level Up!'
            : isId
              ? 'Achievement Terbuka'
              : 'Achievement Unlocked'}
        </p>
        <p className="truncate text-xs font-bold text-white">
          {toast.kind === 'levelup'
            ? `Lv.${toast.level} — ${stats.title}`
            : isId
              ? achievement?.nameId
              : achievement?.name}
        </p>
        <p className="text-[11px] leading-snug text-slate-400">
          {toast.kind === 'levelup'
            ? isId
              ? 'Perusahaanmu makin OP. Lanjut quest berikutnya!'
              : 'Your company just got OP. On to the next quest!'
            : isId
              ? achievement?.descriptionId
              : achievement?.description}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setToast(null)}
        className="shrink-0 cursor-pointer text-slate-500 hover:text-white"
        aria-label="Dismiss"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
