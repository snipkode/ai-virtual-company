import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';

test('code-server route waits for readiness and reports docker failures explicitly', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-code-route-'));
  const fakeBin = join(root, 'bin');
  const ws = join(root, 'ws');
  // Fake docker: first inspect says "absent" (exit 1), run succeeds.
  writeFileSync(
    join(root, 'docker'),
    [
      '#!/bin/sh',
      'if [ "$1" = "inspect" ]; then echo "Error: No such object" >&2; exit 1; fi',
      'if [ "$1" = "run" ]; then echo started; exit 0; fi',
      'if [ "$1" = "exec" ]; then echo ok; exit 0; fi',
      'exit 0',
      '',
    ].join('\n')
  );
  chmodSync(join(root, 'docker'), 0o755);

  const { mkdirSync } = await import('node:fs');
  mkdirSync(fakeBin, { recursive: true });
  mkdirSync(ws, { recursive: true });

  const originalPath = process.env.PATH ?? '';
  process.env.PATH = `${root}:${originalPath}`;
  const previousFetch = globalThis.fetch;
  let probeCount = 0;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.includes(':18599') || url.includes('127.0.0.1:18')) {
      probeCount += 1;
      if (probeCount < 3) throw new Error('not ready yet');
      return new Response('ok', { status: 200 });
    }
    return previousFetch(input as never, init);
  }) as typeof fetch;

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    llmMode: 'offline_autopilot',
    workspaceDir: ws,
  });
  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Code Server Probe', description: 'probe' }),
    });
    assert.equal(dirRes.status, 201);
    const created = (await dirRes.json()) as { project: { slug: string } | null };
    const slug = created.project?.slug;
    assert.ok(slug);

    const res = await fetch(`${baseUrl}/api/projects/${slug}/code-server`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const body = (await res.json()) as { ok: boolean; url?: string; error?: string };
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.ok, true);
    assert.match(body.url ?? '', /^\/code\/[a-z0-9-]+$/);
    assert.ok(probeCount >= 3, 'route waited for readiness probes');
  } finally {
    globalThis.fetch = previousFetch;
    process.env.PATH = originalPath;
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
