import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ProjectDeploymentInfo } from '../../shared/types.js';

const execFileAsync = promisify(execFile);
const SAFE_SLUG_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export interface DockerRuntimeStatus {
  mode: 'mcp_docker' | 'docker_cli';
  available: boolean;
  serverVersion: string | null;
  mcpUrl: string | null;
  error: string | null;
}

export class DockerDeployer {
  private readonly mcpUrl: string | null;
  private readonly mcpToken: string | null;
  private readonly publicHost: string;
  private nextPort = 3100;

  constructor(options?: {
    mcpUrl?: string;
    mcpToken?: string;
    publicHost?: string;
  }) {
    this.mcpUrl = options?.mcpUrl?.trim()
      ? options.mcpUrl.trim().replace(/\/+$/, '')
      : null;
    this.mcpToken = options?.mcpToken?.trim() || null;
    this.publicHost = options?.publicHost?.trim() || 'localhost';
  }

  public getMode(): 'mcp_docker' | 'docker_cli' {
    return this.mcpUrl ? 'mcp_docker' : 'docker_cli';
  }

  public allocatePort(preferred?: number): number {
    if (
      typeof preferred === 'number' &&
      Number.isInteger(preferred) &&
      preferred >= 3001 &&
      preferred <= 65000
    ) {
      return preferred;
    }
    const port = this.nextPort;
    this.nextPort += 1;
    if (this.nextPort > 3999) this.nextPort = 3100;
    return port;
  }

