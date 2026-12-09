#!/usr/bin/env node
// MCP Memory Connector — persistent JSONL knowledge store shared by AI agents.
// Env: MCP_MEMORY_FILE (default ./data/mcp-memory.jsonl), MCP_MEMORY_PORT=4100
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const MEMORY_FILE = resolve(process.env.MCP_MEMORY_FILE || './data/mcp-memory.jsonl');
let cache = null;

function load() {
  if (cache) return cache;
  cache = new Map();
  try {
    if (existsSync(MEMORY_FILE)) {
      for (const line of readFileSync(MEMORY_FILE, 'utf-8').split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
          const rec = JSON.parse(t);
          if (rec && rec.key) cache.set(rec.key, rec);
        } catch { /* skip corrupt line */ }
      }
    }
  } catch { /* fresh store */ }
  return cache;
}

function persistAppend(rec) {
  mkdirSync(dirname(MEMORY_FILE), { recursive: true });
  appendFileSync(MEMORY_FILE, `${JSON.stringify(rec)}\n`, 'utf-8');
}

function persistAll(map) {
  mkdirSync(dirname(MEMORY_FILE), { recursive: true });
  const lines = [...map.values()].map((r) => JSON.stringify(r)).join('\n');
  writeFileSync(MEMORY_FILE, lines ? `${lines}\n` : '', 'utf-8');
}

export const TOOLS = [
  {
    name: 'memory_remember',
    description: 'Store a persistent memory record (key/value) for an agent or the whole company.',
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string' },
        value: { type: 'string' },
        agentId: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'memory_recall',
    description: 'Search memories by free-text query and/or agentId. Returns newest first.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        agentId: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'memory_forget',
    description: 'Delete a memory record by key.',
    inputSchema: {
      type: 'object',
      properties: { key: { type: 'string' } },
      required: ['key'],
    },
  },
  {
    name: 'memory_health',
    description: 'Check memory store status and record count.',
    inputSchema: { type: 'object', properties: {} },
  },
];

export async function executeTool(name, args = {}) {
  const store = load();
  switch (name) {
    case 'memory_health':
      return { ok: true, service: 'mcp-memory-connector', records: store.size, file: MEMORY_FILE };
    case 'memory_remember': {
      const key = String(args.key || '').trim();
      const value = String(args.value || '').trim();
      if (!key || !value) return { ok: false, error: 'key and value are required.' };
      const rec = {
        key,
        value,
        agentId: args.agentId ? String(args.agentId) : null,
        tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
        updatedAt: new Date().toISOString(),
      };
      store.set(key, rec);
      persistAppend(rec);
      return { ok: true, record: rec };
    }
    case 'memory_recall': {
      const q = String(args.query || '').toLowerCase();
      const agentId = args.agentId ? String(args.agentId) : null;
      const limit = Math.min(50, Math.max(1, Number(args.limit || 10)));
      let rows = [...store.values()];
      if (agentId) rows = rows.filter((r) => r.agentId === agentId);
      if (q) {
        rows = rows.filter(
          (r) =>
            r.key.toLowerCase().includes(q) ||
            r.value.toLowerCase().includes(q) ||
            (r.tags || []).some((t) => t.toLowerCase().includes(q))
        );
      }
      rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      return { ok: true, count: Math.min(rows.length, limit), memories: rows.slice(0, limit) };
    }
    case 'memory_forget': {
      const key = String(args.key || '');
      if (!store.has(key)) return { ok: false, error: `Key not found: ${key}` };
      store.delete(key);
      persistAll(store);
      return { ok: true, key, status: 'forgotten' };
    }
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-memory-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-memory-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4100,
    portEnv: 'MCP_MEMORY_PORT',
    tokenEnv: 'MCP_MEMORY_TOKEN',
  });
}
