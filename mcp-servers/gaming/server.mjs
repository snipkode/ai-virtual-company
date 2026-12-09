#!/usr/bin/env node
// MCP Gaming Connector — XP, levels, achievements & quests for AI agents.
// Powers the Cyberpunk Neon RPG HUD. Env: MCP_GAMING_FILE (default
// ./data/mcp-gaming.json), MCP_GAMING_PORT=4101
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const GAMING_FILE = resolve(process.env.MCP_GAMING_FILE || './data/mcp-gaming.json');

/** Level curve: xp needed to reach level L is 100*(L-1)^2. */
export function levelForXp(xp) {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
}
export function xpForLevel(level) {
  return 100 * Math.pow(level - 1, 2);
}
export function titleForLevel(level) {
  if (level >= 20) return 'Legend of the Neon HQ';
  if (level >= 16) return 'Cyber CEO';
  if (level >= 12) return 'Neon Architect';
  if (level >= 8) return 'System Knight';
  if (level >= 5) return 'Code Warrior';
  if (level >= 3) return 'Quest Runner';
  return 'Intern NPC';
}

export const ACHIEVEMENTS = [
  { id: 'first_task', name: 'First Quest', description: 'Complete your first task (+10 XP)' },
  { id: 'ten_tasks', name: 'Grinder', description: 'Reach 100 XP' },
  { id: 'hundred_xp', name: 'Century', description: 'Reach 1000 XP' },
  { id: 'level_5', name: 'Code Warrior', description: 'Reach level 5' },
  { id: 'level_10', name: 'System Knight', description: 'Reach level 10' },
  { id: 'streak_3', name: 'On Fire', description: 'Award XP 3 times in a row (streak 3)' },
  { id: 'quest_hero', name: 'Quest Hero', description: 'Complete 3 quests' },
];

let state = null;
function load() {
  if (state) return state;
  state = { players: {} };
  try {
    if (existsSync(GAMING_FILE)) {
      const parsed = JSON.parse(readFileSync(GAMING_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') state = parsed;
    }
  } catch { /* fresh state */ }
  if (!state.players) state.players = {};
  return state;
}
function save() {
  mkdirSync(dirname(GAMING_FILE), { recursive: true });
  writeFileSync(GAMING_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function ensurePlayer(id) {
  const s = load();
  if (!s.players[id]) {
    s.players[id] = { id, xp: 0, streak: 0, achievements: [], questsDone: [], createdAt: new Date().toISOString() };
  }
  return s.players[id];
}

function publicPlayer(p) {
  const level = levelForXp(p.xp);
  const into = p.xp - xpForLevel(level);
  const span = xpForLevel(level + 1) - xpForLevel(level);
  return {
    id: p.id,
    xp: p.xp,
    level,
    title: titleForLevel(level),
    xpIntoLevel: into,
    xpForNextLevel: span,
    xpProgressPct: span > 0 ? Math.round((into / span) * 100) : 100,
    streak: p.streak,
    achievements: p.achievements,
    questsDone: p.questsDone,
  };
}

function checkAchievements(p) {
  const unlocked = [];
  const have = new Set(p.achievements);
  const tryUnlock = (id, cond) => {
    if (cond && !have.has(id)) { p.achievements.push(id); unlocked.push(id); }
  };
  tryUnlock('first_task', p.xp >= 10);
  tryUnlock('ten_tasks', p.xp >= 100);
  tryUnlock('hundred_xp', p.xp >= 1000);
  tryUnlock('level_5', levelForXp(p.xp) >= 5);
  tryUnlock('level_10', levelForXp(p.xp) >= 10);
  tryUnlock('streak_3', p.streak >= 3);
  tryUnlock('quest_hero', p.questsDone.length >= 3);
  return unlocked;
}

export const TOOLS = [
  {
    name: 'gaming_award_xp',
    description: 'Award XP to a player/agent. Returns new level, title and any newly unlocked achievements.',
    inputSchema: {
      type: 'object',
      properties: {
        playerId: { type: 'string' },
        amount: { type: 'number' },
        reason: { type: 'string' },
      },
      required: ['playerId', 'amount'],
    },
  },
  {
    name: 'gaming_get_player',
    description: 'Get XP, level, title, streak and achievements for a player.',
    inputSchema: {
      type: 'object',
      properties: { playerId: { type: 'string' } },
      required: ['playerId'],
    },
  },
  {
    name: 'gaming_leaderboard',
    description: 'List players ranked by XP (and level) descending.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
  {
    name: 'gaming_complete_quest',
    description: 'Complete a named quest for a player, awarding its XP reward.',
    inputSchema: {
      type: 'object',
      properties: {
        playerId: { type: 'string' },
        questId: { type: 'string' },
        xpReward: { type: 'number' },
      },
      required: ['playerId', 'questId'],
    },
  },
  {
    name: 'gaming_list_achievements',
    description: 'List the full achievement catalog.',
    inputSchema: { type: 'object', properties: {} },
  },
];

export async function executeTool(name, args = {}) {
  switch (name) {
    case 'gaming_list_achievements':
      return { ok: true, achievements: ACHIEVEMENTS };
    case 'gaming_get_player': {
      const id = String(args.playerId || '').trim();
      if (!id) return { ok: false, error: 'playerId is required.' };
      return { ok: true, player: publicPlayer(ensurePlayer(id)) };
    }
    case 'gaming_award_xp': {
      const id = String(args.playerId || '').trim();
      const amount = Math.max(0, Math.min(100000, Number(args.amount || 0)));
      if (!id || !Number.isFinite(amount)) return { ok: false, error: 'playerId and numeric amount are required.' };
      const p = ensurePlayer(id);
      const beforeLevel = levelForXp(p.xp);
      p.xp += Math.round(amount);
      p.streak += 1;
      const unlocked = checkAchievements(p);
      save();
      const after = publicPlayer(p);
      return {
        ok: true,
        player: after,
        awarded: Math.round(amount),
        reason: args.reason ? String(args.reason) : null,
        leveledUp: after.level > beforeLevel,
        newlyUnlocked: unlocked,
      };
    }
    case 'gaming_complete_quest': {
      const id = String(args.playerId || '').trim();
      const questId = String(args.questId || '').trim();
      const reward = Math.max(0, Math.min(100000, Number(args.xpReward || 50)));
      if (!id || !questId) return { ok: false, error: 'playerId and questId are required.' };
      const p = ensurePlayer(id);
      if (!p.questsDone.includes(questId)) p.questsDone.push(questId);
      p.xp += Math.round(reward);
      p.streak += 1;
      const unlocked = checkAchievements(p);
      save();
      return { ok: true, player: publicPlayer(p), questId, xpReward: Math.round(reward), newlyUnlocked: unlocked };
    }
    case 'gaming_leaderboard': {
      const s = load();
      const limit = Math.min(100, Math.max(1, Number(args.limit || 10)));
      const rows = Object.values(s.players)
        .map(publicPlayer)
        .sort((a, b) => b.xp - a.xp || b.level - a.level)
        .slice(0, limit)
        .map((p, i) => ({ rank: i + 1, ...p }));
      return { ok: true, leaderboard: rows };
    }
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-gaming-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-gaming-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4101,
    portEnv: 'MCP_GAMING_PORT',
    tokenEnv: 'MCP_GAMING_TOKEN',
  });
}
