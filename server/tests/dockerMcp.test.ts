import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { handleJsonRpc } from '../../mcp-servers/docker/server.mjs';
import { createVirtualCompanyServer } from '../src/app.js';

test('mcp-docker-connector handles MCP initialize and tools/list JSON-RPC', async () => {
  const initRes = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
  })) as { result: { serverInfo: { name: string } } };
  assert.equal(initRes.result.serverInfo.name, 'mcp-docker-connector');

  const listRes = (await handleJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  })) as { result: { tools: Array<{ name: string }> } };
  const names = listRes.result.tools.map((t) => t.name);
  assert.ok(names.includes('docker_health'));
  assert.ok(names.includes('docker_deploy_project'));
  assert.ok(names.includes('docker_stop_container'));
});

test('AI Virtual Company deploys and stops client projects via authenticated MCP Docker HTTP bridge', async () => {
  const tmpWorkspace = mkdtempSync(join(tmpdir(), 'avc-mcp-'));
  let deployedPayload: Record<string, unknown> | null = null;
  let stoppedContainer: string | null = null;

  const mockMcpHttp = createServer((req, res) => {
    if (req.url !== '/mcp' || req.method !== 'POST') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (req.headers.authorization !== 'Bearer secret-mcp-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const rpc = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
        id: number;
        params: { name: string; arguments: Record<string, unknown> };
      };
      const tool = rpc.params.name;
      const args = rpc.params.arguments;
      let structuredContent: Record<string, unknown> = { ok: true };

      if (tool === 'docker_health') {
        structuredContent = { ok: true, dockerVersion: '29.7.2' };
      } else if (tool === 'docker_deploy_project') {
        deployedPayload = args;
        structuredContent = {
          ok: true,
          containerName: `avc-${args.slug}`,
          imageTag: `avc-client-${args.slug}:latest`,
          hostPort: args.hostPort,
        };
      } else if (tool === 'docker_stop_container') {
        stoppedContainer = String(args.containerName);
        structuredContent = { ok: true, status: 'stopped' };
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { structuredContent },
        })
      );
    });
  });

  await new Promise<void>((resolve) => mockMcpHttp.listen(0, '127.0.0.1', resolve));
  const mcpPort = (mockMcpHttp.address() as AddressInfo).port;

  const fakeAgent = join(tmpWorkspace, 'fake-agent.sh');
  writeFileSync(
    fakeAgent,
    '#!/bin/sh\nmkdir -p src\nprintf \'FROM node:20-alpine\\nCMD ["node","src/server.mjs"]\\n\' > Dockerfile\nprintf \'console.log("ok");\\n\' > src/server.mjs\nprintf \'{"name":"x","scripts":{"start":"node src/server.mjs"}}\\n\' > package.json\necho fake-build-done\nexit 0\n'
  );
  chmodSync(fakeAgent, 0o755);

  const srv = createVirtualCompanyServer({
    dbPath: ':memory:',
    tickMs: 100,
    llmMode: 'offline_autopilot',
    workspaceDir: tmpWorkspace,
    agentBinary: fakeAgent,
    mcpDockerUrl: `http://127.0.0.1:${mcpPort}`,
    mcpDockerToken: 'secret-mcp-token',
    dockerPublicHost: 'demo.internal',
  });

  await new Promise<void>((resolve) => srv.httpServer.listen(0, '127.0.0.1', resolve));
  const apiPort = (srv.httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${apiPort}`;

  try {
    // 1. Check Docker MCP status endpoint
    const statusRes = await fetch(`${baseUrl}/api/docker/status`);
    assert.equal(statusRes.status, 200);
    const status = (await statusRes.json()) as {
      mode: string;
      available: boolean;
      serverVersion: string;
    };
    assert.equal(status.mode, 'mcp_docker');
    assert.equal(status.available, true);
    assert.equal(status.serverVersion, '29.7.2');

    // 2. Create directive & deploy via MCP Docker
    const dirRes = await fetch(`${baseUrl}/api/directives`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Client CRM Portal',
        description: 'Portable containerized CRM portal.',
        createRealOutput: true,
      }),
    });
    const dirJson = (await dirRes.json()) as { project: { slug: string } };
    const slug = dirJson.project.slug;

    // Wait for the Agent Code build to finish writing project files.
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

    const deployRes = await fetch(`${baseUrl}/api/projects/${slug}/deploy-docker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ port: 3250 }),
    });
    assert.equal(deployRes.status, 200);
    const deployedProject = (await deployRes.json()) as {
      stage: string;
      deployment: {
        target: string;
        status: string;
        hostPort: number;
        liveUrl: string;
      };
    };

    assert.equal(deployedProject.stage, 'live');
    assert.equal(deployedProject.deployment.target, 'mcp_docker');
    assert.equal(deployedProject.deployment.status, 'running');
    assert.equal(deployedProject.deployment.hostPort, 3250);
    assert.equal(deployedProject.deployment.liveUrl, 'http://demo.internal:3250');

    // Verify Dockerfile & backend files were bundled to MCP host connector
    const filesMap = (deployedPayload as { files?: Record<string, string> } | null)?.files;
    assert.ok(filesMap?.Dockerfile, 'Expected Dockerfile sent to MCP connector');
    assert.ok(filesMap?.['src/server.mjs'], 'Expected src/server.mjs sent to MCP connector');

    // 3. Stop container via MCP Docker
    const stopRes = await fetch(`${baseUrl}/api/projects/${slug}/stop-docker`, {
      method: 'POST',
    });
    assert.equal(stopRes.status, 200);
    const stoppedProject = (await stopRes.json()) as {
      deployment: { status: string };
    };
    assert.equal(stoppedProject.deployment.status, 'stopped');
    assert.equal(stoppedContainer, `avc-${slug}`);
  } finally {
    await srv.close();
    await new Promise<void>((resolve) => mockMcpHttp.close(() => resolve()));
    rmSync(tmpWorkspace, { recursive: true, force: true });
  }
});
