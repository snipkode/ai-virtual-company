import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createVirtualCompanyServer } from '../src/app.js';

const execFileAsync = promisify(execFile);

test('Git remote push pushes main branch to a bare Git remote and generates localized IDR/USD Client Invoice', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'avc-git-remote-'));
  const bareRepoDir = join(tmpDir, 'remote.git');
  const workspaceDir = join(tmpDir, 'workspace');

  await execFileAsync('git', ['init', '--bare', '-b', 'main', bareRepoDir]);

  const fakeAgent = join(tmpDir, 'fake-agent');
  writeFileSync(
    fakeAgent,
    '#!/bin/sh\nprintf \'# app\\n\' > README.md\nprintf \'{"name":"x"}\\n\' > package.json\necho fake-build-done\nexit 0\n'
  );
  chmodSync(fakeAgent, 0o755);

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    requireHumanBoardApproval: false,
    llmMode: 'offline_autopilot',
    workspaceDir,
    agentBinary: fakeAgent,
    proxyBaseDomain: 'clients.example.com',
    billingWebhookSecret: 'webhook-hmac-secret',
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'AI Helpdesk Enterprise',
        description: 'Build a containerized Node/Python portal with ticketing.',
        priority: 'high',
        budgetUsd: 5000,
        createRealOutput: true,
      }),
    });
    assert.equal(dirRes.status, 201);
    const created = (await dirRes.json()) as {
      project: { slug: string } | null;
    };
    const slug = created.project?.slug;
    assert.ok(slug);

    // Wait for the Agent Code build to finish before exercising git push.
    for (let i = 0; i < 100; i++) {
      const tasksRes = await fetch(`${baseUrl}/api/agent/tasks`);
      const tasksData = (await tasksRes.json()) as {
        tasks: Array<{ slug: string | null; agent?: string; status: string }>;
      };
      const build = tasksData.tasks.find((t) => t.slug === slug && t.agent === 'build');
      if (build?.status === 'done') break;
      if (i === 99) assert.fail('Agent Code build task did not complete');
      await new Promise((r) => setTimeout(r, 100));
    }

    // Invalid remote rejection check
    const badPushRes = await fetch(`${baseUrl}/api/projects/${slug}/git-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remoteUrl: '' }),
    });
    assert.equal(badPushRes.status, 400);

    // Push initialized main branch to our local bare remote
    const pushRes = await fetch(`${baseUrl}/api/projects/${slug}/git-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remoteUrl: bareRepoDir }),
    });
    const pushBody = (await pushRes.json()) as {
      ok: boolean;
      output?: string;
      project?: { gitRepo?: { remoteUrl?: string } };
    };
    const isWinSandboxMsysBlock =
      pushRes.status === 400 &&
      typeof pushBody.output === 'string' &&
      pushBody.output.includes('NtCreateDirectoryObject');

    if (!isWinSandboxMsysBlock) {
      assert.equal(pushRes.status, 200, `Expected git-push 200 but got ${pushRes.status}: ${pushBody.output}`);
      assert.equal(pushBody.ok, true, pushBody.output);
      assert.equal(pushBody.project?.gitRepo?.remoteUrl, bareRepoDir);

      // Confirm commits actually landed inside the bare remote repository
      const { stdout } = await execFileAsync('git', [
        '--git-dir',
        bareRepoDir,
        'rev-list',
        '--count',
        'main',
      ]);
      assert.ok(Number(stdout.trim()) >= 1);
    }

    // Confirm Docker stats & prune endpoints respond cleanly
    const statsRes = await fetch(`${baseUrl}/api/projects/${slug}/docker-stats`);
    assert.equal(statsRes.status, 200);
    const pruneRes = await fetch(`${baseUrl}/api/docker/prune`, { method: 'POST' });
    assert.equal(pruneRes.status, 200);

    // Confirm Invoice endpoint formats amounts cleanly in IDR & USD
    const invIdr = await fetch(`${baseUrl}/api/projects/${slug}/invoice?currency=IDR`);
    assert.equal(invIdr.status, 200);
    assert.match(invIdr.headers.get('content-disposition') ?? '', /-invoice\.md/);
    const idrMd = await invIdr.text();
    assert.match(idrMd, /Rp /);

    const invUsd = await fetch(`${baseUrl}/api/projects/${slug}/invoice?currency=USD&format=json`);
    assert.equal(invUsd.status, 200);
    const usdJson = (await invUsd.json()) as { currency: string; totalFormatted: string };
    assert.equal(usdJson.currency, 'USD');
    assert.match(usdJson.totalFormatted, /^\$/);

    // Issue persistent checkout invoice -> verify /pay/:id + reverse proxy files + HMAC webhook settlement
    const cashBefore = srv.simulation.getSnapshot().financials.cashBalanceUsd;
    const chkRes = await fetch(`${baseUrl}/api/projects/${slug}/invoice/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'IDR', provider: 'midtrans' }),
    });
    assert.equal(chkRes.status, 201);
    const checkoutInv = (await chkRes.json()) as {
      id: string;
      amountUsd: number;
      status: string;
      paymentUrl: string;
    };
    assert.equal(checkoutInv.status, 'unpaid');

    const payPageRes = await fetch(`${baseUrl}${checkoutInv.paymentUrl}`);
    assert.equal(payPageRes.status, 200);
    assert.match(await payPageRes.text(), /Complete Payment Now/);

    // Invalid webhook signature rejected cleanly
    const badHook = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-avc-signature': 'invalid-sig' },
      body: JSON.stringify({ invoiceId: checkoutInv.id, status: 'paid' }),
    });
    assert.equal(badHook.status, 401);

    // Valid HMAC webhook settles invoice & credits company cash balance
    const sig = createHmac('sha256', 'webhook-hmac-secret')
      .update(`${checkoutInv.id}:paid`)
      .digest('hex');
    const okHook = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-avc-signature': sig },
      body: JSON.stringify({ invoiceId: checkoutInv.id, status: 'paid' }),
    });
    assert.equal(okHook.status, 200);
    const cashAfter = srv.simulation.getSnapshot().financials.cashBalanceUsd;
    assert.equal(cashAfter, cashBefore + checkoutInv.amountUsd);

    // Triggering verify generates deploy/Caddyfile & deploy/nginx.conf reverse proxy specs
    await fetch(`${baseUrl}/api/projects/${slug}/verify`, { method: 'POST' });
    const caddyRes = await fetch(`${baseUrl}/api/projects/${slug}/files/deploy/Caddyfile`);
    assert.equal(caddyRes.status, 200);
    const caddyJson = (await caddyRes.json()) as { content: string };
    assert.match(caddyJson.content, /clients\.example\.com/);
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
