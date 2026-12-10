import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { executeTool } from '../../mcp-servers/postgres/server.mjs';

const SERVER = join(process.cwd(), 'mcp-servers/postgres/server.mjs');

test('postgres connector initialize + tools/list over stdio', async () => {
  const child = spawn('node', [SERVER, '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  const waiters = new Map<number, (msg: Record<string, unknown>) => void>();
  child.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf-8');
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line) as Record<string, unknown> & { id?: number };
      if (typeof msg.id === 'number' && waiters.has(msg.id)) {
        waiters.get(msg.id)?.(msg);
        waiters.delete(msg.id);
      }
    }
  });
  const rpc = (id: number, method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      waiters.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      setTimeout(() => reject(new Error(`timeout ${method}`)), 10000);
    });

  try {
    const init = await rpc(1, 'initialize');
    assert.equal(
      (init.result as { serverInfo: { name: string } }).serverInfo.name,
      'mcp-postgres-connector'
    );
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const list = await rpc(2, 'tools/list');
    const names = (
      list.result as { tools: Array<{ name: string }> }
    ).tools.map((t) => t.name);
    assert.deepEqual(names.sort(), [
      'postgres_describe_table',
      'postgres_health',
      'postgres_list_tables',
      'postgres_read_query',
      'postgres_table_stats',
    ]);
  } finally {
    child.stdin.end();
    child.kill();
  }
});

test('postgres connector rejects writes before touching the database', async () => {
  for (const sql of [
    'DELETE FROM x',
    'INSERT INTO x VALUES (1)',
    'UPDATE x SET a = 1',
    'DROP TABLE x',
    'SELECT 1; SELECT 2',
    'SELECT 1 -- comment',
  ]) {
    const res = (await executeTool('postgres_read_query', { query: sql })) as {
      ok: boolean;
      error?: string;
    };
    assert.equal(res.ok, false, sql);
    assert.ok(res.error && res.error.length > 0, sql);
  }
  const unknown = (await executeTool('postgres_nope', {})) as { ok: boolean };
  assert.equal(unknown.ok, false);
});

test('postgres connector routes by project slug to the reusable project DB', async () => {
  const invalid = (await executeTool('postgres_list_tables', { slug: '../evil' })) as {
    ok: boolean;
    error?: string;
  };
  assert.equal(invalid.ok, false);
  assert.match(invalid.error ?? '', /Invalid project slug/);

  // A slug whose DB container is not running reports that cleanly instead of
  // falling through to the default database.
  const routed = (await executeTool('postgres_health', { slug: 'no-such-project-xyz' })) as {
    ok: boolean;
    running?: boolean;
    slug?: string;
    source?: string;
    error?: string;
  };
  assert.equal(routed.ok, false);
  assert.equal(routed.slug, 'no-such-project-xyz');
  assert.equal(routed.source, 'project');
  assert.equal(routed.running, false);
  assert.match(routed.error ?? '', /not running/);
});
