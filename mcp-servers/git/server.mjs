#!/usr/bin/env node
// MCP Git Connector — read-only git + GitHub CLI inspection.
// Runs the locally installed/logged-in `git` and `gh` binaries (no shell, no
// bundled credentials): git uses the user's own config/credential helper and
// gh uses its keyring login. Tokens are never returned.
// Env: MCP_GIT_WORKSPACE (default . = repo root the server is launched in;
//      a slug optionally selects a subdir/project inside it),
//      MCP_GIT_PORT=4103, MCP_GIT_TOKEN (optional Bearer token for HTTP bridge)
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const execFileAsync = promisify(execFile);
const SAFE_SLUG_RE = /^[a-z0-9_-]{1,80}$/i;
const WORKSPACE = resolve(process.env.MCP_GIT_WORKSPACE || '.');
const MAX_OUTPUT = 1024 * 1024;

// Strip anything secret-shaped from command output/errors before it can
// reach a tool result (gh tokens, credential-bearing remote URLs).
function sanitize(text) {
  return String(text ?? '')
    .replace(/\b(gh[oprs]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/g, '***')
    .replace(/(https?:\/\/)[^/\s@]+@/g, '$1***@');
}

function targetDir(slug) {
  if (!slug) return { dir: WORKSPACE };
  const s = String(slug);
  if (!SAFE_SLUG_RE.test(s)) return { error: 'Invalid slug format.' };
  return { dir: join(WORKSPACE, s) };
}

// Run a binary without a shell. Environment is inherited on purpose so git's
// credential helper and gh's keyring login (the user's local session) apply.
// Resolves { stdout, stderr } combined-on-error; throws a sanitized Error.
async function run(bin, args, { cwd, timeout = 15000 } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      timeout,
      maxBuffer: MAX_OUTPUT,
    });
    return { stdout: stdout || '', stderr: stderr || '' };
  } catch (err) {
    const out = sanitize((err?.stdout || '').toString());
    const errOut = sanitize((err?.stderr || '').toString());
    const detail = (errOut || out || (err instanceof Error ? err.message : String(err)))
      .split('\n')
      .filter(Boolean)
      .slice(0, 4)
      .join(' ');
    const wrapped = new Error(sanitize(detail) || `${bin} failed`);
    wrapped.code = err?.code;
    throw wrapped;
  }
}

async function runGit(dir, gitArgs, timeout) {
  const { stdout, stderr } = await run('git', ['-C', dir, ...gitArgs], { timeout });
  return (stdout || stderr || '').trim();
}

async function gitVersion() {
  try {
    const { stdout } = await run('git', ['--version'], { timeout: 4000 });
    return stdout.trim().split('\n')[0] || null;
  } catch {
    return null;
  }
}

async function getGhStatus() {
  let version = null;
  try {
    const { stdout } = await run('gh', ['--version'], { timeout: 4000 });
    version = stdout.trim().split('\n')[0] || null;
  } catch {
    return { available: false, version: null, authenticated: false, account: null, host: null };
  }
  const status = { available: true, version, authenticated: false, account: null, host: null };
  try {
    // `gh auth status` prints to stderr; run() only surfaces it on failure,
    // so call execFile directly here and read both streams.
    const { stdout, stderr } = await execFileAsync('gh', ['auth', 'status'], {
      timeout: 10000,
      maxBuffer: MAX_OUTPUT,
    });
    const text = `${stdout || ''}\n${stderr || ''}`;
    const login = text.match(/Logged in to (\S+) account (\S+)/);
    if (login) {
      status.authenticated = true;
      status.host = login[1];
      if (!/Active account:\s*true/.test(text) && /Active account:\s*false/.test(text)) {
        status.account = null;
      } else {
        status.account = login[2];
      }
    }
  } catch (err) {
    // Not logged in (or expired): keep available/version, authenticated=false.
    status.authError = sanitize(
      ((err?.stderr || '').toString() || (err?.stdout || '').toString())
        .split('\n').filter(Boolean).slice(0, 3).join(' ')
    ) || undefined;
  }
  return status;
}

async function repoRootOf(dir) {
  try {
    return sanitize(await runGit(dir, ['rev-parse', '--show-toplevel'], 4000)) || null;
  } catch {
    return null;
  }
}

async function gitIdentityName(dir) {
  try {
    return sanitize(await runGit(dir, ['config', 'user.name'], 4000)) || null;
  } catch {
    return null;
  }
}

export const TOOLS = [
  {
    name: 'git_status',
    description:
      'Read-only `git status --porcelain` using the locally logged-in git. ' +
      'Omit slug for the workspace/repo root; slug selects a subdir/project inside MCP_GIT_WORKSPACE.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } } },
  },
  {
    name: 'git_log',
    description: 'Recent commit log (`git log --oneline`) via the local git.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, limit: { type: 'number' } },
    },
  },
  {
    name: 'git_diff_stat',
    description: 'Working-tree diff summary (`git diff --stat HEAD`) via the local git.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } } },
  },
  {
    name: 'git_info',
    description:
      'Local repo identity: repo root, current branch, HEAD, sanitized remotes, ' +
      'and configured user.name — all from the locally logged-in git.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } } },
  },
  {
    name: 'git_health',
    description:
      'Check local tooling: git version, repo root, git identity, and whether the ' +
      'local `gh` CLI is installed/logged in (account only, never the token).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'gh_auth_status',
    description:
      'Status of the locally logged-in `gh` CLI (host, account, active). ' +
      'Uses the gh keyring session; never returns a token.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'gh_repo_view',
    description:
      'View the GitHub repo for the current directory via local `gh repo view` ' +
      '(name, description, URL, default branch, visibility). Requires `gh auth login` once.',
    inputSchema: { type: 'object', properties: { slug: { type: 'string' } } },
  },
  {
    name: 'gh_pr_list',
    description: 'List pull requests via local `gh pr list` (read-only, logged-in gh session).',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, limit: { type: 'number' } },
    },
  },
  {
    name: 'gh_issue_list',
    description: 'List issues via local `gh issue list` (read-only, logged-in gh session).',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' }, limit: { type: 'number' } },
    },
  },
];

