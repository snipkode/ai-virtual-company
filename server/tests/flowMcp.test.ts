import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';
import { executeTool } from '../../mcp-servers/flow/server.mjs';

// The flow connector talks to a standalone HTTP base URL. Point it at the
// test server via env before importing would be ideal; instead these tests
// exercise the same mapping through a dedicated child process below.
test('flow connector maps SDLC + agent tasks + deployment per project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-flow-mcp-'));
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    llmMode: 'offline_autopilot',
    workspaceDir: join(root, 'ws'),
  });
  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const { spawn } = await import('node:child_process');
  const child = spawn('node', [join(process.cwd(), 'mcp-servers/flow/server.mjs'), '--stdio'], {
    env: { ...process.env, MCP_FLOW_BASE_URL: baseUrl },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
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
  let nextId = 1;
  const call = (name: string, args: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = nextId++;
      waiters.set(id, (msg) => {
        const result = msg.result as { structuredContent?: Record<string, unknown> } | undefined;
        resolve(result?.structuredContent ?? {});
      });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })}\n`
      );
      setTimeout(() => reject(new Error(`timeout ${name}`)), 15000);
    });

  try {
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Flow Tracking Portal', description: 'Track stages.' }),
    });
    assert.equal(dirRes.status, 201);
    const created = (await dirRes.json()) as { project: { slug: string } | null };
    const slug = created.project?.slug;
    assert.ok(slug);

    // The build task for this directive uses the real opencode binary; it may
    // run in the background — the flow mapping must still be coherent.
    const status = (await call('flow_project_status', { slug })) as {
      ok: boolean;
      slug: string;
      sdlcStage: string | null;
      stages: Array<{ stage: string; decision: string }>;
      agentTasks: unknown[];
    };
    assert.equal(status.ok, true);
    assert.equal(status.slug, slug);
    assert.deepEqual(
      status.stages.map((s) => s.stage),
      [
        'board_approval',
        'architecture',
        'planning',
        'implementation',
        'code_review',
        'qa_security',
        'deployment',
      ]
    );

    const timeline = (await call('flow_stage_timeline', { slug })) as {
      ok: boolean;
      slug: string;
      stages: Array<{ stage: string }>;
    };
    assert.equal(timeline.ok, true);
    assert.equal(timeline.stages.length, 7);

    const health = (await call('flow_health')) as { ok: boolean; projects: number };
    assert.equal(health.ok, true);
    assert.ok(health.projects >= 1);

    // Actions stay disabled without the opt-in env.
    const verify = (await call('flow_verify_project', { slug })) as { ok: boolean; error?: string };
    assert.equal(verify.ok, false);
    assert.match(verify.error ?? '', /Actions disabled/);

    assert.ok(existsSync(join(root, 'ws', slug)));
  } finally {
    child.stdin.end();
    child.kill();
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// Import-time smoke: the module loads and refuses unknown tools cleanly.
test('flow connector rejects unknown tools', async () => {
  const res = (await executeTool('flow_nope', {})) as { ok: boolean };
  assert.equal(res.ok, false);
});
