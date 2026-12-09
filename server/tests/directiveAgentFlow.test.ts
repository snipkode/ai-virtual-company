import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';

test('new directive: Agent Code build auto-executes directly (no planner, no autonomous simulation)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-directive-agent-'));
  const fake = join(root, 'fake-agent');
  writeFileSync(fake, '#!/bin/sh\necho "fake-executed $*"\nprintf \'pong\' > hello.txt\nexit 0\n');
  chmodSync(fake, 0o755);

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    llmMode: 'offline_autopilot',
    workspaceDir: join(root, 'ws'),
    agentBinary: fake,
    // agentRunnerEnabled intentionally omitted: Agent Code must be auto-on.
    // autonomousSimulationEnabled intentionally omitted: simulation stays off.
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    assert.equal(srv.agentRunner.enabled, true);
    assert.equal((srv.simulation as unknown as { step?: unknown }).step, undefined);

    // A stale Board STOP must not wedge the Agent Code flow.
    srv.simulation.updateControl({ halted: true });

    const res = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Build Health Endpoint',
        description: 'Add GET /health returning ok',
      }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as {
      title: string;
      project: { slug: string; codegenStatus?: string } | null;
      analysis: string | null;
      analysisSource: string | null;
      agentTask: { id: string; slug: string | null; status: string; agent?: string } | null;
      agentTaskError: string | null;
    };

    assert.equal(body.agentTaskError, null);
    assert.equal((body as { analysis?: unknown }).analysis, undefined);
    assert.equal(body.agentTask?.agent, 'build');
    assert.ok(body.project?.slug);
    assert.notEqual(body.project?.codegenStatus, 'halted');
    assert.ok(body.agentTask, 'agent task auto-created');
    assert.equal(body.agentTask?.slug, body.project?.slug);

    // Fake agent finishes; poll its task to completion.
    const taskId = body.agentTask!.id;
    let status = body.agentTask!.status;
    for (let i = 0; i < 100 && status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const taskRes = await fetch(`${baseUrl}/api/agent/tasks/${taskId}`);
      const taskData = (await taskRes.json()) as { task: { status: string } };
      status = taskData.task.status;
    }
    assert.equal(status, 'done');

    // Execution task is a direct build with no planner analysis attached.
    const detailRes = await fetch(`${baseUrl}/api/agent/tasks/${taskId}`);
    const detail = (await detailRes.json()) as {
      task: { planAnalysis?: string; agent?: string };
      techStack?: string | null;
      git?: { branch: string | null; clean: boolean | null; changedFiles: string[] };
    };
    assert.equal(detail.task.planAnalysis, undefined);
    assert.equal(detail.task.agent, 'build');
    assert.equal(detail.techStack, 'nodejs');
    assert.ok(
      detail.git && Array.isArray(detail.git.changedFiles),
      'git status enriched on task detail'
    );

    // The plan stage itself is visible as its own task in the list.
    const tasksRes = await fetch(`${baseUrl}/api/agent/tasks`);
    const tasksData = (await tasksRes.json()) as {
      tasks: Array<{ agent?: string; status: string }>;
    };
    assert.ok(
      !tasksData.tasks.some((t) => t.agent === 'plan'),
      'no planner stage — build runs directly'
    );

    // Analysis was published to the comms feed.
    const msgs = (await (await fetch(`${baseUrl}/api/messages?limit=50`)).json()) as {
      messages: Array<{ content: string }>;
    };
    assert.ok(
      !msgs.messages.some((m) => m.content.includes('Brain Planner')),
      'no planner message in comms'
    );

    // Files the build agent wrote on disk are synced into the project snapshot.
    let syncedFiles: Array<{ filename: string }> = [];
    for (let i = 0; i < 50; i++) {
      const stateRes = await fetch(`${baseUrl}/api/state`);
      const stateData = (await stateRes.json()) as {
        projects: Array<{ slug: string; files: Array<{ filename: string }> }>;
      };
      syncedFiles =
        stateData.projects.find((p) => p.slug === body.project?.slug)?.files ?? [];
      if (syncedFiles.some((f) => f.filename === 'hello.txt')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(
      syncedFiles.some((f) => f.filename === 'hello.txt'),
      'agent-written file synced into project output'
    );

    // Directive progress is persisted server-side, not just derived in the UI.
    const persistedDirective = srv.simulation
      .getSnapshot()
      .directives.find((d) => d.title === 'Build Health Endpoint');
    assert.equal(persistedDirective?.progressPct, 100);

    // Synced output is verifiable and exportable through the existing endpoints.
    const verifyRes = await fetch(`${baseUrl}/api/projects/${body.project!.slug}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(verifyRes.status, 200);
    const zipRes = await fetch(`${baseUrl}/api/projects/${body.project!.slug}/export.zip`);
    assert.equal(zipRes.status, 200);
    assert.ok((await zipRes.arrayBuffer()).byteLength > 0);

    // SDLC stages advanced from the real agent outcomes.
    const sdlcProject = srv.simulation
      .getSnapshot()
      .projects.find((p) => p.slug === body.project?.slug);
    const reviewOf = (stage: string) =>
      sdlcProject?.reviews?.find((r) => r.stage === stage)?.decision;
    assert.equal(reviewOf('planning'), 'approved');
    assert.equal(reviewOf('implementation'), 'approved');
    assert.equal(reviewOf('code_review'), 'approved');

    // Auto-verification after build tracks QA & Security (and CTO release on pass).
    let qaDecision: string | undefined;
    for (let i = 0; i < 100; i++) {
      qaDecision = srv.simulation
        .getSnapshot()
        .projects.find((p) => p.slug === body.project?.slug)
        ?.reviews?.find((r) => r.stage === 'qa_security')?.decision;
      if (qaDecision && qaDecision !== 'pending') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(qaDecision === 'approved' || qaDecision === 'rejected', `qa_security tracked: ${qaDecision}`);
    if (qaDecision === 'approved') {
      assert.equal(reviewOf('release'), 'approved');
    }

    // QA keeps failing on the minimal fake project: bounded auto-fix retries
    // run, then the flow stops and escalates for manual intervention.
    let exhausted = false;
    for (let i = 0; i < 100; i++) {
      const page = (await (await fetch(`${baseUrl}/api/messages?limit=50`)).json()) as {
        messages: Array<{ content: string }>;
      };
      if (page.messages.some((m) => m.content.includes('manual intervention'))) {
        exhausted = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(exhausted, 'QA retry exhaustion is reported');
    const commsPage = (await (await fetch(`${baseUrl}/api/messages?limit=50`)).json()) as {
      messages: Array<{ content: string; fromAgentId: string }>;
    };
    assert.ok(
      commsPage.messages.some(
        (m) =>
          m.fromAgentId === 'cto' &&
          m.content.includes('Agent Code (') &&
          m.content.includes('fake-executed')
      ),
      'agent code response posted to comms chat'
    );
    const allTasks = (await (await fetch(`${baseUrl}/api/agent/tasks`)).json()) as {
      tasks: Array<{ slug: string | null; agent?: string; status: string }>;
    };
    assert.equal(
      allTasks.tasks.filter((t) => t.slug === body.project?.slug && t.agent === 'build').length,
      3,
      'initial build + 2 bounded QA fix retries'
    );

    // Live output reached the executor's monitor log and completion bubble.
    const ctoLive = srv.simulation.getSnapshot().agents.find((a) => a.id === 'cto');
    assert.ok(
      ctoLive?.logs?.some((l) => l.message.includes('fake-executed')),
      'agent monitor log streamed from build output'
    );
    assert.ok(
      ctoLive?.speechBubble?.includes('fake-executed'),
      'completion speech bubble shows the result'
    );

    // Executor agent (CTO) reflects the finished real task, then goes idle.
    const cto = srv.simulation.getSnapshot().agents.find((a) => a.id === 'cto');
    assert.equal(cto?.activity, 'idle');
    assert.match(cto?.statusNote ?? '', /complete/i);
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
