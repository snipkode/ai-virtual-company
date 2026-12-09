import { execFile } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface GitCommitResult {
  branch: string;
  commitSha: string | null;
  diffSummary: string;
  filesChanged: number;
}

export interface GitMergeResult {
  merged: boolean;
  mergeCommitSha: string | null;
}

/**
 * Manages real per-project local Git repositories (`main`, PR feature branches,
 * real git commits, diffs, and `--no-ff` merges) for Docker-ready builds.
 */
export class GitWorkspaceManager {
  private readonly repoLocks = new Map<string, Promise<unknown>>();

  private withLock<T>(projectDir: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.repoLocks.get(projectDir) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.repoLocks.set(
      projectDir,
      next.catch(() => undefined)
    );
    return next;
  }

  public runExclusive<T>(projectDir: string, fn: () => Promise<T>): Promise<T> {
    return this.withLock(projectDir, fn);
  }

  private async runGit(
    projectDir: string,
    args: string[]
  ): Promise<string> {
    const { stdout } = await execFileAsync('git', args, {
      cwd: projectDir,
      timeout: 10_000,
    });
    return stdout.trim();
  }

  private ensureGitIgnoreFiles(projectDir: string): void {
    const dockerIgnorePath = join(projectDir, '.dockerignore');
    if (!existsSync(dockerIgnorePath)) {
      writeFileSync(
        dockerIgnorePath,
        '.git\nnode_modules\n.venv\n__pycache__\n*.log\n',
        'utf-8'
      );
    }
    const gitIgnorePath = join(projectDir, '.gitignore');
    if (!existsSync(gitIgnorePath)) {
      writeFileSync(
        gitIgnorePath,
        'node_modules/\n.venv/\n__pycache__/\n*.log\n*.db\n',
        'utf-8'
      );
    }
  }

  public async ensureRepoInitialized(
    projectDir: string,
    title: string
  ): Promise<{ initialized: boolean; commitSha: string | null }> {
    return this.withLock(projectDir, async () => {
      try {
        if (!existsSync(join(projectDir, '.git'))) {
          await this.runGit(projectDir, ['init', '-b', 'main']);
        }
        await this.runGit(projectDir, [
          'config',
          'user.name',
          'AI Virtual Company',
        ]);
        await this.runGit(projectDir, [
          'config',
          'user.email',
          'ai@virtual-company.local',
        ]);
        this.ensureGitIgnoreFiles(projectDir);
        await this.runGit(projectDir, ['add', '-A']);

        const status = await this.runGit(projectDir, ['status', '--porcelain']);
        const existingSha = await this.safeHeadSha(projectDir);
        if (status || !existingSha) {
          await this.runGit(projectDir, [
            'commit',
            '--allow-empty',
            '-m',
            `chore: initialize ${title} workspace`,
          ]);
        }
        const sha = await this.safeHeadSha(projectDir);
        return { initialized: true, commitSha: sha };
      } catch {
        return { initialized: false, commitSha: null };
      }
    });
  }

  public async commitFeatureBranch(
    projectDir: string,
    branchName: string,
    authorName: string,
    authorEmail: string,
    commitMessage: string
  ): Promise<GitCommitResult> {
    return this.withLock(projectDir, async () => {
      const safeBranch = branchName
        .toLowerCase()
        .replace(/[^a-z0-9/_-]+/g, '-')
        .slice(0, 60);
      try {
        if (!existsSync(join(projectDir, '.git'))) {
          await this.runGit(projectDir, ['init', '-b', 'main']);
          await this.runGit(projectDir, ['config', 'user.name', 'AI Virtual Company']);
          await this.runGit(projectDir, ['config', 'user.email', 'ai@virtual-company.local']);
        }
        this.ensureGitIgnoreFiles(projectDir);

        // Ensure base main exists before branching
        const headSha = await this.safeHeadSha(projectDir);
        if (!headSha) {
          await this.runGit(projectDir, ['add', '-A']);
          await this.runGit(projectDir, [
            'commit',
            '--allow-empty',
            '-m',
            'chore: initial main baseline',
          ]);
        }

        await this.runGit(projectDir, ['checkout', '-B', safeBranch]);
        await this.runGit(projectDir, ['add', '-A']);

        const changedRaw = await this.runGit(projectDir, [
          'status',
          '--porcelain',
        ]);
        const changedLines = changedRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        await this.runGit(projectDir, [
          'commit',
          '--allow-empty',
          `--author=${authorName} <${authorEmail}>`,
          '-m',
          commitMessage,
        ]);

        const commitSha = await this.safeHeadSha(projectDir);
        let diffSummary = `${changedLines.length} file(s) committed on ${safeBranch}`;
        try {
          const statLine = await this.runGit(projectDir, [
            'show',
            '--stat',
            '--format=',
            '-1',
          ]);
          const lastLine = statLine.split(/\r?\n/).filter(Boolean).pop();
          if (lastLine) diffSummary = lastLine.trim();
        } catch {
          // Keep compact fallback summary
        }

        // Return working tree cleanly to main while keeping PR branch ref intact
        await this.runGit(projectDir, ['checkout', 'main']);

        return {
          branch: safeBranch,
          commitSha,
          diffSummary,
          filesChanged: Math.max(1, changedLines.length),
        };
      } catch {
        return {
          branch: safeBranch,
          commitSha: null,
          diffSummary: `PR branch ${safeBranch}`,
          filesChanged: 1,
        };
      }
    });
  }

