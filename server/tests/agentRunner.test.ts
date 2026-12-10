import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  AgentRunner,
  AgentTaskError,
  type AgentTaskEvent,
  type AgentTaskStatus,
} from '../src/agentRunner.js';

function makeFakeAgent(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

async function waitForStatus(
  runner: AgentRunner,
  id: string,
  want: AgentTaskStatus,
  timeoutMs = 10000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (runner.get(id)?.status === want) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`task ${id} did not reach status ${want} (now ${runner.get(id)?.status})`);
}

function throwsStatus(fn: () => unknown, status: number): void {
  assert.throws(fn, (err: unknown) => err instanceof AgentTaskError && err.status === status);
}

test('agent runner is enabled by default and disabled only when explicitly off', () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const defaultRunner = new AgentRunner({ binary: '/bin/echo', workspaceRoot: root });
    assert.equal(defaultRunner.enabled, true);
    const runner = new AgentRunner({ enabled: false, binary: '/bin/echo', workspaceRoot: root });
    assert.equal(runner.enabled, false);
    throwsStatus(() => runner.createTask({ prompt: 'hello' }), 503);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner validates prompt, slug, model and agent', () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const runner = new AgentRunner({ enabled: true, binary: '/bin/echo', workspaceRoot: root });
    throwsStatus(() => runner.createTask({ prompt: '   ' }), 400);
    throwsStatus(() => runner.createTask({ prompt: 'x'.repeat(8001) }), 400);
    throwsStatus(() => runner.createTask({ prompt: 'hi', slug: '../evil' }), 400);
    throwsStatus(() => runner.createTask({ prompt: 'hi', slug: 'a/b' }), 400);
    throwsStatus(() => runner.createTask({ prompt: 'hi', model: '--auto' }), 400);
    throwsStatus(() => runner.createTask({ prompt: 'hi', agent: '../evil' }), 400);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner spawns the binary, streams lines and completes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const fake = makeFakeAgent(
      root,
      'fake-agent',
      ['echo "args: $@"', 'echo "fake-agent-start"', 'echo \'{"type":"step","message":"working"}\'', 'echo "fake-agent-done"'].join('\n')
    );
    const updates: Array<{ status: string }> = [];
    const runner = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      onTaskUpdate: (task) => updates.push({ status: task.status }),
    });
    const task = runner.createTask({
      prompt: 'build a demo',
      slug: 'demo',
      planAnalysis: 'PLAN-XYZ: scaffold then implement',
    });
    assert.equal(task.planAnalysis, 'PLAN-XYZ: scaffold then implement');
    assert.equal(task.agent, undefined);
    assert.equal(task.status, 'running');
    assert.ok(existsSync(join(root, 'demo')), 'slug workspace dir created');

    const events: AgentTaskEvent[] = [];
    const unsubscribe = runner.subscribe(task.id, (e) => events.push(e));
    await waitForStatus(runner, task.id, 'done');
    unsubscribe?.();

    const detail = runner.getDetail(task.id);
    assert.equal(detail?.task.exitCode, 0);
    assert.equal(detail?.task.error, null);
    const texts = detail?.lines.map((l) => l.text) ?? [];
    assert.ok(
      texts.some((t) => t.includes(join(root, 'demo'))),
      `agent received slug workspace instruction: ${texts.join(' | ')}`
    );
    assert.ok(texts.includes('fake-agent-start'), `lines: ${texts.join(' | ')}`);
    assert.ok(texts.includes('fake-agent-done'));
    const jsonLine = detail?.lines.find((l) => l.data && typeof l.data === 'object');
    assert.deepEqual(jsonLine?.data, { type: 'step', message: 'working' });
    assert.ok(events.some((e) => e.type === 'status' && e.task.status === 'done'));
    assert.ok(events.some((e) => e.type === 'snapshot'));
    assert.equal(updates[0]?.status, 'running');
    assert.equal(updates[updates.length - 1]?.status, 'done');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner coalesces streaming text parts and extracts readable text', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const fake = makeFakeAgent(
      root,
      'stream-agent',
      [
        'echo \'{"type":"message.part.updated","part":{"id":"p1","type":"text","text":"Hello "}}\'',
        'echo \'{"type":"message.part.updated","part":{"id":"p1","type":"text","text":"Hello world"}}\'',
        'echo \'{"type":"message.part.updated","part":{"id":"p2","type":"text","text":"Second part"}}\'',
        'echo \'{"type":"tool_use","part":{"id":"t1","type":"tool","tool":"bash","state":{"status":"completed","input":{"command":"npm test"}}}}\'',
        'echo \'{"type":"tool_use","part":{"partID":"t2","toolName":"edit","state":{"status":"completed","input":{"filePath":"src/x.ts"}}}}\'',
      ].join('\n')
    );
    const streamed: string[] = [];
    const runner = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      onLine: (_task, line) => streamed.push(line.text),
    });
    const run = await runner.runTaskAndCollect({ prompt: 'stream please', slug: 'demo' });
    assert.ok(streamed.some((t) => t.includes('Hello world')), 'onLine received streamed text');
    assert.equal(run.task.status, 'done');
    assert.ok(run.output.includes('Hello world'), `output: ${run.output}`);
    assert.ok(run.output.includes('Second part'));
    assert.ok(!run.output.includes('message.part.updated'), 'no raw JSON envelopes in output');
    const detail = runner.getDetail(run.task.id);
    const p1Lines = (detail?.lines ?? []).filter(
      (l) =>
        (l.data as { part?: { id?: string } } | undefined)?.part?.id === 'p1'
    );
    assert.equal(p1Lines.length, 1);
    assert.equal(p1Lines[0]?.text, 'Hello world');
    const toolLine = detail?.lines.find(
      (l) => (l.data as { part?: { id?: string } } | undefined)?.part?.id === 't1'
    );
    assert.equal(toolLine?.text, 'bash: npm test · completed');
    const toolLine2 = detail?.lines.find(
      (l) => (l.data as { part?: { partID?: string } } | undefined)?.part?.partID === 't2'
    );
    assert.equal(toolLine2?.text, 'edit: src/x.ts · completed');
    const finalText = runner.getTaskFinalText(run.task.id);
    assert.ok(finalText.includes('Hello world'));
    assert.ok(!finalText.includes('message.part.updated'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner cancels a running task and enforces concurrency', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const fake = makeFakeAgent(root, 'slow-agent', 'echo "slow-start"\nexec sleep 60');
    const runner = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      maxConcurrent: 1,
    });
    const task = runner.createTask({ prompt: 'long task' });
    throwsStatus(() => runner.createTask({ prompt: 'second' }), 429);

    const cancelled = runner.cancel(task.id);
    assert.ok(cancelled);
    await waitForStatus(runner, task.id, 'cancelled');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner resumes a dead task in the same OpenCode session', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const fake = makeFakeAgent(
      root,
      'session-agent',
      'echo \'{"type":"message.part.updated","sessionID":"ses_test123","part":{"id":"p1","type":"text","text":"hi"}}\'\necho "$@"\nexit 7'
    );
    const runner = new AgentRunner({ enabled: true, binary: fake, workspaceRoot: root });
    const first = runner.createTask({ prompt: 'first attempt', slug: 'demo' });
    await waitForStatus(runner, first.id, 'error');
    assert.equal(runner.get(first.id)?.sessionId, 'ses_test123');

    const retried = runner.retryTask(first.id);
    assert.equal(retried.resumedFromTaskId, first.id);
    assert.equal(retried.sessionId, 'ses_test123');
    await waitForStatus(runner, retried.id, 'error');
    const retriedDetail = runner.getDetail(retried.id);
    const argsLine = retriedDetail?.lines.map((l) => l.text).find((t) => t.includes('--session'));
    assert.ok(argsLine?.includes('--session ses_test123'), `args: ${argsLine}`);

    const forked = runner.retryTask(first.id, { fork: true, prompt: 'branch off' });
    assert.equal(forked.resumedFromTaskId, first.id);
    await waitForStatus(runner, forked.id, 'error');
    const forkDetail = runner.getDetail(forked.id);
    const forkArgs = forkDetail?.lines.map((l) => l.text).find((t) => t.includes('--fork'));
    assert.ok(forkArgs?.includes('--fork'), `fork args: ${forkArgs}`);

    assert.throws(() => runner.retryTask('agt_missing'), /Task not found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner persists tasks and restores them after restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const saved: Array<{ id: string; status: string; sessionId?: string }> = [];
    const fake = makeFakeAgent(
      root,
      'persist-agent',
      'echo \'{"type":"message.part.updated","sessionID":"ses_keepme","part":{"id":"p1","type":"text","text":"persisted hi"}}\''
    );
    const first = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      persist: (t) => saved.push({ id: t.id, status: t.status, sessionId: t.sessionId }),
    });
    const task = first.createTask({ prompt: 'keep me', slug: 'demo' });
    await waitForStatus(first, task.id, 'done');
    assert.ok(saved.some((s) => s.id === task.id && s.status === 'done' && s.sessionId === 'ses_keepme'));

    const latestById = new Map(saved.map((s) => [s.id, s]));
    const restored = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      initialTasks: [...latestById.values()].map((s) => ({
        id: s.id,
        prompt: 'keep me',
        slug: 'demo',
        cwd: root,
        status: s.status as never,
        startedAt: Date.now(),
        endedAt: Date.now(),
        exitCode: 0,
        error: null,
        sessionId: s.sessionId,
        agent: 'build',
        lineCount: 1,
        lines: [{ stream: 'stdout' as const, text: 'persisted hi', at: Date.now() }],
        payload: 'keep me',
      })) as never,
    });
    const got = restored.get(task.id);
    assert.equal(got?.status, 'done');
    assert.equal(got?.sessionId, 'ses_keepme');
    assert.equal(restored.getDetail(task.id)?.lines.length, 1);

    // A task found 'running' in storage (server died mid-run) restores as
    // interrupted/error and keeps its session for retry.
    const interruptedRunner = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      initialTasks: [
        {
          id: 'agt_interrupted',
          prompt: 'was running',
          slug: 'demo',
          cwd: root,
          status: 'running',
          startedAt: Date.now(),
          endedAt: null,
          exitCode: null,
          error: null,
          sessionId: 'ses_keepme',
          agent: 'build',
          lineCount: 0,
          lines: [],
          payload: 'was running',
        } as never,
      ],
    });
    const interrupted = interruptedRunner.get('agt_interrupted');
    assert.equal(interrupted?.status, 'error');
    assert.match(interrupted?.error ?? '', /interrupted/);
    const retried = interruptedRunner.retryTask('agt_interrupted');
    assert.equal(retried.sessionId, 'ses_keepme');
    await waitForStatus(interruptedRunner, retried.id, 'done');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner cancel kills the whole process group (no orphan grandchildren)', async () => {
  if (process.platform === 'win32') return;
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const pidFile = join(root, 'grandchild.pid');
    const fake = makeFakeAgent(
      root,
      'spawning-agent',
      `sleep 60 &\necho $! > ${pidFile}\nwait`
    );
    const runner = new AgentRunner({ enabled: true, binary: fake, workspaceRoot: root });
    const task = runner.createTask({ prompt: 'spawn and hang' });

    let grandchildPid = NaN;
    for (let i = 0; i < 50; i++) {
      try {
        grandchildPid = Number(readFileSync(pidFile, 'utf-8').trim());
        if (grandchildPid) break;
      } catch { /* not written yet */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0, 'grandchild pid recorded');

    runner.cancel(task.id);
    await waitForStatus(runner, task.id, 'cancelled');

    let alive = true;
    for (let i = 0; i < 50; i++) {
      try {
        process.kill(grandchildPid, 0);
      } catch {
        alive = false;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (alive) {
      try { process.kill(grandchildPid, 'SIGKILL'); } catch { /* already gone */ }
    }
    assert.equal(alive, false, `grandchild ${grandchildPid} must not survive cancel`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner times out a hung task', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const fake = makeFakeAgent(root, 'slow-agent', 'exec sleep 60');
    const runner = new AgentRunner({
      enabled: true,
      binary: fake,
      workspaceRoot: root,
      timeoutMs: 700,
    });
    const task = runner.createTask({ prompt: 'hang' });
    await waitForStatus(runner, task.id, 'error');
    assert.match(runner.get(task.id)?.error ?? '', /timed out/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agent runner reports spawn failure and unknown ids', async () => {
  const root = mkdtempSync(join(tmpdir(), 'avc-agent-'));
  try {
    const runner = new AgentRunner({
      enabled: true,
      binary: join(root, 'does-not-exist-binary'),
      workspaceRoot: root,
    });
    const task = runner.createTask({ prompt: 'will fail to spawn' });
    await waitForStatus(runner, task.id, 'error');
    assert.match(runner.get(task.id)?.error ?? '', /Failed to start/);

    assert.equal(runner.get('agt_missing'), null);
    assert.equal(runner.getDetail('agt_missing'), null);
    assert.equal(runner.cancel('agt_missing'), null);
    assert.equal(runner.subscribe('agt_missing', () => {}), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
