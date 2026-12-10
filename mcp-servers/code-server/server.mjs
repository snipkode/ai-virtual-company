#!/usr/bin/env node
// MCP Code Server Connector — custom code-server container per project.
// Ensures a codercom/code-server container is running for a project
// workspace, auto-runs its preview command, and surfaces live agent
// activity (from the app server's agent task stream) into the container's
// workspace — so the editor shows what the agent is doing right now.
// Env: MCP_CS_IMAGE (default codercom/code-server:latest),
//      MCP_CS_PORT_BASE (default 18080, project i -> port base+i),
//      MCP_APP_BASE_URL (default http://127.0.0.1:4000) for activity forwarding,
//      MCP_CODE_SERVER_PORT=4108, MCP_CODE_SERVER_HTTP_TOKEN (HTTP bridge auth)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const execFileAsync = promisify(execFile);
const IMAGE = (process.env.MCP_CS_IMAGE || 'codercom/code-server:latest').trim();
const PORT_BASE = Number(process.env.MCP_CS_PORT_BASE || 18080) || 18080;
const APP_BASE = (process.env.MCP_APP_BASE_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const SAFE_SLUG = /^[a-zA-Z0-9_-]{1,80}$/;

function run(args, timeout = 60000) {
  return execFileAsync(args[0], args.slice(1), { timeout, maxBuffer: 16 * 1024 * 1024 });
}

async function dockerAvailable() {
  try {
    await run(['docker', 'version', '--format', '{{.Server.Version}}'], 8000);
    return true;
  } catch {
    return false;
  }
}

function containerNameFor(slug) {
  return `avc-code-${slug}`.replace(/[^a-zA-Z0-9_.-]/g, '-').slice(0, 63);
}

function hostPortFor(slug) {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return PORT_BASE + (hash % 500);
}

function previewCommandFor(workspaceDir) {
  return (
    `cd ${JSON.stringify(workspaceDir)} && ` +
    `(test -f package.json && node -e "const p=require('./package.json');process.exit(p.scripts&&p.scripts.start?0:1)" || true) && ` +
    `(test -f package.json && npm start || python3 -m http.server 4173)`
  );
}

async function ensureContainer(slug, workspaceDir) {
  const name = containerNameFor(slug);
  const hostPort = hostPortFor(slug);
  const { stdout: inspect } = await run([
    'docker', 'inspect', '-f', '{{.State.Status}}|{{.NetworkSettings.Ports}}', name,
  ]).catch(() => ({ stdout: '' }));
  const [status] = String(inspect).split('|');
  if (status === 'running') {
    return { container: name, hostPort, url: `http://127.0.0.1:${hostPort}`, reused: true };
  }
  if (status) {
    await run(['docker', 'start', name]).catch(() => {});
    return { container: name, hostPort, url: `http://127.0.0.1:${hostPort}`, reused: true };
  }
  await run([
    'docker', 'run', '-d', '--name', name,
    '-p', `127.0.0.1:${hostPort}:8080`,
    '-v', `${workspaceDir}:/home/coder/project:rw`,
    '-e', 'PASSWORD=', '-e', 'SUDO_PASSWORD=',
    IMAGE, '--bind-addr', '0.0.0.0:8080', '--auth', 'none', '--disable-telemetry', '/home/coder/project',
  ], 180000);
  return { container: name, hostPort, url: `http://127.0.0.1:${hostPort}`, reused: false };
}

async function execInContainer(container, command, timeout = 30000) {
  const { stdout, stderr } = await run(['docker', 'exec', container, 'bash', '-lc', command], timeout);
  return (stdout || '') + (stderr || '');
}

async function fetchAgentTasks() {
  try {
    const res = await fetch(`${APP_BASE}/api/agent/tasks`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tasks) ? data.tasks : [];
  } catch {
    return [];
  }
}

async function fetchTaskDetail(id) {
  try {
    const res = await fetch(`${APP_BASE}/api/agent/tasks/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export const TOOLS = [
  {
    name: 'code_server_health',
    description: 'Check docker availability and Code Server image readiness.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'code_server_open_project',
    description: 'Ensure a Code Server container is running for a project workspace (by absolute workspace dir) and return its URL.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, workspace: { type: 'string' } },
      required: ['slug', 'workspace'],
    },
  },
  {
    name: 'code_server_run_preview',
    description: 'Auto-run the project preview/start command inside its Code Server container (npm start when available, else static http.server on 4173).',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, workspace: { type: 'string' } },
      required: ['slug', 'workspace'],
    },
  },
  {
    name: 'code_server_stop_project',
    description: 'Stop a project Code Server container.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
    },
  },
  {
    name: 'code_server_agent_activity',
    description: 'Mirror live Agent Code activity for a project into its Code Server workspace (.avc/agent-activity.log + current task) so the editor shows what the agent is doing.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
    },
  },
];

export async function executeTool(name, args = {}) {
  try {
    switch (name) {
      case 'code_server_health': {
        const docker = await dockerAvailable();
        let imagePresent = false;
        if (docker) {
          try {
            const { stdout } = await run(['docker', 'images', '-q', IMAGE], 10000);
            imagePresent = String(stdout).trim().length > 0;
          } catch { /* keep false */ }
        }
        return { ok: docker, service: 'mcp-code-server-connector', docker, image: IMAGE, imagePresent, portBase: PORT_BASE };
      }
      case 'code_server_open_project':
      case 'code_server_run_preview': {
        const slug = String(args.slug || '').trim();
        const workspace = String(args.workspace || '').trim();
        if (!SAFE_SLUG.test(slug)) return { ok: false, error: 'Invalid slug.' };
        if (!workspace.startsWith('/')) return { ok: false, error: 'workspace must be an absolute path.' };
        if (!(await dockerAvailable())) return { ok: false, error: 'docker is not available.' };
        const ensured = await ensureContainer(slug, workspace);
        let preview = null;
        if (name === 'code_server_run_preview') {
          const output = await execInContainer(
            ensured.container,
            `nohup bash -lc ${JSON.stringify(previewCommandFor('/home/coder/project'))} > /home/coder/project/.avc-preview.log 2>&1 & echo started $!`
          ).catch((e) => String(e?.message || e));
          preview = { output: String(output).slice(0, 800) };
        }
        return { ok: true, ...ensured, workspace, preview };
      }
      case 'code_server_stop_project': {
        const slug = String(args.slug || '').trim();
        if (!SAFE_SLUG.test(slug)) return { ok: false, error: 'Invalid slug.' };
        await run(['docker', 'stop', containerNameFor(slug)], 30000).catch(() => {});
        return { ok: true, container: containerNameFor(slug), stopped: true };
      }
      case 'code_server_agent_activity': {
        const slug = String(args.slug || '').trim();
        if (!SAFE_SLUG.test(slug)) return { ok: false, error: 'Invalid slug.' };
        const tasks = (await fetchAgentTasks()).filter((t) => t.slug === slug);
        const container = containerNameFor(slug);
        const lines = [];
        for (const task of tasks.slice(-3)) {
          const detail = await fetchTaskDetail(task.id);
          const taskLines = Array.isArray(detail?.lines)
            ? detail.lines.map((l) => (typeof l?.text === 'string' ? l.text : '')).filter(Boolean)
            : [];
          lines.push(`[${task.agent ?? 'build'}] ${task.id} ${task.status} — ${task.prompt?.slice(0, 120) ?? ''}`);
          for (const l of taskLines.slice(-20)) lines.push(`  ${l.slice(0, 200)}`);
        }
        const nowLine = tasks.length
          ? `${new Date().toISOString()} tasks=${tasks.length} running=${tasks.filter((t) => t.status === 'running').length}`
          : `${new Date().toISOString()} no agent tasks for ${slug}`;
        const snippet = [nowLine, ...lines].join('\n');
        const encoded = Buffer.from(snippet, 'utf-8').toString('base64');
        await execInContainer(
          container,
          `mkdir -p /home/coder/project/.avc && echo '${encoded}' | base64 -d >> /home/coder/project/.avc/agent-activity.log && echo '${encoded}' | base64 -d > /home/coder/project/.avc/agent-activity.txt`
        ).catch(() => {});
        return { ok: true, slug, tasks: tasks.length, mirrored: lines.length > 0 };
      }
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    const detail = ((err?.stderr || '').toString() || err.message || String(err))
      .split('\n')
      .filter(Boolean)
      .slice(-3)
      .join(' ');
    return { ok: false, error: detail.slice(0, 400) };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-code-server-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-code-server-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4108,
    portEnv: 'MCP_CODE_SERVER_PORT',
    tokenEnv: 'MCP_CODE_SERVER_HTTP_TOKEN',
  });
}
