import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';

test('comms command executes via Agent Code and replies in chat', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-command-'));
  const fake = join(root, 'fake-agent');
  writeFileSync(fake, '#!/bin/sh\necho "fake-executed $*"\nexit 0\n');
  chmodSync(fake, 0o755);

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    llmMode: 'offline_autopilot',
    workspaceDir: join(root, 'ws'),
    agentBinary: fake,
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const res = await fetch(`${baseUrl}/api/agent/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'run smoke command',
        agent: 'build',
        announceTo: 'cto',
      }),
    });
    assert.equal(res.status, 202);
    const created = (await res.json()) as {
      task: { id: string; agent?: string; status: string };
    };
    assert.equal(created.task.agent, 'build');

    type Msg = { fromAgentId: string; toAgentId: string; channel: string; content: string };
    const fetchMessages = async (): Promise<Msg[]> => {
      const page = (await (await fetch(`${baseUrl}/api/messages?limit=50`)).json()) as {
        messages: Msg[];
      };
      return page.messages;
    };

    // The command itself is echoed into comms as the board user's message.
    const command = (await fetchMessages()).find(
      (m) => m.fromAgentId === 'board_user' && m.content.includes('run smoke command')
    );
    assert.ok(command, 'command posted to comms');
    assert.equal(command?.toAgentId, 'cto');
    assert.equal(command?.channel, 'direct');

    // Task completes and its readable response comes back as a chat message.
    let status = created.task.status;
    for (let i = 0; i < 100 && status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const detail = (await (
        await fetch(`${baseUrl}/api/agent/tasks/${created.task.id}`)
      ).json()) as { task: { status: string } };
      status = detail.task.status;
    }
    assert.equal(status, 'done');

    let reply: Msg | undefined;
    for (let i = 0; i < 100; i++) {
      reply = (await fetchMessages()).find(
        (m) => m.fromAgentId === 'cto' && m.content.includes('fake-executed')
      );
      if (reply) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(reply?.content.includes('Agent Code ('), 'result posted back to comms chat');
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