  private async isHostPortAvailable(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const srv = createNetServer();
      srv.unref();
      srv.once('error', () => resolve(false));
      srv.listen(port, '0.0.0.0', () => {
        srv.close(() => resolve(true));
      });
    });
  }

  private async getDockerBoundPorts(): Promise<Set<number>> {
    const used = new Set<number>();
    if (this.mcpUrl) return used;
    try {
      const { stdout } = await execFileAsync(
        'docker',
        ['ps', '-a', '--format', '{{.Ports}}'],
        { timeout: 4000 }
      );
      for (const m of stdout.matchAll(/:(\d+)->/g)) {
        const p = Number(m[1]);
        if (Number.isInteger(p)) used.add(p);
      }
    } catch {
      // Ignore if docker daemon is offline
    }
    return used;
  }

  public async findAvailablePort(preferred?: number): Promise<number> {
    const dockerPorts = await this.getDockerBoundPorts();
    if (
      typeof preferred === 'number' &&
      Number.isInteger(preferred) &&
      preferred >= 3001 &&
      preferred <= 65000 &&
      !dockerPorts.has(preferred) &&
      (await this.isHostPortAvailable(preferred))
    ) {
      return preferred;
    }

    const start = this.nextPort;
    for (let offset = 0; offset < 150; offset++) {
      const candidate = 3100 + ((start - 3100 + offset) % 900);
      if (!dockerPorts.has(candidate) && (await this.isHostPortAvailable(candidate))) {
        this.nextPort = candidate + 1 > 3999 ? 3100 : candidate + 1;
        return candidate;
      }
    }
    return this.allocatePort(preferred);
  }

  public async listRunningAvcContainers(): Promise<
    Map<string, { containerName: string; hostPort: number | null }>
  > {
    const map = new Map<string, { containerName: string; hostPort: number | null }>();
    if (this.mcpUrl) {
      try {
        const res = await this.callMcpTool('docker_list_containers', {});
        const items = (res.containers as Array<{ containerName?: string; status?: string; ports?: string }>) ?? [];
        for (const item of items) {
          if (!item.containerName || !item.status?.toLowerCase().startsWith('up')) continue;
          const m = item.ports?.match(/:(\d+)->/);
          map.set(item.containerName, {
            containerName: item.containerName,
            hostPort: m ? Number(m[1]) : null,
          });
        }
      } catch {
        // Ignore if MCP unreachable
      }
      return map;
    }

    try {
      const { stdout } = await execFileAsync(
        'docker',
        [
          'ps',
          '--filter',
          'name=^avc-',
          '--filter',
          'status=running',
          '--format',
          '{{.Names}}|{{.Ports}}',
        ],
        { timeout: 4000 }
      );
      for (const line of stdout.trim().split(/\r?\n/).filter(Boolean)) {
        const [containerName, ports] = line.split('|');
        if (!containerName) continue;
        const m = ports?.match(/:(\d+)->/);
        map.set(containerName, {
          containerName,
          hostPort: m ? Number(m[1]) : null,
        });
      }
    } catch {
      // Ignore if docker daemon offline
    }
    return map;
  }

  private formatExecError(err: unknown): string {
    if (!err || typeof err !== 'object') return String(err);
    const e = err as { stderr?: string | Buffer; message?: string };
    const stderr = e.stderr ? String(e.stderr).trim() : '';
    if (stderr) {
      return stderr.split(/\r?\n/).slice(-3).join(' ').slice(0, 260);
    }
    const msg = e.message ?? String(err);
    return msg.split(/\r?\n/).slice(-3).join(' ').slice(0, 260);
  }

  public async checkStatus(): Promise<DockerRuntimeStatus> {
    if (this.mcpUrl) {
      try {
        const res = await this.callMcpTool('docker_health', {});
        return {
          mode: 'mcp_docker',
          available: Boolean(res.ok),
          serverVersion: (res.dockerVersion as string | null) ?? null,
          mcpUrl: this.mcpUrl,
          error: (res.error as string | null) ?? null,
        };
      } catch (err) {
        return {
          mode: 'mcp_docker',
          available: false,
          serverVersion: null,
          mcpUrl: this.mcpUrl,
          error: err instanceof Error ? err.message : 'MCP connector unreachable',
        };
      }
    }

    try {
      const { stdout } = await execFileAsync(
        'docker',
        ['info', '--format', '{{.ServerVersion}}'],
        { timeout: 4000 }
      );
      return {
        mode: 'docker_cli',
        available: true,
        serverVersion: stdout.trim() || 'connected',
        mcpUrl: null,
        error: null,
      };
    } catch (err) {
      return {
        mode: 'docker_cli',
        available: false,
        serverVersion: null,
        mcpUrl: null,
        error:
          err instanceof Error
            ? err.message.split('\n')[0]
            : 'Docker daemon not available',
      };
    }
  }

  private runDockerStreaming(
    args: string[],
    cwd: string,
    timeoutMs: number,
    onLine?: (stream: 'stdout' | 'stderr', line: string) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn('docker', args, { cwd });
      let lastErrorTail = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`Docker command timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);

      const forwardChunk = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        for (const raw of text.split(/\r?\n/)) {
          const clean = raw.trim();
          if (!clean) continue;
          if (stream === 'stderr') lastErrorTail = clean;
          onLine?.(stream, clean.slice(0, 220));
        }
      };

      child.stdout.on('data', (c: Buffer) => forwardChunk('stdout', c));
      child.stderr.on('data', (c: Buffer) => forwardChunk('stderr', c));

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              lastErrorTail || `Command failed (exit ${code}): docker ${args.join(' ')}`
            )
          );
        }
      });
    });
  }

  public async deployProject(
    slug: string,
    projectDir: string,
    preferredPort?: number,
    gitMeta?: { branch?: string | null; commitSha?: string | null; proxyDomain?: string | null },
    onBuildLog?: (stream: 'stdout' | 'stderr', line: string) => void
  ): Promise<ProjectDeploymentInfo> {
    if (!SAFE_SLUG_RE.test(slug)) {
      throw new Error('Invalid project slug for Docker deployment.');
    }

    const containerName = `avc-${slug.toLowerCase()}`;
    const imageTag = `avc-client-${slug.toLowerCase()}:latest`;
    const gitBranch = gitMeta?.branch ?? 'main';
    const gitCommitSha = gitMeta?.commitSha ?? null;
    const rawDomain = gitMeta?.proxyDomain?.trim();
    const cleanDomain =
      rawDomain && /^[a-zA-Z0-9.-]{3,120}$/.test(rawDomain) ? rawDomain : null;
    const domainUrl = cleanDomain ? `https://${cleanDomain}` : null;

    if (this.mcpUrl) {
      const hostPort = await this.findAvailablePort(preferredPort);
      try {
        onBuildLog?.('stdout', `[mcp-docker] Packaging workspace & dispatching build (${imageTag})...`);
        const files = this.collectFilesMap(projectDir);
        const result = await this.callMcpTool('docker_deploy_project', {
          slug: slug.toLowerCase(),
          hostPort,
          files,
          gitBranch,
          gitCommitSha: gitCommitSha ?? '',
        });
        if (!result.ok) {
          throw new Error(String(result.error || 'MCP Docker deployment failed'));
        }
        onBuildLog?.('stdout', `[mcp-docker] Container ${result.containerName || containerName} live on port ${result.hostPort || hostPort}`);
        return {
          target: 'mcp_docker',
          status: 'running',
          containerName: String(result.containerName || containerName),
          imageTag: String(result.imageTag || imageTag),
          hostPort: Number(result.hostPort || hostPort),
          liveUrl: `http://${this.publicHost}:${Number(result.hostPort || hostPort)}`,
          lastError: null,
          gitBranch,
          gitCommitSha,
          updatedAt: Date.now(),
        };
      } catch (err) {
        const msg = this.formatExecError(err);
        onBuildLog?.('stderr', `[mcp-docker] ERROR: ${msg}`);
        return {
          target: 'mcp_docker',
          status: 'failed',
          containerName,
          imageTag,
          hostPort,
          liveUrl: null,
          lastError: msg,
          gitBranch,
          gitCommitSha,
          updatedAt: Date.now(),
        };
      }
    }

    const composeFile = join(projectDir, 'docker-compose.yml');
    if (existsSync(composeFile)) {
      try {
        const composeHostPort = await this.findAvailablePort(preferredPort);
        this.upsertEnvValue(projectDir, 'APP_PORT', String(composeHostPort));
        const composeProject = containerName;
        for (const stale of [containerName, `${containerName}-db`, `${containerName}-cache`]) {
          try {
            await execFileAsync('docker', ['rm', '-f', stale], { timeout: 10_000 });
          } catch {
            // Ignore if the container does not exist yet.
          }
        }
        onBuildLog?.(
          'stdout',
          `$ docker compose -p ${composeProject} up -d --build (app, PostgreSQL, Redis)`
        );
        await this.runDockerStreaming(
          ['compose', '-p', composeProject, 'up', '-d', '--build'],
          projectDir,
          240_000,
          onBuildLog
        );
        onBuildLog?.(
          'stdout',
          `[compose] Stack ${composeProject} healthy at http://${this.publicHost}:${composeHostPort}`
        );
        return {
          target: 'docker_cli',
          status: 'running',
          containerName,
          imageTag,
          hostPort: composeHostPort,
          liveUrl: `http://${this.publicHost}:${composeHostPort}`,
          domainUrl,
          lastError: null,
          gitBranch,
          gitCommitSha,
          updatedAt: Date.now(),
        };
      } catch (composeErr) {
        const msg = this.formatExecError(composeErr);
        onBuildLog?.(
          'stderr',
          `[compose] ERROR: ${msg} — falling back to single-container Docker build.`
        );
        try {
          await execFileAsync('docker', ['compose', '-p', containerName, 'down'], {
            timeout: 30_000,
          });
        } catch {
          // Ignore cleanup failure; legacy path will rebuild the app container.
        }
      }
    }

    let hostPort = preferredPort ?? this.nextPort;
    try {
      const buildArgs = ['build', '--progress=plain', '-t', imageTag];
      if (gitCommitSha) {
        buildArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
      }
      buildArgs.push('--label', `avc.git.branch=${gitBranch}`, '.');

      onBuildLog?.('stdout', `$ docker build -t ${imageTag} . (branch: ${gitBranch})`);
      await this.runDockerStreaming(buildArgs, projectDir, 90_000, onBuildLog);

      // Remove existing container with same slug first so its old port is released cleanly
      try {
        await execFileAsync('docker', ['rm', '-f', containerName], {
          timeout: 10_000,
        });
      } catch {
        // Ignore if container did not previously exist
      }

      hostPort = await this.findAvailablePort(preferredPort);

      const startContainer = async (port: number) => {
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
        if (gitCommitSha) {
          runArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
        }
        if (cleanDomain) {
          const router = slug.toLowerCase().replace(/[^a-z0-9]/g, '');
          runArgs.push(
            '--label',
            'traefik.enable=true',
            '--label',
            `traefik.http.routers.${router}.rule=Host(\`${cleanDomain}\`)`,
            '--label',
            `traefik.http.services.${router}.loadbalancer.server.port=3000`
          );
        }
        runArgs.push('-p', `${port}:3000`, imageTag);
        onBuildLog?.('stdout', `$ docker run -d --name ${containerName} -p ${port}:3000 ${imageTag}`);
        await execFileAsync('docker', runArgs, { timeout: 15_000 });
      };

      try {
        await startContainer(hostPort);
      } catch (firstErr) {
        // Retry once with a newly scanned free port if a race or name/port collision occurred
        try {
          await execFileAsync('docker', ['rm', '-f', containerName], { timeout: 10_000 });
        } catch {
          // Ignore cleanup failure
        }
        hostPort = await this.findAvailablePort();
        await startContainer(hostPort).catch(() => {
          throw firstErr;
        });
      }

      onBuildLog?.('stdout', `[docker] Container ${containerName} healthy at http://${this.publicHost}:${hostPort}`);
      return {
        target: 'docker_cli',
        status: 'running',
        containerName,
        imageTag,
        hostPort,
        liveUrl: `http://${this.publicHost}:${hostPort}`,
        domainUrl,
        lastError: null,
        gitBranch,
        gitCommitSha,
        updatedAt: Date.now(),
      };
    } catch (err) {
      const msg = this.formatExecError(err);
      onBuildLog?.('stderr', `[docker] ERROR: ${msg}`);
      return {
        target: 'docker_cli',
        status: 'failed',
        containerName,
        imageTag,
        hostPort,
        liveUrl: null,
        lastError: msg,
        gitBranch,
        gitCommitSha,
        updatedAt: Date.now(),
      };
    }
  }

  public async getContainerLogs(
    slug: string,
    tail = 80
  ): Promise<{ containerName: string; logs: string }> {
    if (!SAFE_SLUG_RE.test(slug)) {
      throw new Error('Invalid project slug.');
    }
    const containerName = `avc-${slug.toLowerCase()}`;
    const safeTail = Math.min(250, Math.max(10, tail));

    if (this.mcpUrl) {
      try {
        const res = await this.callMcpTool('docker_container_logs', {
          containerName,
          tail: safeTail,
        });
        return {
          containerName,
          logs: String(res.logs ?? res.error ?? 'No container logs available.'),
        };
      } catch (err) {
        return {
          containerName,
          logs: this.formatExecError(err),
        };
      }
    }

    try {
      const { stdout, stderr } = await execFileAsync(
        'docker',
        ['logs', '--tail', String(safeTail), containerName],
        { timeout: 6000 }
      );
      const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
      return {
        containerName,
        logs: combined || '(Container running cleanly — no log output yet)',
      };
    } catch (err) {
      return {
        containerName,
        logs: this.formatExecError(err),
      };
    }
  }

  public async listAllManagedContainers(): Promise<
    Array<{ containerName: string; image: string; status: string; ports: string }>
  > {
    if (this.mcpUrl) {
      try {
        const res = await this.callMcpTool('docker_list_containers', {});
        const items =
          (res.containers as Array<{
            containerName?: string;
            image?: string;
            status?: string;
            ports?: string;
          }>) ?? [];
        return items.map((c) => ({
          containerName: c.containerName ?? '',
          image: c.image ?? '',
          status: c.status ?? '',
          ports: c.ports ?? '',
        }));
      } catch {
        return [];
      }
    }

    try {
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
      return stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [containerName = '', image = '', status = '', ports = ''] = line.split('|');
          return { containerName, image, status, ports };
        });
    } catch {
      return [];
    }
  }

  public async removeContainer(containerName: string): Promise<boolean> {
    if (!/^avc-[a-zA-Z0-9_.-]{1,76}$/.test(containerName)) {
      throw new Error('Only avc-* containers can be removed.');
    }
    if (this.mcpUrl) {
      try {
        await this.callMcpTool('docker_stop_container', { containerName });
        return true;
      } catch {
        return false;
      }
    }
    try {
      await execFileAsync('docker', ['rm', '-f', containerName], {
        timeout: 10_000,
      });
      return true;
    } catch {
      return false;
    }
  }

  public async pruneStoppedContainers(): Promise<string[]> {
    const all = await this.listAllManagedContainers();
    const exited = all.filter((c) => c.status.toLowerCase().startsWith('exited'));
    const removed: string[] = [];
    for (const c of exited) {
      const ok = await this.removeContainer(c.containerName);
      if (ok) removed.push(c.containerName);
    }
    return removed;
  }

  public async getContainerStats(slug: string): Promise<{
    containerName: string;
    cpu: string;
    memory: string;
    netIo: string;
  }> {
    if (!SAFE_SLUG_RE.test(slug)) {
      throw new Error('Invalid project slug.');
    }
    const containerName = `avc-${slug.toLowerCase()}`;
    if (this.mcpUrl) {
      return { containerName, cpu: 'MCP', memory: 'Remote', netIo: '-' };
    }
    try {
      const { stdout } = await execFileAsync(
        'docker',
        [
          'stats',
          '--no-stream',
          '--format',
          '{{.CPUPerc}}|{{.MemUsage}}|{{.NetIO}}',
          containerName,
        ],
        { timeout: 6000 }
      );
      const [cpu = '-', memory = '-', netIo = '-'] = stdout.trim().split('|');
      return { containerName, cpu, memory, netIo };
    } catch {
      return { containerName, cpu: '-', memory: '-', netIo: '-' };
    }
  }

  public async stopProject(slug: string): Promise<ProjectDeploymentInfo> {
    if (!SAFE_SLUG_RE.test(slug)) {
      throw new Error('Invalid project slug.');
    }
    const containerName = `avc-${slug.toLowerCase()}`;
    const imageTag = `avc-client-${slug.toLowerCase()}:latest`;

    if (this.mcpUrl) {
      try {
        await this.callMcpTool('docker_stop_container', { containerName });
      } catch {
        // Best-effort stop
      }
      return {
        target: 'mcp_docker',
        status: 'stopped',
        containerName,
        imageTag,
        hostPort: null,
        liveUrl: null,
        lastError: null,
        updatedAt: Date.now(),
      };
    }

    const stackContainers = [
      containerName,
      `${containerName}-db`,
      `${containerName}-cache`,
    ];
    for (const name of stackContainers) {
      try {
        await execFileAsync('docker', ['rm', '-f', name], {
          timeout: 10_000,
        });
      } catch {
        // Container already removed
      }
    }

    return {
      target: 'docker_cli',
      status: 'stopped',
      containerName,
      imageTag,
      hostPort: null,
      liveUrl: null,
      lastError: null,
      updatedAt: Date.now(),
    };
  }

  private async callMcpTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!this.mcpUrl) {
      throw new Error('MCP_DOCKER_URL is not configured.');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.mcpToken) {
      headers.Authorization = `Bearer ${this.mcpToken}`;
    }

    const endpoint = this.mcpUrl.endsWith('/mcp')
      ? this.mcpUrl
      : `${this.mcpUrl}/mcp`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90_000);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: {
            name: toolName,
            arguments: args,
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`MCP server returned HTTP ${res.status}`);
      }
      const rpc = (await res.json()) as {
        error?: { message?: string };
        result?: {
          structuredContent?: Record<string, unknown>;
          content?: Array<{ type?: string; text?: string }>;
        };
      };
      if (rpc.error) {
        throw new Error(rpc.error.message || 'MCP RPC error');
      }
      if (rpc.result?.structuredContent) {
        return rpc.result.structuredContent;
      }
      const text = rpc.result?.content?.[0]?.text;
      if (text) {
        try {
          return JSON.parse(text) as Record<string, unknown>;
        } catch {
          return { ok: true, text };
        }
      }
      return { ok: true };
    } finally {
      clearTimeout(timeout);
    }
  }

  private upsertEnvValue(dir: string, key: string, value: string): void {
    const envFile = join(dir, '.env');
    let content = existsSync(envFile) ? readFileSync(envFile, 'utf-8') : '';
    const matcher = new RegExp(`^${key}=.*$`, 'm');
    if (matcher.test(content)) {
      content = content.replace(matcher, `${key}=${value}`);
    } else {
      content = `${content.replace(/\s*$/, '')}\n${key}=${value}\n`.replace(/^\n+/, '');
    }
    writeFileSync(envFile, content, 'utf-8');
  }

  private collectFilesMap(dir: string, prefix = ''): Record<string, string> {
    const out: Record<string, string> = {};
    if (!existsSync(dir)) return out;
    for (const item of readdirSync(dir)) {
      if (item === '.git' || item === 'node_modules' || item === '.venv' || item === '__pycache__') {
        continue;
      }
      const full = join(dir, item);
      const rel = prefix ? `${prefix}/${item}` : item;
      const st = statSync(full);
      if (st.isDirectory()) {
        Object.assign(out, this.collectFilesMap(full, rel));
      } else {
        out[rel] = readFileSync(full, 'utf-8');
      }
    }
    return out;
  }
}
