import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createVirtualCompanyServer } from '../src/app.js';

test('code server proxy forwards to the project container port', async () => {
  // Throwaway upstream standing in for a code-server container.
  const upstreamHits: string[] = [];
  const upstream = createServer((req, res) => {
    upstreamHits.push(`${req.method} ${req.url}`);
    if (req.url === '/redirect-me') {
      res.writeHead(302, { location: `http://127.0.0.1:${UPSTREAM_PORT}/login` });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html>code-server-upstream</html>');
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const UPSTREAM_PORT = (upstream.address() as AddressInfo).port;

  // The proxy derives the port from the slug hash (base 18080, %500).
  // Force the mapping by choosing env base so hash%500 lands on UPSTREAM_PORT:
  // simpler: temporarily set MCP_CS_PORT_BASE so hostPortFor('probe-slug') equals UPSTREAM_PORT.
  const prevBase = process.env.MCP_CS_PORT_BASE;
  let hash = 0;
  const slug = 'probe-slug';
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  process.env.MCP_CS_PORT_BASE = String(UPSTREAM_PORT - (hash % 500));

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    llmMode: 'offline_autopilot',
  });
  await new Promise<void>((resolve) => srv.httpServer.listen(0, resolve));
  const { port } = srv.httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const home = await fetch(`${baseUrl}/code/${slug}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /code-server-upstream/);

    const redir = await fetch(`${baseUrl}/code/${slug}/redirect-me`, { redirect: 'manual' });
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), `/code/${slug}/login`);

    assert.ok(upstreamHits.some((h) => h.includes('/')));
  } finally {
    if (prevBase === undefined) delete process.env.MCP_CS_PORT_BASE;
    else process.env.MCP_CS_PORT_BASE = prevBase;
    await srv.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});
