import type {
  AgentRuntimeState,
  CompanyKpis,
  FinancialSnapshot,
  RealProjectState,
  WorkTask,
} from '../../shared/types';

/**
 * Cyberpunk Neon RPG progression derived live from simulation state.
 * Same level curve as mcp-servers/gaming (XP to reach L = 100*(L-1)^2).
 */

export function levelForXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
}

export function xpForLevel(level: number): number {
  return 100 * Math.pow(level - 1, 2);
}

export function titleForLevel(level: number): string {
  if (level >= 20) return 'Legend of the Neon HQ';
  if (level >= 16) return 'Cyber CEO';
  if (level >= 12) return 'Neon Architect';
  if (level >= 8) return 'System Knight';
  if (level >= 5) return 'Code Warrior';
  if (level >= 3) return 'Quest Runner';
  return 'Intern NPC';
}

export function rankForEfficiency(efficiencyPct: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  if (efficiencyPct >= 90) return 'S';
  if (efficiencyPct >= 75) return 'A';
  if (efficiencyPct >= 60) return 'B';
  if (efficiencyPct >= 40) return 'C';
  return 'D';
}

export interface AchievementDef {
  id: string;
  name: string;
  nameId: string;
  description: string;
  descriptionId: string;
  xpReward: number;
  unlocked: boolean;
  progressPct: number;
}

export interface QuestDef {
  id: string;
  title: string;
  titleId: string;
  current: number;
  target: number;
  xpReward: number;
  done: boolean;
}

export interface PlayerStats {
  xp: number;
  level: number;
  title: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  xpProgressPct: number;
  rank: string;
  streak: number;
  achievements: AchievementDef[];
  quests: QuestDef[];
}

export interface LeaderboardEntry {
  agentId: string;
  name: string;
  title: string;
  tasksCompleted: number;
  performanceScore: number;
  xp: number;
  level: number;
  rank: string;
}

export function agentXp(agent: AgentRuntimeState, tasks: WorkTask[]): number {
  const doneByAgent = tasks.filter(
    (t) => t.assigneeId === agent.id && t.status === 'done'
  ).length;
  return Math.round(
    agent.tasksCompleted * 25 +
      doneByAgent * 15 +
      agent.performanceScore * 2 +
      agent.tokensUsed / 1000
  );
}