function clampLimit(value, fallback = 10) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, Math.floor(n))) : fallback;
}

function parseGhJsonList(stdout) {
  const parsed = JSON.parse(stdout);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => ({
    ...item,
    author: item?.author?.login ?? item?.author ?? null,
    labels: Array.isArray(item?.labels)
      ? item.labels.map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean)
      : undefined,
  }));
}

export async function executeTool(name, args = {}) {
  try {
    if (name === 'git_health') {
      const [version, gh, root, userName] = await Promise.all([
        gitVersion(),
        getGhStatus(),
        repoRootOf(WORKSPACE),
        gitIdentityName(WORKSPACE),
      ]);
      return {
        ok: version !== null,
        service: 'mcp-git-connector',
        gitVersion: version,
        workspace: WORKSPACE,
        repoRoot: root,
        gitUserName: userName,
        gh,
      };
    }

    if (name === 'gh_auth_status') {
      const gh = await getGhStatus();
      return gh.available
        ? { ok: gh.authenticated, service: 'gh', ...gh, error: gh.authenticated ? undefined : 'gh is not logged in — run `gh auth login` locally.' }
        : { ok: false, service: 'gh', ...gh, error: 'gh CLI not found in PATH.' };
    }

    const known = ['git_status', 'git_log', 'git_diff_stat', 'git_info', 'gh_repo_view', 'gh_pr_list', 'gh_issue_list'];
    if (!known.includes(name)) {
      return { ok: false, error: `Unknown tool: ${name}` };
    }

    const { dir, error } = targetDir(args.slug);
    if (error) return { ok: false, error };
    if (!existsSync(dir)) return { ok: false, error: `Project dir not found: ${dir}` };

    if (name === 'git_status') {
      const out = await runGit(dir, ['status', '--porcelain']);
      return { ok: true, slug: args.slug || null, clean: out.length === 0, status: out };
    }
    if (name === 'git_log') {
      const limit = clampLimit(args.limit, 10);
      const out = await runGit(dir, ['log', '--oneline', `-${limit}`]);
      return { ok: true, slug: args.slug || null, commits: out ? out.split('\n') : [] };
    }
    if (name === 'git_diff_stat') {
      const out = await runGit(dir, ['diff', '--stat', 'HEAD']);
      return { ok: true, slug: args.slug || null, diffStat: out };
    }
    if (name === 'git_info') {
      const [root, branchRaw, head, remoteNames, userName] = await Promise.all([
        repoRootOf(dir),
        runGit(dir, ['branch', '--show-current'], 4000).catch(() => ''),
        runGit(dir, ['rev-parse', '--short', 'HEAD'], 4000).catch(() => ''),
        runGit(dir, ['remote'], 4000).catch(() => ''),
        gitIdentityName(dir),
      ]);
      const remotes = [];
      for (const remoteName of remoteNames ? remoteNames.split('\n').filter(Boolean) : []) {
        let url = null;
        try {
          url = sanitize(await runGit(dir, ['remote', 'get-url', remoteName], 4000));
        } catch { /* remote without url */ }
        remotes.push({ name: remoteName, url });
      }
      return {
        ok: true,
        slug: args.slug || null,
        repoRoot: root,
        branch: branchRaw || (head ? '(detached HEAD)' : null),
        head: head || null,
        remotes,
        gitUserName: userName,
      };
    }

    // gh_* tools below run in the target dir so gh resolves the same repo
    // the local git login/remote points at.
    const gh = await getGhStatus();
    if (!gh.available) return { ok: false, error: 'gh CLI not found in PATH.' };
    if (!gh.authenticated) {
      return { ok: false, error: 'gh is not logged in — run `gh auth login` locally first.' };
    }

    if (name === 'gh_repo_view') {
      const fields = 'nameWithOwner,description,url,defaultBranchRef,isPrivate';
      const { stdout } = await run('gh', ['repo', 'view', '--json', fields], { cwd: dir });
      const repo = JSON.parse(stdout);
      return {
        ok: true,
        slug: args.slug || null,
        account: gh.account,
        repo: {
          nameWithOwner: repo.nameWithOwner,
          description: repo.description || null,
          url: sanitize(repo.url || ''),
          defaultBranch: repo.defaultBranchRef?.name || null,
          isPrivate: Boolean(repo.isPrivate),
        },
      };
    }
    if (name === 'gh_pr_list') {
      const limit = clampLimit(args.limit, 10);
      const fields = 'number,title,state,author,url,createdAt,headRefName,isDraft,labels';
      const { stdout } = await run('gh', ['pr', 'list', '--limit', String(limit), '--json', fields], { cwd: dir });
      return { ok: true, slug: args.slug || null, account: gh.account, pullRequests: parseGhJsonList(stdout) };
    }
    const limit = clampLimit(args.limit, 10);
    const fields = 'number,title,state,author,url,createdAt,labels';
    const { stdout } = await run('gh', ['issue', 'list', '--limit', String(limit), '--json', fields], { cwd: dir });
    return { ok: true, slug: args.slug || null, account: gh.account, issues: parseGhJsonList(stdout) };
  } catch (err) {
    return { ok: false, slug: args.slug || null, error: sanitize(err instanceof Error ? err.message : String(err)) };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-git-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-git-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4103,
    portEnv: 'MCP_GIT_PORT',
    tokenEnv: 'MCP_GIT_TOKEN',
  });
}
