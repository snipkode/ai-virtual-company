import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createVirtualCompanyServer } from '../src/app.js';

test('chat messages paginate older from the latest 5', async () => {
  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100000,
    requireHumanBoardApproval: true,
    llmMode: 'offline_autopilot',
  });
  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    type PostFn = (from: string, to: string, channel: string, content: string) => void;
    const post = (srv.simulation as unknown as { postMessage: PostFn }).postMessage.bind(
      srv.simulation
    );
    for (let i = 1; i <= 12; i++) {
      const channel = i % 2 === 0 ? 'executive' : 'direct';
      post('ceo', 'all', channel, `seeded-msg-${String(i).padStart(2, '0')}`);
    }

    // Snapshot carries only the latest 5.
    const snap = srv.simulation.getSnapshot();
    assert.equal(snap.messages.length, 5);
    assert.deepEqual(
      snap.messages.map((m) => m.content),
      ['seeded-msg-08', 'seeded-msg-09', 'seeded-msg-10', 'seeded-msg-11', 'seeded-msg-12']
    );

    // Default page = last 5; older page via before cursor.
    const page1 = srv.simulation.getMessagesPage();
    assert.equal(page1.messages.length, 5);
    assert.equal(page1.messages[0]?.content, 'seeded-msg-08');
    assert.ok(page1.nextCursor);

    const page2 = srv.simulation.getMessagesPage({ beforeId: page1.nextCursor ?? undefined });
    assert.deepEqual(
      page2.messages.map((m) => m.content),
      ['seeded-msg-03', 'seeded-msg-04', 'seeded-msg-05', 'seeded-msg-06', 'seeded-msg-07']
    );
    assert.equal(page2.hasMore, true);

    // Walk to the start: oldest page ends with hasMore=false.
    let cursor: string | null = page2.nextCursor;
    let lastPage = page2;
    for (let hops = 0; hops < 10 && cursor; hops++) {
      lastPage = srv.simulation.getMessagesPage({ beforeId: cursor, limit: 5 });
      cursor = lastPage.nextCursor;
      if (!lastPage.hasMore) break;
    }
    assert.equal(lastPage.hasMore, false);
    assert.ok(lastPage.messages.some((m) => m.content === 'seeded-msg-01'));

    // Channel-filtered page.
    const execPage = srv.simulation.getMessagesPage({ channel: 'executive', limit: 2 });
    assert.deepEqual(
      execPage.messages.map((m) => m.content),
      ['seeded-msg-10', 'seeded-msg-12']
    );

    // Unknown cursor -> empty page, no more.
    const missing = srv.simulation.getMessagesPage({ beforeId: 'msg-doesnotexist' });
    assert.deepEqual(missing, { messages: [], hasMore: false, nextCursor: null });

    // HTTP endpoint mirrors the same pagination.
    const httpPage1 = (await (
      await fetch(`${baseUrl}/api/messages?limit=5`)
    ).json()) as { messages: Array<{ id: string; content: string }>; hasMore: boolean };
    assert.equal(httpPage1.messages.length, 5);
    assert.equal(httpPage1.messages[4]?.content, 'seeded-msg-12');

    const httpPage2Res = await fetch(
      `${baseUrl}/api/messages?limit=5&before=${encodeURIComponent(httpPage1.messages[0]!.id)}`
    );
    assert.equal(httpPage2Res.status, 200);
    const httpPage2 = (await httpPage2Res.json()) as {
      messages: Array<{ content: string }>;
      hasMore: boolean;
    };
    assert.equal(httpPage2.messages[4]?.content, 'seeded-msg-07');
    assert.equal(httpPage2.hasMore, true);

    const badChannel = await fetch(`${baseUrl}/api/messages?channel=nope`);
    assert.equal(badChannel.status, 400);
  } finally {
    await srv.close();
  }
});
