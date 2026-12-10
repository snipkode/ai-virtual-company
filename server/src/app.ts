import { execFile } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

function codeServerContainerName(slug: string): string {
  return `avc-code-${slug}`.replace(/[^a-zA-Z0-9_.-]/g, '-').slice(0, 63);
}

function codeServerHostPort(slug: string): number {
  const base = Number(process.env.MCP_CS_PORT_BASE || 18080) || 18080;
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return base + (hash % 500);
}
import { existsSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { resolve } from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  formatMoneyValue,
  type AuthStatusResponse,
  type AgentTaskSummary,
  type CompanyStateSnapshot,
  type CurrencyCode,
  type LanguageCode,
  type LlmBrainMode,
  type PortalRole,
  type ProjectInvoiceRecord,
  type TaskPriority,
  type WsServerEvent,
} from '../../shared/types.js';
import { AgentRunner, AgentTaskError } from './agentRunner.js';
import { CompanyDatabase } from './database.js';
import { HybridAiBrain } from './llmProvider.js';
import { CompanySimulation } from './simulation.js';

const execFileAsync = promisify(execFile);

export interface ServerOptions {
  dbPath: string;
  llmMode?: LlmBrainMode;
  llmApiKey?: string;
  llmBaseUrl?: string;
  llmModel?: string;
  corsOrigin?: string;
  rateLimitMax?: number;
  staticDir?: string;
  workspaceDir?: string;
  mcpDockerUrl?: string;
  mcpDockerToken?: string;
  dockerPublicHost?: string;
  boardAuthToken?: string;
  clientPortalToken?: string;
  clientAllowedSlugs?: string[];
  proxyBaseDomain?: string;
  billingWebhookSecret?: string;
  agentRunnerEnabled?: boolean;
  agentBinary?: string;
  agentWorkspaceRoot?: string;
  agentModel?: string;
  agentName?: string;
  agentAutoApprove?: boolean;
  agentStandalone?: boolean;
  agentTimeoutMs?: number;
  agentMaxConcurrent?: number;
}

export interface VirtualCompanyServer {
  app: express.Express;
  httpServer: Server;
  wss: WebSocketServer;
  simulation: CompanySimulation;
  brain: HybridAiBrain;
  db: CompanyDatabase;
  agentRunner: AgentRunner;
  close: () => Promise<void>;
}

const SAFE_SLUG_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_REL_PATH_RE = /^[a-zA-Z0-9._/-]{1,160}$/;

function paramStr(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const record = hits.get(ip);

    if (!record || now > record.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      if (hits.size > 2000) {
        for (const [k, v] of hits.entries()) {
          if (now > v.resetAt) hits.delete(k);
        }
      }
      next();
      return;
    }

    if (record.count >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please retry shortly.',
        retryAfterSec: Math.ceil((record.resetAt - now) / 1000),
      });
      return;
    }

    record.count += 1;
    next();
  };
}

