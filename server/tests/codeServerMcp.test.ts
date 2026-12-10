import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { executeTool } from '../../mcp-servers/code-server/server.mjs';

const SERVER = join(process.cwd(), 'mcp-servers/code-server/server.mjs');

test('code-server connector initialize + tools/list over stdio', async () => {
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
      'mcp-code-server-connector'
    );
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const list = await rpc(2, 'tools/list');
    const names = (list.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    assert.deepEqual(names.sort(), [
      'code_server_agent_activity',
      'code_server_health',
      'code_server_open_project',
      'code_server_run_preview',
      'code_server_stop_project',
    ]);
  } finally {
    child.stdin.end();
    child.kill();
  }
});

test('code-server connector validates inputs and reports docker health', async () => {
  const badSlug = (await executeTool('code_server_open_project', {
    slug: '../evil',
    workspace: '/tmp/ws',
  })) as { ok: boolean };
  assert.equal(badSlug.ok, false);

  const relWs = (await executeTool('code_server_open_project', {
    slug: 'ok-slug',
    workspace: 'relative/path',
  })) as { ok: boolean };
  assert.equal(relWs.ok, false);

  const health = (await executeTool('code_server_health', {})) as {
    ok: boolean;
    docker: boolean;
    service: string;
  };
  assert.equal(health.service, 'mcp-code-server-connector');
  assert.equal(typeof health.docker, 'boolean');

  const unknown = (await executeTool('code_server_nope', {})) as { ok: boolean };
  assert.equal(unknown.ok, false);
});
