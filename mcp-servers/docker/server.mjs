#!/usr/bin/env node
// MCP Docker Connector — portable host-side Docker deployments for generated
// client projects (avc-* containers), without mounting docker.sock in the
// main app. Env: MCP_DOCKER_WORKSPACE, MCP_DOCKER_PORT=4099,
// MCP_DOCKER_HOST, MCP_DOCKER_TOKEN.
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const execFileAsync = promisify(execFile);

const SAFE_SLUG_RE = /^[a-z0-9_-]{1,64}$/;
const SAFE_CONTAINER_RE = /^[a-zA-Z0-9_.-]{1,80}$/;

const DEPLOY_BASE_DIR = resolve(
  process.env.MCP_DOCKER_WORKSPACE || './deployed_projects'
);

export const TOOLS = [
  {
    name: 'docker_health',
    description: 'Check host Docker daemon availability and server version.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'docker_list_containers',
    description: 'List active containers managed with the avc- prefix.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'docker_deploy_project',
    description:
      'Write project files to host deploy workspace, build Docker image, and run container on hostPort.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        hostPort: { type: 'number' },
        files: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
      },
      required: ['slug', 'hostPort', 'files'],
    },
  },
  {
    name: 'docker_stop_container',
    description: 'Stop and remove an avc-* client container.',
    inputSchema: {
      type: 'object',
      properties: {
        containerName: { type: 'string' },
      },
      required: ['containerName'],
    },
  },
  {
    name: 'docker_container_logs',
    description: 'Fetch recent stdout/stderr logs from an avc-* container.',
    inputSchema: {
      type: 'object',
      properties: {
        containerName: { type: 'string' },
        tail: { type: 'number' },
      },
      required: ['containerName'],
    },
  },
];

export async function executeTool(name, args = {}) {
  switch (name) {
    case 'docker_health': {
      try {
        const { stdout } = await execFileAsync(
          'docker',
          ['info', '--format', '{{.ServerVersion}}'],
          { timeout: 4000 }
        );
        return {
          ok: true,
          dockerVersion: stdout.trim(),
          workspace: DEPLOY_BASE_DIR,
        };
      } catch (err) {
        return {
          ok: false,
          dockerVersion: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    case 'docker_list_containers': {
      const { stdout } = await execFileAsync(
        'docker',
        [
          'ps',
          '-a',
          '--filter',
          'name=^avc-',
          '--format',
          '{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}',
        ],
        { timeout: 5000 }
      );
      const containers = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [containerName, image, status, ports] = line.split('|');
          return { containerName, image, status, ports };
        });
      return { ok: true, containers };
    }

    case 'docker_deploy_project': {
      const slug = String(args.slug || '').toLowerCase();
      const hostPort = Number(args.hostPort || 3100);
      const files = args.files;

      if (!SAFE_SLUG_RE.test(slug)) {
        return { ok: false, error: 'Invalid slug format.' };
      }
      if (!Number.isInteger(hostPort) || hostPort < 3001 || hostPort > 65000) {
        return { ok: false, error: 'hostPort must be between 3001 and 65000.' };
      }
      if (!files || typeof files !== 'object') {
        return { ok: false, error: 'files map is required.' };
      }

      const projectDir = join(DEPLOY_BASE_DIR, slug);
      mkdirSync(projectDir, { recursive: true });

      for (const [relPath, content] of Object.entries(files)) {
        const safeSegments = String(relPath)
          .replace(/\\/g, '/')
          .split('/')
          .filter((s) => s && s !== '.' && s !== '..');
        if (safeSegments.length === 0) continue;
        const target = join(projectDir, ...safeSegments);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, String(content), 'utf-8');
      }

      const imageTag = `avc-client-${slug}:latest`;
      const containerName = `avc-${slug}`;
      const gitBranch = args.gitBranch ? String(args.gitBranch).slice(0, 64) : 'main';
      const gitCommitSha = args.gitCommitSha ? String(args.gitCommitSha).slice(0, 40) : '';

      const buildArgs = ['build', '-t', imageTag, '--label', `avc.git.branch=${gitBranch}`];
      if (gitCommitSha) buildArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
      buildArgs.push('.');

      await execFileAsync('docker', buildArgs, {
        cwd: projectDir,
        timeout: 90_000,
      });

      try {
        await execFileAsync('docker', ['rm', '-f', containerName], {
          timeout: 10_000,
        });
      } catch {
        // Ignore if container does not exist
      }

      const runArgs = [
        'run',
        '-d',
        '--name',
        containerName,
        '--restart',
        'unless-stopped',
        '--label',
        `avc.git.branch=${gitBranch}`,
      ];
      if (gitCommitSha) runArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
      runArgs.push('-p', `${hostPort}:3000`, imageTag);

      await execFileAsync('docker', runArgs, { timeout: 15_000 });

      return {
        ok: true,
        slug,
        imageTag,
        containerName,
        hostPort,
        gitBranch,
        gitCommitSha: gitCommitSha || null,
        projectDir,
      };
    }

    case 'docker_stop_container': {
      const containerName = String(args.containerName || '');
      if (!SAFE_CONTAINER_RE.test(containerName) || !containerName.startsWith('avc-')) {
        return { ok: false, error: 'Container name must start with avc-.' };
      }
      await execFileAsync('docker', ['rm', '-f', containerName], {
        timeout: 10_000,
      });
      return { ok: true, containerName, status: 'stopped' };
    }

    case 'docker_container_logs': {
      const containerName = String(args.containerName || '');
      const tail = Math.min(200, Math.max(10, Number(args.tail || 60)));
      if (!SAFE_CONTAINER_RE.test(containerName) || !containerName.startsWith('avc-')) {
        return { ok: false, error: 'Container name must start with avc-.' };
      }
      const { stdout, stderr } = await execFileAsync(
        'docker',
        ['logs', '--tail', String(tail), containerName],
        { timeout: 8000 }
      );
      return { ok: true, logs: (stdout || stderr || '').trim() };
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-docker-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-docker-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4099,
    portEnv: 'MCP_DOCKER_PORT',
    tokenEnv: 'MCP_DOCKER_TOKEN',
    hostEnv: 'MCP_DOCKER_HOST',
  });
}
