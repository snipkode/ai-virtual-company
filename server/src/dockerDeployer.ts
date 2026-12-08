import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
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

  public async deployProject(
    slug: string,
    projectDir: string,
    preferredPort?: number,
    gitMeta?: { branch?: string | null; commitSha?: string | null }
  ): Promise<ProjectDeploymentInfo> {
    if (!SAFE_SLUG_RE.test(slug)) {
      throw new Error('Invalid project slug for Docker deployment.');
    }

    const hostPort = this.allocatePort(preferredPort);
    const containerName = `avc-${slug.toLowerCase()}`;
    const imageTag = `avc-client-${slug.toLowerCase()}:latest`;
    const gitBranch = gitMeta?.branch ?? 'main';
    const gitCommitSha = gitMeta?.commitSha ?? null;

    if (this.mcpUrl) {
      try {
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
        return {
          target: 'mcp_docker',
          status: 'failed',
          containerName,
          imageTag,
          hostPort,
          liveUrl: null,
          lastError: err instanceof Error ? err.message : String(err),
          gitBranch,
          gitCommitSha,
          updatedAt: Date.now(),
        };
      }
    }

    try {
      const buildArgs = ['build', '-t', imageTag];
      if (gitCommitSha) {
        buildArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
      }
      buildArgs.push('--label', `avc.git.branch=${gitBranch}`, '.');

      await execFileAsync('docker', buildArgs, {
        cwd: projectDir,
        timeout: 90_000,
      });

      try {
        await execFileAsync('docker', ['rm', '-f', containerName], {
          timeout: 10_000,
        });
      } catch {
        // Ignore if container did not previously exist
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
      if (gitCommitSha) {
        runArgs.push('--label', `avc.git.commit=${gitCommitSha}`);
      }
      runArgs.push('-p', `${hostPort}:3000`, imageTag);

      await execFileAsync('docker', runArgs, { timeout: 15_000 });

      return {
        target: 'docker_cli',
        status: 'running',
        containerName,
        imageTag,
        hostPort,
        liveUrl: `http://${this.publicHost}:${hostPort}`,
        lastError: null,
        gitBranch,
        gitCommitSha,
        updatedAt: Date.now(),
      };
    } catch (err) {
      return {
        target: 'docker_cli',
        status: 'failed',
        containerName,
        imageTag,
        hostPort,
        liveUrl: null,
        lastError:
          err instanceof Error
            ? err.message.split('\n').slice(0, 2).join(' ')
            : String(err),
        gitBranch,
        gitCommitSha,
        updatedAt: Date.now(),
      };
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

    try {
      await execFileAsync('docker', ['rm', '-f', containerName], {
        timeout: 10_000,
      });
    } catch {
      // Container already removed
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
