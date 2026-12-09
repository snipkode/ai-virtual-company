import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { COMPANY_ROSTER } from '../../shared/roster.js';
import type { AgentRuntimeState } from '../../shared/types.js';
import { createVirtualCompanyServer } from '../src/app.js';
import { HybridAiBrain } from '../src/llmProvider.js';

function makeAgent(): AgentRuntimeState {
  const bp = COMPANY_ROSTER[0];
  return {
    ...bp,
    position: { ...bp.deskPos },
    targetPosition: { ...bp.deskPos },
    path: [],
    rotationY: bp.deskFacing,
    activity: 'idle',
    statusNote: 'Ready',
    speechBubble: null,
    speechExpiresAt: 0,
    currentTaskId: null,
    energy: 95,
    performanceScore: 95,
    tasksCompleted: 3,
    tokensUsed: 0,
    walkCyclePhase: 0,
  };
}

test('HybridAiBrain calls Anthropic /v1/messages with x-api-key and hides secret in status', async () => {
  let capturedHeaders: Record<string, string | string[] | undefined> = {};
  let capturedBody = '';
  let capturedPath = '';

  const mockAnthropic = createServer((req, res) => {
    capturedHeaders = req.headers;
    capturedPath = req.url ?? '';
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      capturedBody = Buffer.concat(chunks).toString('utf-8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          content: [{ type: 'text', text: 'Claude reporting: roadmap is green.' }],
          usage: { input_tokens: 42, output_tokens: 18 },
        })
      );
    });
  });

  await new Promise<void>((resolve) => mockAnthropic.listen(0, '127.0.0.1', resolve));
  const { port } = mockAnthropic.address() as AddressInfo;

  try {
    const brain = new HybridAiBrain({
      mode: 'claude_api',
      apiKey: 'sk-ant-secret-test-123',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'claude-sonnet-4-20250514',
    });

    const status = brain.getStatus();
    assert.equal(status.mode, 'claude_api');
    assert.equal(status.configured, true);
    assert.equal(status.hasApiKey, true);
    assert.ok(!JSON.stringify(status).includes('sk-ant-secret-test-123'));

    const res = await brain.generateAgentReply(
      makeAgent(),
      'Give status update',
      'Active tasks: 4',
      'en'
    );

    assert.equal(res.source, 'llm');
    assert.equal(res.reply, 'Claude reporting: roadmap is green.');
    assert.equal(res.tokens, 60);
    assert.equal(capturedPath, '/v1/messages');
    assert.equal(capturedHeaders['x-api-key'], 'sk-ant-secret-test-123');
    assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
    const parsedBody = JSON.parse(capturedBody) as {
      model: string;
      system: string;
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(parsedBody.model, 'claude-sonnet-4-20250514');
    assert.equal(parsedBody.messages[0]?.role, 'user');
  } finally {
    await new Promise<void>((resolve) => mockAnthropic.close(() => resolve()));
  }
});

test('HybridAiBrain appends /v1/messages and Authorization Bearer on Anthropic proxy base URLs without /v1', async () => {
  let capturedHeaders: Record<string, string | string[] | undefined> = {};
  let capturedPath = '';

  const mockProxy = createServer((req, res) => {
    capturedHeaders = req.headers;
    capturedPath = req.url ?? '';
    req.on('data', () => {});
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          content: [{ type: 'text', text: 'Proxy OK.' }],
          usage: { input_tokens: 10, output_tokens: 5 },
        })
      );
    });
  });

  await new Promise<void>((resolve) => mockProxy.listen(0, '127.0.0.1', resolve));
  const { port } = mockProxy.address() as AddressInfo;

  try {
    const brain = new HybridAiBrain({
      mode: 'claude_api',
      apiKey: 'bluepack_secret_test',
      baseUrl: `http://127.0.0.1:${port}/anthropic`,
      model: 'claude-sonnet-4-20250514',
    });

    const res = await brain.generateAgentReply(
      makeAgent(),
      'Ping proxy',
      'Active tasks: 1',
      'en'
    );

    assert.equal(res.source, 'llm');
    assert.equal(res.reply, 'Proxy OK.');
    assert.equal(capturedPath, '/anthropic/v1/messages');
    assert.equal(capturedHeaders['authorization'], 'Bearer bluepack_secret_test');
    assert.equal(capturedHeaders['x-api-key'], 'bluepack_secret_test');
  } finally {
    await new Promise<void>((resolve) => mockProxy.close(() => resolve()));
  }
});

