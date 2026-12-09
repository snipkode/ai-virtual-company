import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Isolate persistent stores before dynamically importing the connectors.
const tmpRoot = mkdtempSync(join(tmpdir(), 'avc-mcp-extras-'));
process.env.MCP_MEMORY_FILE = join(tmpRoot, 'memory.jsonl');
process.env.MCP_GAMING_FILE = join(tmpRoot, 'gaming.json');
process.env.MCP_GIT_WORKSPACE = tmpRoot;

type RpcResult = {
  result?: {
    serverInfo?: { name: string };
    tools?: Array<{ name: string }>;
    structuredContent?: Record<string, unknown>;
  };
};

async function callTool(
  handleJsonRpc: (msg: unknown) => Promise<unknown>,
  name: string,
  args: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const res = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  })) as RpcResult;
  return res.result?.structuredContent ?? {};
}

test('mcp-memory-connector remembers, recalls and forgets records', async () => {
  const { handleJsonRpc } = await import('../../mcp-servers/memory/server.mjs');

  const init = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
  })) as RpcResult;
  assert.equal(init.result?.serverInfo?.name, 'mcp-memory-connector');

  const list = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  })) as RpcResult;
  const names = (list.result?.tools ?? []).map((t) => t.name);
  assert.ok(names.includes('memory_remember'));
  assert.ok(names.includes('memory_recall'));

  const remembered = await callTool(handleJsonRpc, 'memory_remember', {
    key: 'ceo:priority',
    value: 'Ship billing portal first',
    agentId: 'ceo',
    tags: ['billing'],
  });
  assert.equal(remembered.ok, true);

  const recalled = await callTool(handleJsonRpc, 'memory_recall', {
    query: 'billing',
  });
  assert.equal(recalled.ok, true);
  assert.equal(recalled.count, 1);

  const forgotten = await callTool(handleJsonRpc, 'memory_forget', {
    key: 'ceo:priority',
  });
  assert.equal(forgotten.ok, true);

  const after = await callTool(handleJsonRpc, 'memory_recall', {});
  assert.equal(after.count, 0);
});

test('mcp-gaming-connector awards XP, levels up and unlocks achievements', async () => {
  const mod = await import('../../mcp-servers/gaming/server.mjs');
  const { handleJsonRpc, levelForXp, xpForLevel } = mod as unknown as {
    handleJsonRpc: (msg: unknown) => Promise<unknown>;
    levelForXp: (xp: number) => number;
    xpForLevel: (level: number) => number;
  };

  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(5), 1600);
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(1600), 5);

  const init = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
  })) as RpcResult;
  assert.equal(init.result?.serverInfo?.name, 'mcp-gaming-connector');

  const awarded = await callTool(handleJsonRpc, 'gaming_award_xp', {
    playerId: 'ceo',
    amount: 1600,
    reason: 'test quest',
  });
  assert.equal(awarded.ok, true);
  assert.equal(awarded.leveledUp, true);
  const player = awarded.player as { level: number; xp: number };
  assert.equal(player.level, 5);
  assert.equal(player.xp, 1600);
  const unlocked = awarded.newlyUnlocked as string[];
  assert.ok(unlocked.includes('level_5'));

  const board = await callTool(handleJsonRpc, 'gaming_leaderboard', {});
  const rows = board.leaderboard as Array<{ playerId?: string; id?: string }>;
  assert.ok(rows.length >= 1);
  assert.equal(rows[0].id ?? rows[0].playerId, 'ceo');
});

test('mcp-browser-connector blocks SSRF hosts and extracts readable text', async () => {
  const mod = await import('../../mcp-servers/browser/server.mjs');
  const { handleJsonRpc, isBlockedHost, htmlToText } = mod as unknown as {
    handleJsonRpc: (msg: unknown) => Promise<unknown>;
    isBlockedHost: (hostname: string) => boolean;
    htmlToText: (html: string, maxChars?: number) => { title: string; text: string };
  };

  assert.equal(isBlockedHost('localhost'), true);
  assert.equal(isBlockedHost('127.0.0.1'), true);
  assert.equal(isBlockedHost('192.168.1.10'), true);
  assert.equal(isBlockedHost('169.254.169.254'), true);
  assert.equal(isBlockedHost('example.com'), false);

  const parsed = htmlToText(
    '<title>Hello</title><script>evil()</script><p>Clean   text</p>'
  );
  assert.equal(parsed.title, 'Hello');
  assert.equal(parsed.text.includes('Clean text'), true);
  assert.equal(parsed.text.includes('evil'), false);

  const blocked = await callTool(handleJsonRpc, 'browser_fetch', {
    url: 'http://127.0.0.1:4000/api/state',
  });
  assert.equal(blocked.ok, false);

  const badScheme = await callTool(handleJsonRpc, 'browser_fetch', {
    url: 'file:///etc/passwd',
  });
  assert.equal(badScheme.ok, false);
});

test('mcp-git-connector rejects traversal slugs and reports health', async () => {
  const { handleJsonRpc } = await import('../../mcp-servers/git/server.mjs');

  const bad = await callTool(handleJsonRpc, 'git_status', {
    slug: '../etc',
  });
  assert.equal(bad.ok, false);

  const health = await callTool(handleJsonRpc, 'git_health', {});
  // git is expected on dev machines; only assert shape, not availability.
  assert.ok('ok' in health);
  assert.equal(typeof health.ok, 'boolean');
});

test('mcp extras clean up temp stores', () => {
  rmSync(tmpRoot, { recursive: true, force: true });
});
