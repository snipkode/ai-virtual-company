import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createVirtualCompanyServer } from '../src/app.js';

test('REST API and WebSocket telemetry endpoints work end-to-end', async () => {
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    requireHumanBoardApproval: true,
    llmMode: 'ollama_q4',
    llmBaseUrl: 'http://localhost:11434/v1',
    llmModel: 'qwen2.5-coder:3b',
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean; llmMode: string };
    assert.equal(health.ok, true);
    assert.equal(health.llmMode, 'ollama_q4');

    // 1b. Switch brain settings cleanly between ollama_q4 and offline_autopilot
    const llmUpdateRes = await fetch(`${baseUrl}/api/settings/llm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'offline_autopilot',
        model: 'qwen2.5-coder:3b',
      }),
    });
    assert.equal(llmUpdateRes.status, 200);
    const llmStatus = (await llmUpdateRes.json()) as { mode: string; model: string };
    assert.equal(llmStatus.mode, 'offline_autopilot');
    assert.equal(llmStatus.model, 'qwen2.5-coder:3b');

    // 2. WebSocket initial snapshot
    const wsSnapshot = await new Promise<{ type: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString()) as { type: string };
        ws.close();
        resolve(parsed);
      });
      ws.on('error', reject);
    });
    assert.equal(wsSnapshot.type, 'snapshot');

    // 3. Issue directive
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Build Real-Time Fraud Guard',
        description: 'End-to-end anomaly detection service',
        priority: 'critical',
        budgetUsd: 12000,
      }),
    });
    assert.equal(dirRes.status, 201);
    const directive = (await dirRes.json()) as { title: string };
    assert.equal(directive.title, 'Build Real-Time Fraud Guard');

    // 4. Direct agent chat
    const chatRes = await fetch(`${baseUrl}/api/agents/cto/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Give me an architecture update.' }),
    });
    assert.equal(chatRes.status, 200);
    const chatData = (await chatRes.json()) as { reply: string };
    assert.ok(chatData.reply.length > 0);

    // 5. Simulation speed & language toggle control
    const ctrlRes = await fetch(`${baseUrl}/api/simulation/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speed: 2, paused: false, language: 'id' }),
    });
    assert.equal(ctrlRes.status, 200);
    const ctrlData = (await ctrlRes.json()) as {
      config: { speed: number; language: string };
    };
    assert.equal(ctrlData.config.speed, 2);
    assert.equal(ctrlData.config.language, 'id');
    assert.ok(
      (ctrlData as unknown as { messages: Array<{ content: string }> }).messages.some(
        (m) => m.content.includes('Bahasa Indonesia')
      ),
      'Expected CEO language switch announcement in Indonesian'
    );

    // 6. Indonesian offline chat reply check
    const idChatRes = await fetch(`${baseUrl}/api/agents/ceo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Bagaimana status perusahaan?', language: 'id' }),
    });
    assert.equal(idChatRes.status, 200);
    const idChatData = (await idChatRes.json()) as { reply: string };
    assert.match(idChatData.reply, /Laporan langsung/);
  } finally {
    await srv.close();
  }
});