test('HybridAiBrain serializes local ollama_q4 requests and yields background chatter when busy', async () => {
  let inFlight = 0;
  let maxObservedInFlight = 0;
  let requestCount = 0;

  const mockOllama = createServer((req, res) => {
    requestCount += 1;
    inFlight += 1;
    maxObservedInFlight = Math.max(maxObservedInFlight, inFlight);
    setTimeout(() => {
      inFlight -= 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: `ok-${requestCount}` } }],
          usage: { total_tokens: 18 },
        })
      );
    }, 60);
  });

  await new Promise<void>((resolve) => mockOllama.listen(0, '127.0.0.1', resolve));
  const { port } = mockOllama.address() as AddressInfo;

  try {
    const brain = new HybridAiBrain({
      mode: 'ollama_q4',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'qwen2.5-coder:3b',
    });

    const agent = makeAgent();
    const [reply1, reply2, peerTurn] = await Promise.all([
      brain.generateAgentReply(agent, 'Status 1', 'Cash: Rp 1.000.000', 'en'),
      brain.generateAgentReply(agent, 'Status 2', 'Cash: Rp 1.000.000', 'en'),
      brain.generatePeerDialogueTurn(
        agent,
        agent,
        'Sprint sync',
        null,
        'Cash: Rp 1.000.000',
        'en'
      ),
    ]);

    assert.equal(reply1.source, 'llm');
    assert.equal(reply2.source, 'llm');
    assert.equal(peerTurn.source, 'fallback');
    assert.equal(maxObservedInFlight, 1);
    assert.equal(requestCount, 2);
  } finally {
    await new Promise<void>((resolve) => mockOllama.close(() => resolve()));
  }
});

test('HybridAiBrain streams Ollama /api/chat with 16K num_ctx and full project context on revisions', async () => {
  let capturedUrl = '';
  let capturedPayload: {
    stream?: boolean;
    keep_alive?: string;
    options?: { num_ctx?: number; num_predict?: number };
    messages?: Array<{ role: string; content: string }>;
  } = {};

  const mockOllamaNative = createServer((req, res) => {
    capturedUrl = req.url ?? '';
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      capturedPayload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as typeof capturedPayload;
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      const parts = [
        '===FILE: index.html===\n',
        '<!doctype html><html><body><h1>Revised UMKM</h1></body></html>\n',
        '===END_FILE===\n',
      ];
      let idx = 0;
      const sendNext = () => {
        if (idx < parts.length) {
          res.write(JSON.stringify({ message: { content: parts[idx] }, done: false }) + '\n');
          idx += 1;
          setTimeout(sendNext, 15);
        } else {
          res.end(
            JSON.stringify({
              message: { content: '' },
              done: true,
              prompt_eval_count: 120,
              eval_count: 45,
            }) + '\n'
          );
        }
      };
      sendNext();
    });
  });

  await new Promise<void>((resolve) => mockOllamaNative.listen(0, '127.0.0.1', resolve));
  const { port } = mockOllamaNative.address() as AddressInfo;

  try {
    const brain = new HybridAiBrain({
      mode: 'ollama_q4',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'qwen2.5-coder:7b',
    });

    const largeHtml = '<!doctype html><html><body>' + 'x'.repeat(4500) + 'MARKER_END</body></html>';
    const currentFiles: Record<string, string> = {
      'index.html': largeHtml,
      'styles.css': 'body{color:#fff}',
      'app.js': 'console.log(1);',
      'src/domain.mjs': 'export class AppStore {}',
      'src/server.mjs': 'export function createProductServer() {}',
      'tests/app.test.mjs': 'import test from "node:test";',
      'schema.sql': 'CREATE TABLE records (id INTEGER);',
      'db/init.sql': 'CREATE TABLE IF NOT EXISTS records (id SERIAL);',
      'package.json': '{"name":"umkm"}',
      '01-product-spec.md': '# Spec',
    };

    const revised = await brain.reviseProjectFiles(
      'umkm-compro',
      'UMKM Compro',
      'nodejs',
      currentFiles,
      'Update hero heading',
      'index.html',
      'id'
    );

    assert.equal(capturedUrl, '/api/chat');
    assert.equal(capturedPayload.stream, true);
    assert.equal(capturedPayload.keep_alive, '15m');
    assert.equal(capturedPayload.options?.num_ctx, 16384);
    assert.equal(capturedPayload.options?.num_predict, 7000);
    const userPrompt = capturedPayload.messages?.[1]?.content ?? '';
    assert.ok(userPrompt.includes('MARKER_END'), 'Expected >3200 char file not to be truncated');
    assert.ok(userPrompt.includes('db/init.sql'), 'Expected 9th/10th files in full context');
    assert.ok(revised?.files['index.html']?.includes('Revised UMKM'));
  } finally {
    await new Promise<void>((resolve) => mockOllamaNative.close(() => resolve()));
  }
});

test('Production server enforces security headers, readiness probe, traversal guard, and rate limit', async () => {
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    llmMode: 'offline_autopilot',
    rateLimitMax: 3,
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const readyRes = await fetch(`${baseUrl}/api/ready`);
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(readyRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(readyRes.headers.get('x-powered-by'), null);

    // Path traversal rejection
    const travRes = await fetch(`${baseUrl}/api/projects/demo/files/..%2Fsecret.txt`);
    assert.equal(travRes.status, 400);

    // Rate limit enforcement (limit = 3)
    for (let i = 0; i < 3; i++) {
      const okRes = await fetch(`${baseUrl}/api/simulation/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ speed: 1 }),
      });
      assert.equal(okRes.status, 200);
    }
    const limitedRes = await fetch(`${baseUrl}/api/simulation/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speed: 1 }),
    });
    assert.equal(limitedRes.status, 429);
  } finally {
    await srv.close();
  }
});

