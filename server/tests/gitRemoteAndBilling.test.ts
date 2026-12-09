import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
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

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    requireHumanBoardApproval: false,
    llmMode: 'offline_autopilot',
    workspaceDir,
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
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
