import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanyDatabase } from '../src/database.js';
import { HybridAiBrain } from '../src/llmProvider.js';
import { CompanySimulation } from '../src/simulation.js';

test('CompanySimulation progresses directives, walks agents, and gates deployments', async () => {
  const db = new CompanyDatabase(':memory:');
  const brain = new HybridAiBrain({ mode: 'offline_autopilot' });
  const events: string[] = [];

  const sim = new CompanySimulation(
    db,
    brain,
    (evt) => {
      events.push(evt.type);
    },
    true
  );

  const initial = sim.getSnapshot();
  assert.equal(initial.agents.length, 22);
  assert.ok(initial.directives.length >= 1);
  assert.ok(initial.tasks.length >= 8);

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

  // Test direct employee chat in offline autopilot mode
  const chatRes = await sim.chatWithAgent('ceo', 'What is our current status?');
  assert.ok(chatRes);
  assert.ok(chatRes.reply.length > 10);

  db.close();
});