test('SQLite persists LLM settings across server restarts and enforces optional boardAuthToken', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'avc-auth-db-'));
  const dbPath = join(tmpDir, 'company.db');

  const srv1 = createVirtualCompanyServer({
    dbPath,
    tickMs: 100,
    boardAuthToken: 'super-secret-board-token',
    workspaceDir: tmpDir,
  });
  await new Promise<void>((resolve) => srv1.httpServer.listen(0, '127.0.0.1', resolve));
  const port1 = (srv1.httpServer.address() as AddressInfo).port;
  const base1 = `http://127.0.0.1:${port1}`;

  try {
    const authStat = await fetch(`${base1}/api/auth/status`);
    assert.equal(authStat.status, 200);
    const statJson = (await authStat.json()) as {
      required: boolean;
      authenticated: boolean;
    };
    assert.equal(statJson.required, true);
    assert.equal(statJson.authenticated, false);

    // Unauthorized mutation must be rejected with 401
    const unauthRes = await fetch(`${base1}/api/settings/llm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'claude_api', model: 'claude-3-7-sonnet-latest', apiKey: 'sk-ant-saved-1' }),
    });
    assert.equal(unauthRes.status, 401);

    // Authorized update persists into SQLite
    const authRes = await fetch(`${base1}/api/settings/llm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer super-secret-board-token',
      },
      body: JSON.stringify({
        mode: 'claude_api',
        model: 'claude-3-7-sonnet-latest',
        apiKey: 'sk-ant-saved-1',
      }),
    });
    assert.equal(authRes.status, 200);
  } finally {
    await srv1.close();
  }

  // Reboot server against same SQLite DB even with default env options -> restores saved LLM config
  const srv2 = createVirtualCompanyServer({
    dbPath,
    tickMs: 100,
    llmMode: 'ollama_q4',
    workspaceDir: tmpDir,
  });
  try {
    const status2 = srv2.brain.getStatus();
    assert.equal(status2.mode, 'claude_api');
    assert.equal(status2.model, 'claude-3-7-sonnet-latest');
    assert.equal(status2.hasApiKey, true);
  } finally {
    await srv2.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Multi-role login issues signed session tokens and enforces Client Portal read-only RBAC', async () => {
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    llmMode: 'offline_autopilot',
    boardAuthToken: 'board-secret-999',
    clientPortalToken: 'client-portal-123',
    clientAllowedSlugs: ['client-a-portal'],
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated /api/state rejected
    const unauthState = await fetch(`${baseUrl}/api/state`);
    assert.equal(unauthState.status, 401);

    // 2. Bad login rejected
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'wrong-passphrase' }),
    });
    assert.equal(badLogin.status, 401);

    // 3. Client Portal login yields read-only signed session
    const clientLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'client-portal-123' }),
    });
    assert.equal(clientLogin.status, 200);
    const clientAuth = (await clientLogin.json()) as {
      sessionToken: string;
      role: string;
      allowedSlugs: string[] | null;
    };
    assert.equal(clientAuth.role, 'client_viewer');
    assert.deepEqual(clientAuth.allowedSlugs, ['client-a-portal']);
    assert.ok(clientAuth.sessionToken.startsWith('avcs_'));

    // Client can read /api/state (redacted)
    const clientState = await fetch(`${baseUrl}/api/state`, {
      headers: { Authorization: `Bearer ${clientAuth.sessionToken}` },
    });
    assert.equal(clientState.status, 200);
    const redacted = (await clientState.json()) as { approvals: unknown[]; tickets: unknown[] };
    assert.equal(redacted.approvals.length, 0);
    assert.equal(redacted.tickets.length, 0);

    // Client cannot access unauthorized project invoice or perform Board mutations (403)
    const blockedInvoice = await fetch(
      `${baseUrl}/api/projects/other-secret-proj/invoice`,
      { headers: { Authorization: `Bearer ${clientAuth.sessionToken}` } }
    );
    assert.equal(blockedInvoice.status, 403);

    const blockedDirective = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${clientAuth.sessionToken}`,
      },
      body: JSON.stringify({ title: 'Unauthorized Client Command' }),
    });
    assert.equal(blockedDirective.status, 403);

    // 4. Board Admin login succeeds and allows directives
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'board-secret-999' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminAuth = (await adminLogin.json()) as { sessionToken: string; role: string };
    assert.equal(adminAuth.role, 'board_admin');

    const adminDir = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.sessionToken}`,
      },
      body: JSON.stringify({ title: 'Authorized Board Directive', createRealOutput: false }),
    });
    assert.equal(adminDir.status, 201);
  } finally {
    await srv.close();
  }
});
