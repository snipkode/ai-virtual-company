#!/usr/bin/env node
// MCP Flow Connector — development stage tracking (SDLC + Agent Code + deploy).
// Reads the app server state (same logic the UI uses) and reports, per
// project: current SDLC stage, every gate decision, agent task stages,
// verification gates, and deployment status. HTTP actions (verify/deploy)
// are exposed only when MCP_FLOW_ALLOW_ACTIONS=true.
// Env: MCP_FLOW_BASE_URL (default http://127.0.0.1:4000),
//      MCP_FLOW_TOKEN (optional Bearer for board endpoints),
//      MCP_FLOW_PORT=4107, MCP_FLOW_TOKEN_HTTP (optional Bearer for HTTP bridge)
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const BASE_URL = (process.env.MCP_FLOW_BASE_URL || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const TOKEN = (process.env.MCP_FLOW_TOKEN || '').trim();
const ALLOW_ACTIONS = (process.env.MCP_FLOW_ALLOW_ACTIONS || '').trim().toLowerCase() === 'true';

const STAGE_ORDER = [
  'board_approval',
  'architecture',
  'planning',
  'implementation',
  'code_review',
  'qa_security',
  'deployment',
];

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-json */ }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status} ${path}`;
    throw new Error(String(msg).slice(0, 400));
  }
  return data;
}

async function getState() {
  return api('/api/state');
}

async function getAgentTasks() {
  try {
    const data = await api('/api/agent/tasks');
    return Array.isArray(data?.tasks) ? data.tasks : [];
  } catch {
    return [];
  }
}

function summarizeProject(project, agentTasks) {
  const slug = project.slug;
  const reviews = Array.isArray(project.reviews) ? project.reviews : [];
  const stages = STAGE_ORDER.map((stage) => {
    const review = reviews.find((r) => r.stage === stage);
    return {
      stage,
      decision: review?.decision ?? 'pending',
      reviewer: review?.reviewerName ?? review?.reviewerAgentId ?? null,
      reviewerRole: review?.reviewerRole ?? null,
      notes: review?.notes ?? null,
      decidedAt: review?.decidedAt ?? null,
    };
  });
  const currentStage = project.sdlcStage ?? null;
  const currentIndex = currentStage ? STAGE_ORDER.indexOf(currentStage) : -1;
  const tasks = (agentTasks || [])
    .filter((t) => t.slug === slug)
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
    .map((t) => ({
      id: t.id,
      agent: t.agent ?? 'build',
      status: t.status,
      startedAt: t.startedAt ?? null,
      endedAt: t.endedAt ?? null,
      error: t.error ?? null,
      lineCount: t.lineCount ?? 0,
    }));
  const deployment = project.deployment
    ? {
        status: project.deployment.status,
        target: project.deployment.target,
        containerName: project.deployment.containerName,
        hostPort: project.deployment.hostPort,
        liveUrl: project.deployment.liveUrl,
        domainUrl: project.deployment.domainUrl ?? null,
        gitBranch: project.deployment.gitBranch ?? null,
        gitCommitSha: project.deployment.gitCommitSha ?? null,
        lastError: project.deployment.lastError,
        updatedAt: project.deployment.updatedAt,
      }
    : null;
  return {
    slug,
    title: project.title,
    stage: project.stage,
    sdlcStage: currentStage,
    stageIndex: currentIndex,
    totalStages: STAGE_ORDER.length,
    progressPct: currentIndex >= 0 ? Math.round(((currentIndex + 1) / STAGE_ORDER.length) * 100) : 0,
    gates: {
      buildPassed: Boolean(project.buildPassed),
      qaPassed: Boolean(project.qaPassed),
      securityPassed: Boolean(project.securityPassed),
      testSummary: project.testSummary ?? null,
    },
    stages,
    agentTasks: tasks,
    deployment,
    git: project.gitRepo
      ? {
          initialized: Boolean(project.gitRepo.initialized),
          branch: project.gitRepo.currentBranch ?? project.gitRepo.defaultBranch ?? null,
          latestCommitSha: project.gitRepo.latestCommitSha ?? null,
          remoteUrl: project.gitRepo.remoteUrl ?? null,
          pullRequests: (project.gitRepo.pullRequests ?? []).length,
        }
      : null,
    leadsCaptured: project.leadsCaptured ?? 0,
  };
}

function findProject(state, slug) {
  const projects = Array.isArray(state?.projects) ? state.projects : [];
  return projects.find((p) => p.slug === slug) ?? null;
}

export const TOOLS = [
  {
    name: 'flow_health',
    description: 'Check the development flow connector: app server reachability, project count, active SDLC stages.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'flow_list_projects',
    description: 'List tracked projects with SDLC stage, progress, gates, and deployment status.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'flow_project_status',
    description: 'Full stage-by-stage status for one project slug: SDLC gates, agent tasks, verification, git, and deployment.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
    },
  },
  {
    name: 'flow_stage_timeline',
    description: 'Chronological SDLC stage timeline for a project (decisions with timestamps).',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
    },
  },
  {
    name: 'flow_verify_project',
    description: 'Run verification for a project (updates QA/security gates and SDLC). Requires MCP_FLOW_ALLOW_ACTIONS=true and a board token.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
    },
  },
  {
    name: 'flow_deploy_project',
    description: 'Deploy a project container via the app server. Requires MCP_FLOW_ALLOW_ACTIONS=true and a board token.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        port: { type: 'number' },
        domain: { type: 'string' },
      },
      required: ['slug'],
    },
  },
];

export async function executeTool(name, args = {}) {
  try {
    switch (name) {
      case 'flow_health': {
        const state = await getState();
        const projects = Array.isArray(state?.projects) ? state.projects : [];
        const byStage = {};
        for (const p of projects) {
          const s = p.sdlcStage ?? 'none';
          byStage[s] = (byStage[s] ?? 0) + 1;
        }
        return {
          ok: true,
          service: 'mcp-flow-connector',
          baseUrl: BASE_URL,
          actionsEnabled: ALLOW_ACTIONS,
          projects: projects.length,
          byStage,
          directives: Array.isArray(state?.directives) ? state.directives.length : 0,
        };
      }
      case 'flow_list_projects': {
        const [state, tasks] = await Promise.all([getState(), getAgentTasks()]);
        const projects = (Array.isArray(state?.projects) ? state.projects : []).map((p) =>
          summarizeProject(p, tasks)
        );
        return { ok: true, count: projects.length, projects };
      }
      case 'flow_project_status': {
        const slug = String(args.slug || '').trim();
        if (!slug) return { ok: false, error: 'slug is required.' };
        const [state, tasks] = await Promise.all([getState(), getAgentTasks()]);
        const project = findProject(state, slug);
        if (!project) return { ok: false, error: `Project not found: ${slug}` };
        const directive = (state.directives ?? []).find((d) => d.id === project.directiveId) ?? null;
        return {
          ok: true,
          ...summarizeProject(project, tasks),
          directive: directive
            ? {
                id: directive.id,
                title: directive.title,
                status: directive.status,
                progressPct: directive.progressPct,
              }
            : null,
        };
      }
      case 'flow_stage_timeline': {
        const slug = String(args.slug || '').trim();
        if (!slug) return { ok: false, error: 'slug is required.' };
        const state = await getState();
        const project = findProject(state, slug);
        if (!project) return { ok: false, error: `Project not found: ${slug}` };
        const reviews = [...(project.reviews ?? [])].sort(
          (a, b) => (a.decidedAt ?? a.createdAt ?? 0) - (b.decidedAt ?? b.createdAt ?? 0)
        );
        return {
          ok: true,
          slug,
          sdlcStage: project.sdlcStage ?? null,
          stages: STAGE_ORDER.map((stage) => {
            const review = (project.reviews ?? []).find((r) => r.stage === stage);
            return {
              stage,
              decision: review?.decision ?? 'pending',
              decidedAt: review?.decidedAt ?? null,
              by: review?.decidedBy ?? null,
            };
          }),
          events: reviews.map((r) => ({
            stage: r.stage,
            decision: r.decision,
            at: r.decidedAt ?? r.createdAt ?? null,
            notes: r.notes,
          })),
        };
      }
      case 'flow_verify_project': {
        if (!ALLOW_ACTIONS) return { ok: false, error: 'Actions disabled. Set MCP_FLOW_ALLOW_ACTIONS=true to enable.' };
        const slug = String(args.slug || '').trim();
        if (!slug) return { ok: false, error: 'slug is required.' };
        const updated = await api(`/api/projects/${encodeURIComponent(slug)}/verify`, { method: 'POST', body: {} });
        const tasks = await getAgentTasks();
        return { ok: true, project: summarizeProject(updated, tasks) };
      }
      case 'flow_deploy_project': {
        if (!ALLOW_ACTIONS) return { ok: false, error: 'Actions disabled. Set MCP_FLOW_ALLOW_ACTIONS=true to enable.' };
        const slug = String(args.slug || '').trim();
        if (!slug) return { ok: false, error: 'slug is required.' };
        const body = {};
        if (typeof args.port === 'number') body.port = args.port;
        if (typeof args.domain === 'string' && args.domain.trim()) body.domain = args.domain.trim();
        const updated = await api(`/api/projects/${encodeURIComponent(slug)}/deploy-docker`, { method: 'POST', body });
        const tasks = await getAgentTasks();
        return { ok: true, project: summarizeProject(updated, tasks) };
      }
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-flow-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-flow-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4107,
    portEnv: 'MCP_FLOW_PORT',
    tokenEnv: 'MCP_FLOW_HTTP_TOKEN',
  });
}