export function createVirtualCompanyServer(
  options: ServerOptions
): VirtualCompanyServer {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = options.corsOrigin
    ? options.corsOrigin
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;

  app.use(
    cors({
      origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : true,
    })
  );

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self)');
    next();
  });

  app.use(express.json({ limit: '512kb' }));

  const boardAuthToken =
    options.boardAuthToken?.trim() ?? process.env.AVC_BOARD_TOKEN?.trim() ?? '';
  const clientPortalToken =
    options.clientPortalToken?.trim() ?? process.env.AVC_CLIENT_TOKEN?.trim() ?? '';
  const rawAllowed = options.clientAllowedSlugs ??
    (process.env.AVC_CLIENT_PROJECTS
      ? process.env.AVC_CLIENT_PROJECTS.split(',').map((s) => s.trim()).filter(Boolean)
      : []);
  const clientAllowedSlugs: string[] | null =
    rawAllowed.length > 0 ? rawAllowed : null;

  const authRequired = Boolean(boardAuthToken || clientPortalToken);
  const signingSecret = createHmac(
    'sha256',
    `${boardAuthToken}|${clientPortalToken}|avc-session-key`
  )
    .update(randomBytes(8).toString('hex'))
    .digest();

  const safeEqual = (a: string, b: string): boolean => {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    return ab.length === bb.length && timingSafeEqual(ab, bb);
  };

  interface SessionPayload {
    role: PortalRole;
    allowedSlugs: string[] | null;
    exp: number;
  }

  const signSessionToken = (role: PortalRole, allowedSlugs: string[] | null): string => {
    const payload: SessionPayload = {
      role,
      allowedSlugs,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = createHmac('sha256', signingSecret).update(encoded).digest('base64url');
    return `avcs_${encoded}.${sig}`;
  };

  const verifySessionToken = (token: string): SessionPayload | null => {
    if (!token.startsWith('avcs_')) return null;
    const raw = token.slice(5);
    const dot = raw.indexOf('.');
    if (dot <= 0) return null;
    const encoded = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = createHmac('sha256', signingSecret).update(encoded).digest('base64url');
    if (!safeEqual(sig, expected)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
      if (!parsed.exp || Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const extractToken = (req: Request): string => {
    const authHeader = req.headers.authorization?.trim() ?? '';
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const qTok = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    return qTok;
  };

  const resolveAuth = (token: string): AuthStatusResponse => {
    if (!authRequired) {
      return {
        required: false,
        clientPortalEnabled: true,
        authenticated: true,
        role: 'board_admin',
        allowedSlugs: null,
      };
    }
    if (boardAuthToken && token && safeEqual(token, boardAuthToken)) {
      return {
        required: true,
        clientPortalEnabled: Boolean(clientPortalToken),
        authenticated: true,
        role: 'board_admin',
        allowedSlugs: null,
      };
    }
    if (clientPortalToken && token && safeEqual(token, clientPortalToken)) {
      return {
        required: true,
        clientPortalEnabled: true,
        authenticated: true,
        role: 'client_viewer',
        allowedSlugs: clientAllowedSlugs,
      };
    }
    const session = token ? verifySessionToken(token) : null;
    if (session) {
      return {
        required: true,
        clientPortalEnabled: Boolean(clientPortalToken),
        authenticated: true,
        role: session.role,
        allowedSlugs: session.allowedSlugs,
      };
    }
    return {
      required: true,
      clientPortalEnabled: Boolean(clientPortalToken),
      authenticated: false,
      role: 'client_viewer',
      allowedSlugs: clientAllowedSlugs,
    };
  };

  const redactSnapshotForClient = (
    snap: CompanyStateSnapshot,
    allowedSlugs: string[] | null
  ): CompanyStateSnapshot => {
    const visibleProjects = allowedSlugs
      ? snap.projects.filter((p) => allowedSlugs.includes(p.slug))
      : snap.projects;
    const visibleDirectiveIds = new Set(visibleProjects.map((p) => p.directiveId));
    return {
      ...snap,
      directives: snap.directives.filter((d) => visibleDirectiveIds.has(d.id)),
      approvals: [],
      tickets: [],
      projects: visibleProjects,
      llmStatus: {
        ...snap.llmStatus,
        providerUrl: '',
      },
    };
  };

  const canAccessProject = (auth: AuthStatusResponse, slug: string): boolean => {
    if (auth.role === 'board_admin') return true;
    if (!auth.allowedSlugs) return true;
    return auth.allowedSlugs.includes(slug);
  };

  const requireReadAuth = (req: Request, res: Response, next: NextFunction) => {
    const auth = resolveAuth(extractToken(req));
    if (!auth.authenticated) {
      res.status(401).json({
        error: 'Authentication required. Sign in with Board Admin or Client Portal credentials.',
        authRequired: true,
      });
      return;
    }
    (req as Request & { auth?: AuthStatusResponse }).auth = auth;
    next();
  };

  const requireBoardAuth = (req: Request, res: Response, next: NextFunction) => {
    const auth = resolveAuth(extractToken(req));
    if (!auth.authenticated) {
      res.status(401).json({
        error: 'Unauthorized: valid Bearer token required.',
        authRequired: true,
      });
      return;
    }
    if (auth.role !== 'board_admin') {
      res.status(403).json({
        error: 'Forbidden: Board Admin role required for this action.',
      });
      return;
    }
    next();
  };

  const writeLimiter = createRateLimiter(options.rateLimitMax ?? 120, 60_000);

  const httpServer = createServer(app);
  // Allow long-running local Ollama vibecoding/revision requests (up to 16 min)
  httpServer.requestTimeout = 960_000;
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  const broadcast = (event: WsServerEvent) => {
    const rawPayload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const meta = (client as WebSocket & { auth?: AuthStatusResponse }).auth;
      // Agent task prompts/cwds are board-only internal detail.
      if (event.type === 'agent_task_upsert' && meta?.role !== 'board_admin') continue;
      if (event.type === 'snapshot' && meta?.role === 'client_viewer') {
        client.send(
          JSON.stringify({
            type: 'snapshot',
            payload: redactSnapshotForClient(event.payload, meta.allowedSlugs),
          } satisfies WsServerEvent)
        );
      } else {
        client.send(rawPayload);
      }
    }
  };

  const db = new CompanyDatabase(options.dbPath);
  const savedLlm = db.loadLlmSettings();

  const envLlm = {
    mode: options.llmMode,
    apiKey: options.llmApiKey,
    baseUrl: options.llmBaseUrl,
    model: options.llmModel,
  };
  const envHasKey = Boolean(options.llmApiKey?.trim());
  const savedHasKey = Boolean(savedLlm?.apiKey?.trim());
  const preferEnv = !savedLlm || (envHasKey && !savedHasKey);

  const brain = new HybridAiBrain(
    preferEnv
      ? envLlm
      : {
          mode: savedLlm!.mode,
          apiKey: savedLlm!.apiKey,
          baseUrl: savedLlm!.baseUrl,
          model: savedLlm!.model,
        }
  );

  const simulation = new CompanySimulation(
    db,
    brain,
    broadcast,
    options.workspaceDir,
    false,
    {
      mcpUrl: options.mcpDockerUrl,
      mcpToken: options.mcpDockerToken,
      publicHost: options.dockerPublicHost,
      proxyBaseDomain: options.proxyBaseDomain,
    }
  );
  const webhookSecret =
    options.billingWebhookSecret?.trim() ??
    process.env.AVC_WEBHOOK_SECRET?.trim() ??
    '';

  const MAX_QA_AUTO_RETRIES = 2;
  const qaFixAttempts = new Map<string, number>();
  const lastAgentLineAt = new Map<string, number>();

  const agentRunner = new AgentRunner({
    persist: (task) => db.upsertAgentTask(task),
    initialTasks: db.loadAgentTasks(),
    // Agent Code is on by default; AGENT_RUNNER_ENABLED=false turns it off.
    enabled:
      options.agentRunnerEnabled ??
      (process.env.AGENT_RUNNER_ENABLED?.trim().toLowerCase() !== 'false'),
    binary: options.agentBinary ?? process.env.OPENCODE_BIN,
    workspaceRoot:
      options.agentWorkspaceRoot ??
      process.env.AGENT_WORKSPACE_ROOT ??
      simulation.workspace.getRootDir(),
    timeoutMs:
      options.agentTimeoutMs ??
      (process.env.AGENT_TASK_TIMEOUT_MS ? Number(process.env.AGENT_TASK_TIMEOUT_MS) : undefined),
    model: options.agentModel ?? process.env.AGENT_MODEL,
    agent: options.agentName ?? process.env.AGENT_NAME,
    autoApprove:
      options.agentAutoApprove ??
      (process.env.AGENT_AUTO_APPROVE?.trim().toLowerCase() === 'true'),
    standalone:
      options.agentStandalone ??
      (process.env.AGENT_STANDALONE?.trim().toLowerCase() === 'true'),
    maxConcurrent:
      options.agentMaxConcurrent ??
      (process.env.AGENT_MAX_CONCURRENT ? Number(process.env.AGENT_MAX_CONCURRENT) : undefined),
    onTaskUpdate: (task) => {
      broadcast({ type: 'agent_task_upsert', payload: task });
      if (task.status === 'done' && task.slug) {
        if (task.agent !== 'plan') {
          simulation.syncProjectFilesFromDisk(task.slug);
          // Track QA & Security (and CTO release on pass) from the real
          // verification; on rejection, dispatch bounded Agent Code fix
          // tasks, then stop and escalate for manual intervention.
          void simulation
            .verifyProjectNow(task.slug)
            .then((verified) => {
              if (!verified || !task.slug) return;
              if (verified.buildPassed && verified.qaPassed && verified.securityPassed) {
                qaFixAttempts.delete(task.slug);
                return;
              }
              const attempts = qaFixAttempts.get(task.slug) ?? 0;
              if (attempts >= MAX_QA_AUTO_RETRIES) {
                simulation.noteQaRetriesExhausted(task.slug, attempts);
                return;
              }
              qaFixAttempts.set(task.slug, attempts + 1);
              agentRunner.createTask({
                prompt:
                  `Fix the verification failures for this project workspace.\n\n` +
                  `Project: ${verified.title} (${task.slug})\n` +
                  `Gate results — build: ${verified.buildPassed ? 'PASS' : 'FAIL'}, QA: ${verified.qaPassed ? 'PASS' : 'FAIL'}, security: ${verified.securityPassed ? 'PASS' : 'FAIL'}.\n` +
                  `Test summary: ${verified.testSummary ?? 'see reports'}\n` +
                  `Read 04-code-review.md, 05-qa-report.md and 06-security-audit.md in this workspace for the exact failures, fix them, rerun the project's tests/build yourself, and finish with a summary of changed files and verification results.`,
                slug: task.slug,
                agent: 'build',
              });
            })
            .catch(() => {});
        }
        simulation.syncSdlcForAgentTask(task);
        const linked = agentRunner.list().filter((t) => t.slug === task.slug);
        const doneCount = linked.filter((t) => t.status === 'done').length;
        simulation.syncDirectiveProgress(
          task.slug,
          linked.length ? (doneCount / linked.length) * 100 : 0
        );
      }
      let finalText = '';
      if (task.status === 'done' || task.status === 'error') {
        finalText = agentRunner.getTaskFinalText(task.id) || task.error || '';
        if (finalText) simulation.postAgentCodeResult(task, finalText);
      }
      simulation.syncAgentCodeActivity(task, finalText || undefined);
    },
    onLine: (task, line) => {
      const now = Date.now();
      if (now - (lastAgentLineAt.get(task.id) ?? 0) < 1000) return;
      lastAgentLineAt.set(task.id, now);
      const data = line.data as
        | {
            part?: {
              type?: unknown;
              text?: unknown;
              tool?: unknown;
              toolName?: unknown;
              state?: { status?: unknown; input?: unknown };
            };
          }
        | undefined;
      let text = '';
      if (line.text && !line.text.trim().startsWith('{')) {
        // Server already extracted readable text (text parts / tool summaries).
        text = line.text;
      } else if (data?.part?.type === 'text' && typeof data.part.text === 'string') {
        text = data.part.text;
      } else if (data?.part) {
        const part = data.part;
        const toolRaw =
          part.tool ?? part.toolName ?? (data as { tool?: unknown }).tool;
        if (
          part.type === 'tool' ||
          typeof toolRaw === 'string' ||
          (data as { type?: unknown }).type === 'tool_use'
        ) {
          const input = ((part.state?.input ??
            (part as { input?: unknown }).input) ?? {}) as Record<string, unknown>;
          const detailRaw =
            input.command ??
            input.filePath ??
            input.file_path ??
            input.pattern ??
            input.url ??
            input.path;
          const detail =
            typeof detailRaw === 'string' ? (detailRaw.split('\n')[0] ?? '').slice(0, 60) : '';
          const toolName = typeof toolRaw === 'string' ? toolRaw : 'tool';
          const statusRaw = part.state?.status ?? (part as { status?: unknown }).status;
          const status = typeof statusRaw === 'string' ? statusRaw : '';
          text = [detail ? `${toolName}: ${detail}` : toolName, status]
            .filter(Boolean)
            .join(' · ');
        }
      } else if (!data) {
        text = line.text;
      }
      if (text.trim()) simulation.appendAgentCodeLog(task, text.trim());
    },
  });

  wss.on('connection', (socket, req) => {
    const parsedUrl = new URL(req.url ?? '/ws', 'http://localhost');
    const wsToken = parsedUrl.searchParams.get('token')?.trim() ?? '';
    const auth = resolveAuth(wsToken);
    if (!auth.authenticated) {
      socket.close(4401, 'Authentication required');
      return;
    }
    (socket as WebSocket & { auth?: AuthStatusResponse }).auth = auth;
    const rawSnap = simulation.getSnapshot();
    const payload =
      auth.role === 'client_viewer'
        ? redactSnapshotForClient(rawSnap, auth.allowedSlugs)
        : rawSnap;
    socket.send(
      JSON.stringify({
        type: 'snapshot',
        payload,
      } satisfies WsServerEvent)
    );
  });

  // Operational Health & Readiness Probes
  app.get('/api/health', (_req, res) => {
    const llm = brain.getStatus();
    res.json({
      ok: true,
      status: 'healthy',
      service: 'ai-virtual-company',
      version: '1.0.0',
      llmMode: llm.mode,
      llmConfigured: llm.configured,
      activeWsClients: wss.clients.size,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/ready', (_req, res) => {
    const dbReady = db.isReady();
    if (!dbReady) {
      res.status(503).json({ ok: false, status: 'not_ready', db: false });
      return;
    }
    res.json({ ok: true, status: 'ready', db: true });
  });

  app.get('/api/auth/status', (req, res) => {
    res.json(resolveAuth(extractToken(req)));
  });

  app.post('/api/auth/login', writeLimiter, (req, res) => {
    const { token } = (req.body ?? {}) as { token?: string };
    const clean = token?.trim() ?? '';
    const auth = resolveAuth(clean);
    if (!auth.authenticated || (authRequired && !clean)) {
      res.status(401).json({
        error: 'Invalid Board Admin or Client Portal access token.',
      });
      return;
    }
    const sessionToken = signSessionToken(auth.role, auth.allowedSlugs);
    res.json({
      ok: true,
      sessionToken,
      role: auth.role,
      allowedSlugs: auth.allowedSlugs,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
  });

  app.get('/api/state', requireReadAuth, (req, res) => {
    const auth = (req as Request & { auth?: AuthStatusResponse }).auth;
    const snap = simulation.getSnapshot();
    res.json(
      auth?.role === 'client_viewer'
        ? redactSnapshotForClient(snap, auth.allowedSlugs)
        : snap
    );
  });

  // Older-page pagination for the comms chat. Initial state already carries
  // the latest 5 messages; clients page backwards with `before=<oldest id>`.
  app.get('/api/messages', requireReadAuth, (req, res) => {
    const allowedChannels = [
      'executive',
      'engineering',
      'business',
      'compliance',
      'operations',
      'direct',
    ];
    const channel =
      typeof req.query.channel === 'string' && req.query.channel
        ? req.query.channel
        : undefined;
    if (channel && channel !== 'all' && !allowedChannels.includes(channel)) {
      res.status(400).json({ error: 'Invalid channel.' });
      return;
    }
    const rawLimit = Number(req.query.limit ?? 5);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
      : 5;
    const beforeId =
      typeof req.query.before === 'string' && req.query.before ? req.query.before : undefined;
    res.json(simulation.getMessagesPage({ beforeId, channel, limit }));
  });

  app.post('/api/directives', writeLimiter, requireBoardAuth, async (req, res) => {
    const body = req.body as {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      budgetUsd?: number;
      createRealOutput?: boolean;
      language?: LanguageCode;
      currency?: CurrencyCode;
    };
    const title = body?.title?.trim() ?? '';
    if (!title || title.length > 140) {
      res.status(400).json({
        error: 'Directive title is required and must be at most 140 characters.',
      });
      return;
    }
    const description = (body.description?.trim() || title).slice(0, 1000);
    const budgetUsd =
      typeof body.budgetUsd === 'number' && Number.isFinite(body.budgetUsd)
        ? Math.max(500, Math.min(1_000_000, body.budgetUsd))
        : 8000;

    const directive = simulation.issueDirective({
      title,
      description,
      priority: body.priority,
      budgetUsd,
      createRealOutput: body.createRealOutput ?? true,
      language: body.language,
      currency: body.currency,
    });
    const project =
      simulation
        .getSnapshot()
        .projects.find((p) => p.directiveId === directive.id) ?? null;

    // Execution flow (no autonomous simulation, no planner stage): the
    // directive goes straight to the Agent Code build agent, which owns
    // implementation, self-verification, and the local commit.
    let agentTask: AgentTaskSummary | null = null;
    let agentTaskError: string | null = null;
    if (project) {
      try {
        agentTask = agentRunner.createTask({
          prompt:
            `Implement this board directive in the project workspace.\n\n` +
            `Title: ${directive.title}\nDescription: ${directive.description}\n\n` +
            `Execution expectations: analyze the directive yourself first, then implement it end-to-end, run the project's tests/build yourself and fix in-scope failures, commit your work locally if this is a git repository, and finish with a concise summary of changed files and verification results. Do not push or deploy remotely.`,
          slug: project.slug,
          agent: 'build',
        });
      } catch (err) {
        agentTaskError = err instanceof Error ? err.message : String(err);
      }
    }
    res.status(201).json({ ...directive, project, agentTask, agentTaskError });
  });

  app.post('/api/agents/:id/chat', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const { message, language, currency } = (req.body ?? {}) as {
        message?: string;
        language?: LanguageCode;
        currency?: CurrencyCode;
      };
      const cleanMessage = message?.trim() ?? '';
      if (!cleanMessage || cleanMessage.length > 2000) {
        res.status(400).json({
          error: 'message is required and must be at most 2000 characters.',
        });
        return;
      }
      const result = await simulation.chatWithAgent(
        paramStr(req.params.id),
        cleanMessage,
        language,
        currency
      );
      if (!result) {
        res.status(404).json({ error: 'Agent not found.' });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/simulation/control', writeLimiter, requireBoardAuth, (req, res) => {
    const body = (req.body ?? {}) as {
      paused?: boolean;
      halted?: boolean;
      speed?: 1 | 2 | 4;
      autopilotEnabled?: boolean;
      language?: LanguageCode;
      currency?: CurrencyCode;
      reset?: boolean;
    };
    const snapshot = simulation.updateControl(body);
    res.json(snapshot);
  });

  app.get('/api/settings/llm/models', async (_req, res, next) => {
    try {
      const info = await brain.listOllamaModels();
      res.json(info);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/settings/llm', writeLimiter, requireBoardAuth, (req, res) => {
    const body = (req.body ?? {}) as {
      mode?: LlmBrainMode;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
    };
    if (body.baseUrl && body.baseUrl.trim()) {
      try {
        const parsed = new URL(body.baseUrl.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          res.status(400).json({ error: 'baseUrl must use http or https.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Invalid baseUrl.' });
        return;
      }
    }
    const status = brain.updateSettings(body);
    db.saveLlmSettings(brain.getPersistedSettings());
    broadcast({ type: 'llm_status', payload: status });
    res.json(status);
  });

  // Real Digital Product / Landing Page Project Endpoints
  // (Project creation flows through board directives + Agent Code; the old
  // simulation launch endpoint was removed with the legacy engine.)

  // Agentic codegen tasks: spawn the local OpenCode CLI per task inside an
  // isolated workspace slug and stream its output over SSE. The spawned
  // agent discovers the project's MCP servers (opencode.json) as usual.
  // Enabled by default; set AGENT_RUNNER_ENABLED=false to disable.
  app.get('/api/agent/health', requireReadAuth, (_req, res) => {
    res.json({ ok: true, agent: agentRunner.health() });
  });

  app.post('/api/agent/tasks', writeLimiter, requireBoardAuth, (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: unknown;
      slug?: unknown;
      model?: unknown;
      agent?: unknown;
      announceTo?: unknown;
    };
    try {
      const task = agentRunner.createTask({
        prompt: body.prompt,
        slug: body.slug,
        model: body.model,
        agent: body.agent,
      });
      if (
        typeof body.announceTo === 'string' &&
        body.announceTo.trim() &&
        typeof body.prompt === 'string' &&
        body.prompt.trim()
      ) {
        simulation.postAgentCodeCommand(body.announceTo.trim(), body.prompt.trim());
      }
      res.status(202).json({ task });
    } catch (err) {
      if (err instanceof AgentTaskError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/agent/tasks', requireReadAuth, (_req, res) => {
    res.json({ tasks: agentRunner.list() });
  });

  app.get('/api/agent/tasks/:id', requireReadAuth, async (req, res) => {
    const detail = agentRunner.getDetail(paramStr(req.params.id));
    if (!detail) {
      res.status(404).json({ error: 'Agent task not found.' });
      return;
    }
    const project = detail.task.slug
      ? simulation.getSnapshot().projects.find((p) => p.slug === detail.task.slug) ?? null
      : null;
    let git: {
      branch: string | null;
      clean: boolean | null;
      changedFiles: string[];
      error?: string;
    } = { branch: null, clean: null, changedFiles: [] };
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', detail.task.cwd, 'status', '--porcelain=v1', '--branch'],
        { timeout: 5000, maxBuffer: 1024 * 1024 }
      );
      const lines = stdout.split('\n').filter(Boolean);
      const header = lines.find((l) => l.startsWith('## ')) ?? '';
      const branchMatch = header.match(/^## (?:No commits yet on |Initial commit on )?([^\s.]+)/);
      const changed = lines.filter((l) => !l.startsWith('## '));
      git = {
        branch: branchMatch?.[1] ?? null,
        clean: changed.length === 0,
        changedFiles: changed.slice(0, 50),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      git.error = message.split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 200);
    }
    res.json({ ...detail, techStack: project?.techStack ?? null, git });
  });

  app.post('/api/agent/tasks/:id/cancel', writeLimiter, requireBoardAuth, (req, res) => {
    const task = agentRunner.cancel(paramStr(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'Agent task not found.' });
      return;
    }
    res.json({ ok: true, task });
  });

  // Re-run a finished task in the SAME OpenCode session (--session), so a
  // dead/errored agent continues its conversation instead of starting over.
  app.post('/api/agent/tasks/:id/retry', writeLimiter, requireBoardAuth, (req, res) => {
    try {
      const body = (req.body ?? {}) as { prompt?: unknown; fork?: unknown };
      const task = agentRunner.retryTask(paramStr(req.params.id), {
        prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
        fork: body.fork === true,
      });
      res.status(202).json({ ok: true, task });
    } catch (err) {
      if (err instanceof AgentTaskError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/agent/tasks/:id/events', requireReadAuth, (req, res) => {
    const id = paramStr(req.params.id);
    const existing = agentRunner.get(id);
    if (!existing) {
      res.status(404).json({ error: 'Agent task not found.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    let cleaned = false;
    let unsubscribe: () => void = () => {};
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch { /* client gone */ }
    }, 15000);
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    unsubscribe =
      agentRunner.subscribe(id, (event) => {
        try {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        } catch { /* client gone */ }
        if (event.type === 'status') {
          cleanup();
          res.end();
        }
      }) ?? (() => {});
    req.on('close', cleanup);
    if (existing.status !== 'running') {
      cleanup();
      res.end();
    }
  });

  app.get('/api/projects/:slug/files/*', requireReadAuth, (req, res) => {
    const slug = paramStr(req.params.slug);
    const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
    if (!canAccessProject(auth, slug)) {
      res.status(403).json({ error: 'Forbidden: project outside client scope.' });
      return;
    }
    const relPath = paramStr((req.params as Record<string, string | string[]>)[0]);
    if (
      !SAFE_SLUG_RE.test(slug) ||
      !SAFE_REL_PATH_RE.test(relPath) ||
      relPath.includes('..')
    ) {
      res.status(400).json({ error: 'Invalid project slug or filename.' });
      return;
    }
    const content = simulation.workspace.readProjectFile(slug, relPath);
    if (content === null) {
      res.status(404).json({ error: 'Generated project file not found.' });
      return;
    }
    res.json({ filename: relPath, content });
  });

  app.get('/api/projects/:slug/leads', (req, res) => {
    const slug = paramStr(req.params.slug);
    if (!SAFE_SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid project slug.' });
      return;
    }
    res.json({ leads: simulation.listProjectLeads(slug) });
  });

  app.post('/api/projects/:slug/verify', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const updated = await simulation.verifyProjectNow(slug);
      if (!updated) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Open (or reuse) the project's Code Server container, auto-run its
  // preview command, and mirror current Agent Code activity into the
  // workspace so the editor shows live agent work.
  app.post('/api/projects/:slug/code-server', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const project = simulation.getSnapshot().projects.find((p) => p.slug === slug);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const workspaceDir = resolve(simulation.workspace.getProjectDir(slug));
      const container = codeServerContainerName(slug);
      const hostPort = codeServerHostPort(slug);
      const image = (process.env.MCP_CS_IMAGE || 'codercom/code-server:latest').trim();
      const run = (args: string[], timeout = 180000) =>
        execFileAsync(args[0]!, args.slice(1), { timeout, maxBuffer: 16 * 1024 * 1024 });
      const dockerError = (err: unknown): string => {
        const e = err as { stderr?: unknown; stdout?: unknown; message?: unknown };
        const text = String(e?.stderr ?? e?.stdout ?? e?.message ?? err ?? 'docker error').trim();
        const tail = text.split('\n').filter(Boolean).slice(-3).join(' ');
        return tail.slice(0, 500) || 'docker error';
      };
      let status = '';
      try {
        const inspected = await run(['docker', 'inspect', '-f', '{{.State.Status}}', container], 10000);
        status = String(inspected.stdout).trim();
      } catch { /* not created yet */ }
      if (status === 'running') {
        // already up
      } else if (status) {
        try {
          await run(['docker', 'start', container], 60000);
        } catch (err) {
          res.status(502).json({ error: `Failed to start Code Server container: ${dockerError(err)}` });
          return;
        }
      } else {
        try {
          await run(
            [
              'docker', 'run', '-d', '--name', container,
              '-p', `127.0.0.1:${hostPort}:8080`,
              '-v', `${workspaceDir}:/home/coder/project:rw`,
              '-e', 'PASSWORD=', '-e', 'SUDO_PASSWORD=',
              image, '--bind-addr', '0.0.0.0:8080', '--auth', 'none', '--disable-telemetry', '/home/coder/project',
            ],
            600000
          );
        } catch (err) {
          res.status(502).json({ error: `Failed to create Code Server container: ${dockerError(err)}` });
          return;
        }
      }
      // Wait until Code Server actually answers HTTP before reporting success.
      const codeServerUrl = `http://127.0.0.1:${hostPort}`;
      let ready = false;
      for (let attempt = 0; attempt < 30; attempt++) {
        try {
          const probe = await fetch(codeServerUrl, { signal: AbortSignal.timeout(2000) });
          if (probe.status > 0 && probe.status < 500) { ready = true; break; }
        } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (!ready) {
        let logs = '';
        try {
          const logRun = await run(['docker', 'logs', '--tail', '40', container], 10000);
          logs = String(logRun.stdout).trim().split('\n').filter(Boolean).slice(-5).join(' ');
        } catch { /* ignore */ }
        res.status(502).json({
          error: `Code Server container started but did not respond on ${codeServerUrl} within 30s.${logs ? ` Logs: ${logs.slice(0, 400)}` : ''}`,
        });
        return;
      }
      // Auto-run preview + mirror live agent activity (best effort).
      const previewCmd =
        `cd /home/coder/project && (test -f package.json && npm start || python3 -m http.server 4173)`;
      const execInContainer = (command: string, timeout = 30000) =>
        execFileAsync('docker', ['exec', container, 'bash', '-lc', command], {
          timeout,
          maxBuffer: 16 * 1024 * 1024,
        }).catch(() => null);
      await execInContainer(
        `nohup bash -lc ${JSON.stringify(previewCmd)} > /home/coder/project/.avc-preview.log 2>&1 & echo started`
      );
      const base = `${req.protocol}://${req.headers.host ?? '127.0.0.1:4000'}`;
      const tasksRes = await fetch(`${base}/api/agent/tasks`).catch(() => null);
      const tasksData = tasksRes?.ok ? await tasksRes.json().catch(() => null) : null;
      const linked = (Array.isArray(tasksData?.tasks) ? tasksData.tasks : []).filter(
        (t: { slug?: string }) => t.slug === slug
      );
      let activityMirrored = 0;
      for (const task of linked.slice(-3)) {
        const detRes = await fetch(`${base}/api/agent/tasks/${encodeURIComponent(task.id)}`).catch(() => null);
        const detail = detRes?.ok ? await detRes.json().catch(() => null) : null;
        const lines: string[] = Array.isArray(detail?.lines)
          ? detail.lines.map((l: { text?: string }) => String(l?.text ?? '')).filter(Boolean)
          : [];
        const snippet = [
          `${new Date().toISOString()} [${task.agent ?? 'build'}] ${task.id} ${task.status} — ${String(task.prompt ?? '').slice(0, 120)}`,
          ...lines.slice(-20).map((l: string) => `  ${String(l).slice(0, 200)}`),
        ].join('\n');
        const encoded = Buffer.from(snippet, 'utf-8').toString('base64');
        await execInContainer(
          `mkdir -p /home/coder/project/.avc && echo '${encoded}' | base64 -d >> /home/coder/project/.avc/agent-activity.log && echo '${encoded}' | base64 -d > /home/coder/project/.avc/agent-activity.txt`
        );
        activityMirrored += 1;
      }
      res.json({
        ok: true,
        container,
        hostPort,
        url: `/code/${slug}`,
        upstreamUrl: `http://127.0.0.1:${hostPort}`,
        workspace: workspaceDir,
        activityMirrored,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/projects/:slug/revise', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const body = (req.body ?? {}) as { instructions?: string; filename?: string };
      const cleanInstructions = body.instructions?.trim() ?? '';
      if (!cleanInstructions || cleanInstructions.length > 2000) {
        res.status(400).json({ error: 'Revision instructions (1-2000 chars) are required.' });
        return;
      }
      const cleanFilename = body.filename?.trim() || undefined;
      if (
        cleanFilename &&
        (!SAFE_REL_PATH_RE.test(cleanFilename) || cleanFilename.includes('..'))
      ) {
        res.status(400).json({ error: 'Invalid target filename.' });
        return;
      }
      const project = simulation.getSnapshot().projects.find((p) => p.slug === slug);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      let agentTask: AgentTaskSummary | null = null;
      try {
        agentTask = agentRunner.createTask({
          prompt:
            `Revise the project in this workspace per board feedback.\n\n` +
            `Project: ${project.title} (${slug})\n` +
            (cleanFilename ? `Focus file: ${cleanFilename}\n` : '') +
            `Instructions: ${cleanInstructions}\n\n` +
            `Run the project's tests/build yourself, fix in-scope failures, and finish with a summary of changed files and verification results.`,
          slug,
          agent: 'build',
        });
      } catch (err) {
        res.status(503).json({
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      res.status(202).json({ ok: true, project, agentTask });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/projects/:slug/export.zip', requireReadAuth, (req, res) => {
    const slug = paramStr(req.params.slug);
    const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
    if (!canAccessProject(auth, slug)) {
      res.status(403).json({ error: 'Forbidden: project outside client scope.' });
      return;
    }
    if (!SAFE_SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid project slug.' });
      return;
    }
    const zipBuffer = simulation.workspace.exportProjectZip(slug);
    if (!zipBuffer) {
      res.status(404).json({ error: 'Project archive not available.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.zip"`);
    res.send(zipBuffer);
  });

  app.post('/api/projects/:slug/leads', writeLimiter, (req, res) => {
    const slug = paramStr(req.params.slug);
    if (!SAFE_SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid project slug.' });
      return;
    }
    const { email } = (req.body ?? {}) as { email?: string };
    const cleanEmail = email?.trim() ?? '';
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length > 160) {
      res.status(400).json({ error: 'Valid email is required.' });
      return;
    }
    const result = simulation.captureProjectLead(slug, cleanEmail);
    if (!result) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.status(201).json({
      ok: true,
      leadsCaptured: result.project.leadsCaptured,
      lead: result.lead,
    });
  });

  app.get('/api/projects/:slug/prs/:ref', requireReadAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
      if (!canAccessProject(auth, slug)) {
        res.status(403).json({ error: 'Forbidden: project outside client scope.' });
        return;
      }
      const ref = paramStr(req.params.ref);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const diff = await simulation.gitManager.getCommitDiff(
        simulation.workspace.getProjectDir(slug),
        ref
      );
      res.json({ slug, ref, diff });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/projects/:slug/docker-logs', requireReadAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
      if (!canAccessProject(auth, slug)) {
        res.status(403).json({ error: 'Forbidden: project outside client scope.' });
        return;
      }
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const result = await simulation.docker.getContainerLogs(slug, 100);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/projects/:slug/docker-stats', async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const stats = await simulation.docker.getContainerStats(slug);
      res.json(stats);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/projects/:slug/git-push', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const { remoteUrl, token } = (req.body ?? {}) as {
        remoteUrl?: string;
        token?: string;
      };
      if (!remoteUrl?.trim()) {
        res.status(400).json({ error: 'remoteUrl is required.' });
        return;
      }
      const result = await simulation.pushProjectToGitRemote(slug, remoteUrl, token);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/projects/:slug/invoice', requireReadAuth, (req, res) => {
    const slug = paramStr(req.params.slug);
    const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
    if (!canAccessProject(auth, slug)) {
      res.status(403).json({ error: 'Forbidden: project outside client scope.' });
      return;
    }
    if (!SAFE_SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid project slug.' });
      return;
    }
    const currParam = req.query.currency === 'USD' ? 'USD' : req.query.currency === 'IDR' ? 'IDR' : undefined;
    const invoice = simulation.buildProjectInvoiceMarkdown(slug, currParam);
    if (!invoice) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (req.query.format === 'json') {
      res.json(invoice);
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-invoice.md"`);
    res.send(invoice.markdown);
  });

  app.post(
    '/api/projects/:slug/invoice/checkout',
    writeLimiter,
    requireReadAuth,
    (req, res) => {
      const slug = paramStr(req.params.slug);
      const auth = (req as Request & { auth?: AuthStatusResponse }).auth!;
      if (!canAccessProject(auth, slug)) {
        res.status(403).json({ error: 'Forbidden: project outside client scope.' });
        return;
      }
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const { currency, provider } = (req.body ?? {}) as {
        currency?: CurrencyCode;
        provider?: ProjectInvoiceRecord['provider'];
      };
      const record = simulation.createProjectCheckoutInvoice(
        slug,
        currency === 'USD' ? 'USD' : currency === 'IDR' ? 'IDR' : undefined,
        provider
      );
      if (!record) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.status(201).json(record);
    }
  );

  app.get('/pay/:invoiceId', (req, res) => {
    const invoiceId = paramStr(req.params.invoiceId);
    if (!/^inv-[a-z0-9-]+$/i.test(invoiceId)) {
      res.status(400).send('Invalid invoice ID.');
      return;
    }
    const inv = simulation.getProjectInvoiceRecord(invoiceId);
    if (!inv) {
      res.status(404).send('Invoice not found.');
      return;
    }
    const formatted = formatMoneyValue(inv.amountUsd, inv.currency);
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Pay Invoice ${esc(inv.id)}</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#020617;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
    .card{max-width:440px;width:100%;background:#0f172a;border:1px solid #334155;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.5)}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;background:${inv.status === 'paid' ? '#065f46' : '#78350f'};color:${inv.status === 'paid' ? '#6ee7b7' : '#fde68a'}}
    .amt{font-size:28px;font-weight:800;margin:14px 0;color:#38bdf8}
    button{width:100%;padding:12px;border:none;border-radius:10px;font-weight:700;cursor:pointer;background:#06b6d4;color:#020617;font-size:14px;margin-top:12px}
    button:disabled{opacity:.5;cursor:not-allowed}
  </style>
</head>
<body>
  <div class="card">
    <span class="badge" id="statusBadge">${esc(inv.status)}</span>
    <h1 style="font-size:18px;margin:12px 0 4px;">${esc(inv.projectTitle)}</h1>
    <p style="font-size:12px;color:#94a3b8;margin:0;">Invoice ${esc(inv.id)} · Gateway: ${esc(inv.provider.toUpperCase())}</p>
    <div class="amt">${esc(formatted)}</div>
    <button id="payBtn" ${inv.status === 'paid' ? 'disabled' : ''}>
      ${inv.status === 'paid' ? 'Payment Completed' : 'Complete Payment Now'}
    </button>
    <p id="msg" style="font-size:12px;color:#34d399;margin-top:12px;"></p>
  </div>
  <script>
    const btn = document.getElementById('payBtn');
    const msg = document.getElementById('msg');
    const badge = document.getElementById('statusBadge');
    btn?.addEventListener('click', async () => {
      btn.disabled = true;
      const r = await fetch('/api/billing/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: '${esc(inv.id)}', status: 'paid' })
      });
      if (r.ok) {
        badge.textContent = 'PAID';
        btn.textContent = 'Payment Completed';
        msg.textContent = 'Payment verified! AI Virtual Company cash & MRR credited.';
      } else {
        const j = await r.json().catch(() => ({}));
        msg.style.color = '#fb7185';
        msg.textContent = j.error || 'Webhook signature verification required.';
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`);
  });

  app.post('/api/billing/webhook', writeLimiter, (req, res) => {
    const { invoiceId, status } = (req.body ?? {}) as {
      invoiceId?: string;
      status?: string;
    };
    if (webhookSecret) {
      const provided = String(req.headers['x-avc-signature'] ?? '').trim();
      const expected = createHmac('sha256', webhookSecret)
        .update(`${invoiceId ?? ''}:${status ?? ''}`)
        .digest('hex');
      if (!provided || !safeEqual(provided, expected)) {
        res.status(401).json({ error: 'Invalid webhook HMAC signature.' });
        return;
      }
    }
    if (!invoiceId?.trim() || status !== 'paid') {
      res.status(400).json({ error: 'invoiceId and status="paid" required.' });
      return;
    }
    const settled = simulation.settleInvoicePayment(invoiceId.trim());
    if (!settled) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    res.json({ ok: true, invoice: settled });
  });

  app.get('/api/docker/status', async (_req, res, next) => {
    try {
      const status = await simulation.docker.checkStatus();
      res.json(status);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/docker/containers', async (_req, res, next) => {
    try {
      const containers = await simulation.docker.listAllManagedContainers();
      res.json({ containers });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/docker/prune', writeLimiter, requireBoardAuth, async (_req, res, next) => {
    try {
      const removed = await simulation.docker.pruneStoppedContainers();
      res.json({ ok: true, removed });
    } catch (err) {
      next(err);
    }
  });

  app.delete(
    '/api/docker/containers/:name',
    writeLimiter,
    requireBoardAuth,
    async (req, res, next) => {
      try {
        const name = paramStr(req.params.name);
        const removed = await simulation.docker.removeContainer(name);
        if (!removed) {
          res.status(400).json({ error: 'Failed to remove container.' });
          return;
        }
        res.json({ ok: true, containerName: name });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/projects/:slug/deploy-docker', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const { port, domain } = (req.body ?? {}) as { port?: number; domain?: string };
      const updated = await simulation.deployProjectToDocker(slug, port, domain);
      if (!updated) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/projects/:slug/stop-docker', writeLimiter, requireBoardAuth, async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
      if (!SAFE_SLUG_RE.test(slug)) {
        res.status(400).json({ error: 'Invalid project slug.' });
        return;
      }
      const updated = await simulation.stopProjectDocker(slug);
      if (!updated) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  // Code Server reverse proxy: browser -> this server -> container loopback.
  // Keeps a single origin (auth, cookies, websockets survive the proxy).
  const codeServerProxy = (req: Request, res: Response) => {
    const slug = paramStr((req.params as Record<string, string | string[]>).slug);
    if (!SAFE_SLUG_RE.test(slug)) {
      res.status(400).json({ error: 'Invalid project slug.' });
      return;
    }
    const targetPort = codeServerHostPort(slug);
    const remainder = req.originalUrl.slice(`/code/${slug}`.length) || '/';
    const headers: Record<string, string | string[] | undefined> = {
      ...req.headers,
      host: `127.0.0.1:${targetPort}`,
      'x-forwarded-host': req.headers.host,
      'x-forwarded-proto': req.protocol,
      'x-forwarded-for': req.ip || req.socket.remoteAddress || '',
    };
    delete headers.connection;
    delete headers['content-length'];
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: targetPort,
        path: remainder,
        method: req.method,
        headers,
      },
      (up) => {
        const responseHeaders: Record<string, string | string[] | undefined> = {};
        const location = up.headers.location as string | undefined;
        for (const [k, v] of Object.entries(up.headers)) {
          if (k.toLowerCase() === 'location' && typeof v === 'string') {
            responseHeaders[k] = v.replace(`http://127.0.0.1:${targetPort}`, `/code/${slug}`);
          } else {
            responseHeaders[k] = v;
          }
        }
        res.writeHead(up.statusCode ?? 502, responseHeaders);
        up.pipe(res);
      }
    );
    upstream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({
          error: `Code Server untuk ${slug} tidak terjangkau di port ${targetPort}: ${err.message}`,
        });
      } else {
        res.destroy();
      }
    });
    req.pipe(upstream);
  };
  app.all('/code/:slug', codeServerProxy);
  app.all('/code/:slug/*', codeServerProxy);

  // Serve generated project previews live at /preview/<slug>/index.html
  app.use('/preview', express.static(simulation.workspace.getRootDir()));

  // Serve built Vite client in production
  const staticDir =
    options.staticDir ?? resolve(process.cwd(), 'dist/client');
  if (existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/ws') ||
        req.path.startsWith('/preview')
      ) {
        next();
        return;
      }
      res.sendFile(resolve(staticDir, 'index.html'));
    });
  }

  // Global safe error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const isProd = process.env.NODE_ENV === 'production';
    const message =
      !isProd && err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  const close = async () => {
    simulation.flush();
    agentRunner.shutdown();
    await simulation.drainAndDispose();
    for (const client of wss.clients) {
      client.close();
    }
    await new Promise<void>((resolveClose) => wss.close(() => resolveClose()));
    await new Promise<void>((resolveHttp) =>
      httpServer.close(() => resolveHttp())
    );
    db.close();
  };

  return {
    app,
    httpServer,
    wss,
    simulation,
    brain,
    db,
    agentRunner,
    close,
  };
}
