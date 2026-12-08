import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