export function computePlayerStats(input: {
  agents: AgentRuntimeState[];
  tasks: WorkTask[];
  kpis: CompanyKpis;
  financials: FinancialSnapshot;
  projects: RealProjectState[];
}): PlayerStats {
  const { agents, tasks, kpis, financials, projects } = input;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const liveProjects = projects.filter((p) => p.stage === 'live').length;
  const qaPassed = projects.filter((p) => p.qaPassed).length;
  const leads = projects.reduce((acc, p) => acc + (p.leadsCaptured || 0), 0);
  const activeAgents = agents.filter((a) => a.activity === 'working').length;

  const xp = Math.round(
    doneTasks * 20 +
      agents.reduce((acc, a) => acc + a.tasksCompleted, 0) * 25 +
      liveProjects * 200 +
      qaPassed * 50 +
      kpis.marketingLeadsGenerated * 2 +
      financials.monthlyRevenueUsd / 10 +
      kpis.overallEfficiencyPct
  );

  const level = levelForXp(xp);
  const xpIntoLevel = xp - xpForLevel(level);
  const xpForNextLevel = Math.max(1, xpForLevel(level + 1) - xpForLevel(level));

  const achievements: AchievementDef[] = [
    {
      id: 'first_task',
      name: 'First Quest',
      nameId: 'Quest Pertama',
      description: 'Finish your first task',
      descriptionId: 'Selesaikan task pertamamu',
      xpReward: 10,
      unlocked: doneTasks >= 1,
      progressPct: Math.min(100, doneTasks * 100),
    },
    {
      id: 'ten_tasks',
      name: 'Grinder',
      nameId: 'Grinder',
      description: 'Finish 10 tasks',
      descriptionId: 'Selesaikan 10 task',
      xpReward: 100,
      unlocked: doneTasks >= 10,
      progressPct: Math.min(100, doneTasks * 10),
    },
    {
      id: 'deploy_hero',
      name: 'Deploy Hero',
      nameId: 'Pahlawan Deploy',
      description: 'Take a project LIVE',
      descriptionId: 'Bawa 1 project ke LIVE',
      xpReward: 200,
      unlocked: liveProjects >= 1,
      progressPct: Math.min(100, liveProjects * 100),
    },
    {
      id: 'qa_master',
      name: 'QA Master',
      nameId: 'Master QA',
      description: 'Pass QA on 3 projects',
      descriptionId: 'Lulus QA di 3 project',
      xpReward: 150,
      unlocked: qaPassed >= 3,
      progressPct: Math.min(100, (qaPassed / 3) * 100),
    },
    {
      id: 'level_5',
      name: 'Code Warrior',
      nameId: 'Pejuang Kode',
      description: 'Reach level 5',
      descriptionId: 'Capai level 5',
      xpReward: 250,
      unlocked: level >= 5,
      progressPct: Math.min(100, (level / 5) * 100),
    },
    {
      id: 'level_10',
      name: 'System Knight',
      nameId: 'Ksatria Sistem',
      description: 'Reach level 10',
      descriptionId: 'Capai level 10',
      xpReward: 500,
      unlocked: level >= 10,
      progressPct: Math.min(100, (level / 10) * 100),
    },
    {
      id: 'efficiency_75',
      name: 'Synergy Surge',
      nameId: 'Ledakan Sinergi',
      description: 'Hit 75% company efficiency',
      descriptionId: 'Capai efisiensi perusahaan 75%',
      xpReward: 150,
      unlocked: kpis.overallEfficiencyPct >= 75,
      progressPct: Math.min(100, (kpis.overallEfficiencyPct / 75) * 100),
    },
    {
      id: 'revenue_10k',
      name: 'Money Printer',
      nameId: 'Mesin Uang',
      description: 'Reach $10k monthly revenue',
      descriptionId: 'Capai revenue bulanan $10k',
      xpReward: 300,
      unlocked: financials.monthlyRevenueUsd >= 10000,
      progressPct: Math.min(100, (financials.monthlyRevenueUsd / 10000) * 100),
    },
  ];

  const quests: QuestDef[] = [
    {
      id: 'q_tasks_10',
      title: 'Clear 10 tasks',
      titleId: 'Beresi 10 task',
      current: doneTasks,
      target: 10,
      xpReward: 100,
      done: doneTasks >= 10,
    },
    {
      id: 'q_live_1',
      title: 'Ship 1 project LIVE',
      titleId: 'Rilis 1 project LIVE',
      current: liveProjects,
      target: 1,
      xpReward: 200,
      done: liveProjects >= 1,
    },
    {
      id: 'q_eff_75',
      title: 'Reach 75% efficiency',
      titleId: 'Capai efisiensi 75%',
      current: kpis.overallEfficiencyPct,
      target: 75,
      xpReward: 150,
      done: kpis.overallEfficiencyPct >= 75,
    },
    {
      id: 'q_leads_25',
      title: 'Capture 25 leads',
      titleId: 'Tangkap 25 leads',
      current: leads + kpis.marketingLeadsGenerated,
      target: 25,
      xpReward: 80,
      done: leads + kpis.marketingLeadsGenerated >= 25,
    },
    {
      id: 'q_active_5',
      title: 'Keep 5 agents working',
      titleId: 'Jaga 5 agent tetap bekerja',
      current: activeAgents,
      target: 5,
      xpReward: 60,
      done: activeAgents >= 5,
    },
  ];

  return {
    xp,
    level,
    title: titleForLevel(level),
    xpIntoLevel,
    xpForNextLevel,
    xpProgressPct: Math.min(100, Math.round((xpIntoLevel / xpForNextLevel) * 100)),
    rank: rankForEfficiency(kpis.overallEfficiencyPct),
    streak: Math.min(99, Math.max(0, doneTasks)),
    achievements,
    quests,
  };
}

export function computeLeaderboard(
  agents: AgentRuntimeState[],
  tasks: WorkTask[]
): LeaderboardEntry[] {
  return agents
    .map((a) => {
      const xp = agentXp(a, tasks);
      return {
        agentId: a.id,
        name: a.name,
        title: a.title,
        tasksCompleted: a.tasksCompleted,
        performanceScore: a.performanceScore,
        xp,
        level: levelForXp(xp),
        rank: rankForEfficiency(a.performanceScore),
      };
    })
    .sort((x, y) => y.xp - x.xp)
    .slice(0, 5);
}
