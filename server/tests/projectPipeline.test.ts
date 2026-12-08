import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';

test('RealProject pipeline builds landing page on disk, passes QA/Security, serves preview, and captures leads', async () => {
  const tmpWorkspace = mkdtempSync(join(tmpdir(), 'avc-proj-'));
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    requireHumanBoardApproval: false,
    llmMode: 'offline_autopilot',
    workspaceDir: tmpWorkspace,
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const launchRes = await fetch(`${baseUrl}/api/projects/launch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'NovaPulse Demo Landing',
        template: 'landing_page',
      }),
    });
    assert.equal(launchRes.status, 201);
    const launched = (await launchRes.json()) as {
      project: { slug: string; previewUrl: string };
    };
    const { slug, previewUrl } = launched.project;

    // Advance simulation at 4x speed until all stages build, verify, and deploy live
    srv.simulation.updateControl({ speed: 4 });
    for (let i = 0; i < 200; i++) {
      srv.simulation.step(0.25);
      const prj = srv.simulation
        .getSnapshot()
        .projects.find((p) => p.slug === slug);
      if (prj?.stage === 'live') break;
    }

    const finalProject = srv.simulation
      .getSnapshot()
      .projects.find((p) => p.slug === slug);
    assert.ok(finalProject, 'Expected project in snapshot');
    assert.equal(finalProject.stage, 'live');
    assert.equal(finalProject.qaPassed, true);
    assert.equal(finalProject.securityPassed, true);
    assert.ok(
      finalProject.files.some((f) => f.filename === 'index.html'),
      'Expected index.html generated on disk'
    );
    assert.ok(
      finalProject.files.some((f) => f.filename === '05-qa-report.md'),
      'Expected QA report generated on disk'
    );

    // Verify generated HTML is served live at /preview/<slug>/index.html
    const htmlRes = await fetch(`${baseUrl}${previewUrl}`);
    assert.equal(htmlRes.status, 200);
    const htmlText = await htmlRes.text();
    assert.match(htmlText, /NovaPulse Demo Landing/);

    // Verify waitlist lead submission API
    const leadRes = await fetch(`${baseUrl}/api/projects/${slug}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'founder@novapulse.ai' }),
    });
    assert.equal(leadRes.status, 201);
    const leadData = (await leadRes.json()) as {
      ok: boolean;
      leadsCaptured: number;
    };
    assert.equal(leadData.ok, true);
    assert.equal(leadData.leadsCaptured, 1);
  } finally {
    await srv.close();
    rmSync(tmpWorkspace, { recursive: true, force: true });
  }
});