  public async mergePullRequest(
    projectDir: string,
    branchName: string,
    reviewerName: string,
    prTitle: string
  ): Promise<GitMergeResult> {
    return this.withLock(projectDir, async () => {
      try {
        await this.runGit(projectDir, ['checkout', 'main']);
        await this.runGit(projectDir, [
          'merge',
          '--no-ff',
          '-X',
          'theirs',
          branchName,
          '-m',
          `Merge PR (${branchName}): ${prTitle} [reviewed by ${reviewerName}]`,
        ]);
        const mergeCommitSha = await this.safeHeadSha(projectDir);
        return { merged: true, mergeCommitSha };
      } catch {
        // Fallback: ensure workspace files are committed directly on main if branch merge raced
        try {
          await this.runGit(projectDir, ['checkout', 'main']);
          await this.runGit(projectDir, ['add', '-A']);
          const status = await this.runGit(projectDir, ['status', '--porcelain']);
          if (status) {
            await this.runGit(projectDir, [
              'commit',
              '-m',
              `merge(${branchName}): ${prTitle}`,
            ]);
          }
          const sha = await this.safeHeadSha(projectDir);
          return { merged: Boolean(sha), mergeCommitSha: sha };
        } catch {
          return { merged: false, mergeCommitSha: null };
        }
      }
    });
  }

  public async syncMainWorkspace(
    projectDir: string,
    commitMessage: string
  ): Promise<string | null> {
    return this.withLock(projectDir, async () => {
      try {
        if (!existsSync(join(projectDir, '.git'))) return null;
        await this.runGit(projectDir, ['checkout', 'main']);
        await this.runGit(projectDir, ['add', '-A']);
        const status = await this.runGit(projectDir, ['status', '--porcelain']);
        if (status) {
          await this.runGit(projectDir, ['commit', '-m', commitMessage]);
        }
        return await this.safeHeadSha(projectDir);
      } catch {
        return null;
      }
    });
  }

  public async getCommitDiff(
    projectDir: string,
    ref = 'HEAD'
  ): Promise<string> {
    if (!/^[a-zA-Z0-9._/-]{1,64}$/.test(ref)) {
      throw new Error('Invalid git commit or branch reference.');
    }
    return this.withLock(projectDir, async () => {
      try {
        if (!existsSync(join(projectDir, '.git'))) {
          return 'Local Git repository not initialized yet.';
        }
        const raw = await this.runGit(projectDir, [
          'show',
          '--stat',
          '--patch',
          ref,
        ]);
        return raw.slice(0, 14_000) || 'No diff recorded for this reference.';
      } catch (err) {
        return err instanceof Error ? err.message : 'Unable to read commit diff.';
      }
    });
  }

  public async pushToRemote(
    projectDir: string,
    remoteUrl: string,
    branch = 'main',
    token?: string
  ): Promise<{ ok: boolean; remoteUrl: string; output: string }> {
    const cleanUrl = remoteUrl.trim();
    if (!cleanUrl || cleanUrl.startsWith('-') || cleanUrl.length > 300) {
      throw new Error('Invalid git remote URL or path.');
    }
    if (!/^[a-zA-Z0-9._/-]{1,64}$/.test(branch) || branch.startsWith('-')) {
      throw new Error('Invalid git branch name.');
    }

    return this.withLock(projectDir, async () => {
      try {
        if (!existsSync(join(projectDir, '.git'))) {
          await this.runGit(projectDir, ['init', '-b', 'main']);
        }
        await this.runGit(projectDir, ['config', 'user.name', 'AI Virtual Company']);
        await this.runGit(projectDir, ['config', 'user.email', 'ai@virtual-company.local']);
        if (!(await this.safeHeadSha(projectDir))) {
          await this.runGit(projectDir, ['add', '-A']);
          await this.runGit(projectDir, [
            'commit',
            '--allow-empty',
            '-m',
            'chore: initial commit before remote push',
          ]);
        }
        try {
          await this.runGit(projectDir, ['remote', 'set-url', 'origin', cleanUrl]);
        } catch {
          await this.runGit(projectDir, ['remote', 'add', 'origin', cleanUrl]);
        }

        const pushArgs: string[] = [];
        if (token?.trim() && cleanUrl.startsWith('https://')) {
          const basic = Buffer.from(`x-access-token:${token.trim()}`).toString('base64');
          pushArgs.push('-c', `http.extraheader=Authorization: Basic ${basic}`);
        }
        pushArgs.push('push', '-u', 'origin', `${branch}:${branch}`);

        const { stdout, stderr } = await execFileAsync('git', pushArgs, {
          cwd: projectDir,
          timeout: 25_000,
        });
        const summary = [stdout, stderr].filter(Boolean).join('\n').trim() || `Pushed ${branch} to origin.`;
        return { ok: true, remoteUrl: cleanUrl, output: summary };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, remoteUrl: cleanUrl, output: msg };
      }
    });
  }

  private async safeHeadSha(projectDir: string): Promise<string | null> {
    try {
      const sha = await this.runGit(projectDir, ['rev-parse', '--short', 'HEAD']);
      return sha || null;
    } catch {
      return null;
    }
  }
}
