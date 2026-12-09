#!/usr/bin/env node
// Shared zero-dependency MCP boilerplate (stdio + HTTP bridge) for all
// AI Virtual Company custom connectors (docker, memory, gaming, browser, git).
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';

export function isMainEntry(importMetaUrl) {
  if (!process.argv[1]) return false;
  try {
    return (
      resolve(process.argv[1]) ===
      resolve(
        new URL(importMetaUrl).pathname.replace(/^\/([A-Za-z]:)/, '$1')
      )
    );
  } catch {
    return false;
  }
}

export function createMcpHandler({ name, version = '1.0.0', tools, executeTool }) {
  async function handleJsonRpc(msg) {
    const id = msg?.id ?? null;
    const method = msg?.method;
    const params = msg?.params || {};

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name, version },
        },
      };
    }
    if (method === 'notifications/initialized') return null;

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools } };
    }

    if (method === 'tools/call') {
      try {
        const toolName = String(params.name || '');
        const args =
          params.arguments && typeof params.arguments === 'object'
            ? params.arguments
            : {};
        const output = await executeTool(toolName, args);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
            structuredContent: output,
          },
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : String(err),
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }
  return { handleJsonRpc };
}

export function serveMcpServer({
  name,
  version = '1.0.0',
  tools,
  executeTool,
  defaultPort,
  portEnv,
  tokenEnv,
  hostEnv = 'MCP_HOST',
}) {
  const { handleJsonRpc } = createMcpHandler({ name, version, tools, executeTool });
  const HTTP_PORT = Number(process.env[portEnv] || defaultPort);
  const HTTP_HOST = process.env[hostEnv] || '0.0.0.0';
  const AUTH_TOKEN = (process.env[tokenEnv] || '').trim();

  if (process.argv.includes('--stdio')) {
    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', async (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const req = JSON.parse(trimmed);
        const res = await handleJsonRpc(req);
        if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
      } catch (err) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32700,
              message: err instanceof Error ? err.message : 'Parse error',
            },
          })}\n`
        );
      }
    });
    return { handleJsonRpc };
  }

  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: name,
          authRequired: Boolean(AUTH_TOKEN),
        })
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/mcp') {
      if (AUTH_TOKEN && req.headers.authorization !== `Bearer ${AUTH_TOKEN}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        try {
          const payload = JSON.parse(
            Buffer.concat(chunks).toString('utf-8') || '{}'
          );
          const rpcRes = await handleJsonRpc(payload);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(rpcRes ?? { jsonrpc: '2.0', ok: true }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32700,
                message: err instanceof Error ? err.message : 'Invalid JSON',
              },
            })
          );
        }
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.listen(HTTP_PORT, HTTP_HOST, () => {
    console.log(
      `[${name.toUpperCase()}] Listening on http://${HTTP_HOST}:${HTTP_PORT}/mcp`
    );
  });
  return { handleJsonRpc };
}
