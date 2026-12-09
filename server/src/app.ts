import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  CurrencyCode,
  LanguageCode,
  LlmBrainMode,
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

  const requireBoardAuth = (req: Request, res: Response, next: NextFunction) => {
    if (!boardAuthToken) {
      next();
      return;
    }
    const authHeader = req.headers.authorization?.trim() ?? '';
    const bearer = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (bearer === boardAuthToken) {
      next();
      return;
    }
    res.status(401).json({
      error: 'Unauthorized: valid Board Bearer token required.',
      authRequired: true,
    });
  };

  const writeLimiter = createRateLimiter(options.rateLimitMax ?? 120, 60_000);

  const httpServer = createServer(app);
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  const broadcast = (event: WsServerEvent) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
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

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'snapshot',
        payload: simulation.getSnapshot(),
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

  app.get('/api/auth/status', (_req, res) => {
    res.json({ required: Boolean(boardAuthToken) });
  });

  app.get('/api/state', (_req, res) => {
    res.json(simulation.getSnapshot());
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

  app.get('/api/projects/:slug/files/*', (req, res) => {
    const slug = paramStr(req.params.slug);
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

  app.get('/api/projects/:slug/export.zip', (req, res) => {
    const slug = paramStr(req.params.slug);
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

  app.get('/api/projects/:slug/prs/:ref', async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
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

  app.get('/api/projects/:slug/docker-logs', async (req, res, next) => {
    try {
      const slug = paramStr(req.params.slug);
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

  app.get('/api/projects/:slug/invoice', (req, res) => {
    const slug = paramStr(req.params.slug);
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
