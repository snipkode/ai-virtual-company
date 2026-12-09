import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AuthStatusResponse,
  CompanyStateSnapshot,
  CurrencyCode,
  LanguageCode,
  LlmBrainMode,
  PortalRole,
  TaskPriority,
  WsServerEvent,
} from '../../shared/types.js';
import { CompanyDatabase } from './database.js';
import { HybridAiBrain } from './llmProvider.js';
import { CompanySimulation } from './simulation.js';

export interface ServerOptions {
  dbPath: string;
  tickMs?: number;
  requireHumanBoardApproval?: boolean;
  defaultAutopilot?: boolean;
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
}

export interface VirtualCompanyServer {
  app: express.Express;
  httpServer: Server;
  wss: WebSocketServer;
  simulation: CompanySimulation;
  brain: HybridAiBrain;
  db: CompanyDatabase;
  startLoop: () => void;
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

  const brain = new HybridAiBrain(
    savedLlm
      ? {
          mode: savedLlm.mode,
          apiKey: savedLlm.apiKey,
          baseUrl: savedLlm.baseUrl,
          model: savedLlm.model,
        }
      : {
          mode: options.llmMode,
          apiKey: options.llmApiKey,
          baseUrl: options.llmBaseUrl,
          model: options.llmModel,
        }
  );

  const simulation = new CompanySimulation(
    db,
    brain,
    broadcast,
    options.requireHumanBoardApproval ?? true,
    options.workspaceDir,
    options.defaultAutopilot ?? false,
    {
      mcpUrl: options.mcpDockerUrl,
      mcpToken: options.mcpDockerToken,
      publicHost: options.dockerPublicHost,
    }
  );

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

  app.post('/api/directives', writeLimiter, requireBoardAuth, (req, res) => {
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
    res.status(201).json({ ...directive, project });
  });

  app.post('/api/approvals/:id/decide', writeLimiter, requireBoardAuth, (req, res) => {
    const { decision, decidedBy } = (req.body ?? {}) as {
      decision?: 'approved' | 'rejected';
      decidedBy?: string;
    };
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'decision must be "approved" or "rejected".' });
      return;
    }
    const updated = simulation.decideApproval(
      paramStr(req.params.id),
      decision,
      decidedBy?.trim().slice(0, 80) || 'Board Observer'
    );
    if (!updated) {
      res.status(404).json({ error: 'Pending approval request not found.' });
      return;
    }
    res.json(updated);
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
      speed?: 1 | 2 | 4;
      requireHumanBoardApproval?: boolean;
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
  app.post('/api/projects/launch', writeLimiter, requireBoardAuth, (req, res) => {
    const body = (req.body ?? {}) as {
      title?: string;
      template?: 'landing_page' | 'digital_product';
    };
    const result = simulation.launchRealProject({
      title: body.title?.slice(0, 120),
      template: body.template,
    });
    res.status(201).json(result);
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
      const { port } = (req.body ?? {}) as { port?: number };
      const updated = await simulation.deployProjectToDocker(slug, port);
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

  let timer: NodeJS.Timeout | null = null;
  const tickMs = options.tickMs ?? 250;

  const startLoop = () => {
    if (timer) return;
    timer = setInterval(() => {
      simulation.step(tickMs / 1000);
    }, tickMs);
  };

  const close = async () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    simulation.flush();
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
    startLoop,
    close,
  };
}
