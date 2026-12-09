import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CompanyDatabase } from '../src/database.js';
import { HybridAiBrain } from '../src/llmProvider.js';
import { CompanySimulation } from '../src/simulation.js';

test('CompanySimulation starts clean with zero hardcoded tasks and executes Board Directives', async () => {
  const db = new CompanyDatabase(':memory:');
  const brain = new HybridAiBrain({ mode: 'offline_autopilot' });
  const tmpWorkspace = mkdtempSync(join(tmpdir(), 'avc-sim-'));
  const events: string[] = [];
  let sim: CompanySimulation | null = null;

  try {
    sim = new CompanySimulation(
      db,
      brain,
      (evt) => {
        events.push(evt.type);
      },
      true,
      tmpWorkspace,
      false
    );

    const initial = sim.getSnapshot();
    assert.equal(initial.agents.length, 25);
    assert.ok(initial.agents.some((a) => a.department === 'compliance'));
    assert.equal(initial.config.autopilotEnabled, false);
    assert.equal(initial.directives.length, 0);
    assert.equal(initial.tasks.length, 0);
    assert.equal(initial.tickets.length, 0);

    // Issue a real directive from Board Observer
    sim.issueDirective({
      title: 'Build Customer Invoice Portal',
      description: 'Web portal for customer billing and PDF receipts.',
      priority: 'high',
      budgetUsd: 8000,
      createRealOutput: true,
    });

    const afterDirective = sim.getSnapshot();
    assert.equal(afterDirective.directives.length, 1);
    assert.equal(afterDirective.tasks.length, 9);
    assert.ok(afterDirective.tasks.some((tk) => tk.domain === 'compliance'));

    const project = afterDirective.projects[0];
    assert.ok(project);
    assert.equal(project.reviews?.length, 8);
    assert.equal(
      project.reviews?.find((r) => r.stage === 'board_approval')?.decision,
      'approved'
    );
    assert.equal(
      project.reviews?.find((r) => r.stage === 'architecture')?.decision,
      'approved'
    );
    assert.ok(project.services?.some((s) => s.kind === 'database'));
    assert.ok(project.services?.some((s) => s.kind === 'cache'));
    assert.equal(project.database?.engine, 'postgres');
    assert.ok(project.files.some((f) => f.filename === 'docker-compose.yml'));
    assert.ok(project.files.some((f) => f.filename === 'db/init.sql'));
    assert.ok(project.files.some((f) => f.filename === '.env.example'));

    // Speed up and advance ticks until an approval gate appears or tasks complete
    sim.updateControl({ speed: 4 });
    for (let i = 0; i < 120; i++) {
      sim.step(0.25);
    }

    const mid = sim.getSnapshot();
    assert.ok(events.includes('tick'));
    assert.ok(mid.config.tickCount >= 120);

    // Check if any pending approval was generated and approve it
    const pending = mid.approvals.find((a) => a.status === 'pending');
    if (pending) {
      const decided = sim.decideApproval(pending.id, 'approved', 'Test Board');
      assert.equal(decided?.status, 'approved');
    }

    // Test direct employee chat in offline autopilot mode, active currency, and real-time work logs
    const chatRes = await sim.chatWithAgent('ceo', 'What is our current status?');
    assert.ok(chatRes);
    assert.ok(chatRes.reply.length > 10);
    assert.ok(events.includes('agent_log'));
    const ceoAfterChat = sim.getSnapshot().agents.find((a) => a.id === 'ceo');
    assert.ok((ceoAfterChat?.logs?.length ?? 0) >= 1);

    // Verify AI financial chat respects IDR vs USD currency selection
    const cfoIdr = await sim.chatWithAgent('cfo', 'Bagaimana status budget saat ini?', 'id', 'IDR');
    assert.ok(cfoIdr?.reply.includes('Rp '));
    sim.updateControl({ currency: 'USD' });
    const cfoUsd = await sim.chatWithAgent('cfo', 'What is our current budget status?', 'en');
    assert.ok(cfoUsd?.reply.includes('$'));

    // Verify legacy DB snapshots without appearance/gender migrate cleanly on reload
    const legacyState = db.loadState()!;
    legacyState.agents = legacyState.agents.map((a) => {
      const stripped = { ...a } as Record<string, unknown>;
      delete stripped.appearance;
      delete stripped.gender;
      return stripped as unknown as typeof a;
    });
    db.saveState(legacyState);

    const reloadedSim = new CompanySimulation(db, brain, () => {}, true, tmpWorkspace, false);
    const reloadedCeo = reloadedSim.getSnapshot().agents.find((a) => a.id === 'ceo');
    assert.equal(reloadedCeo?.gender, 'female');
    assert.equal(reloadedCeo?.appearance.hairStyle, 'sleek_bun');
    await reloadedSim.drainAndDispose();
  } finally {
    await sim?.drainAndDispose();
    db.close();
    rmSync(tmpWorkspace, { recursive: true, force: true });
  }
});
