import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { resolve } from 'node:path';
import cors from 'cors';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import type { LlmBrainMode, TaskPriority, WsServerEvent } from '../../shared/types.js';
import { CompanyDatabase } from './database.js';
import { HybridAiBrain } from './llmProvider.js';
import { CompanySimulation } from './simulation.js';

export interface ServerOptions {
  dbPath: string;
  tickMs?: number;
  requireHumanBoardApproval?: boolean;
  llmMode?: LlmBrainMode;
  llmApiKey?: string;
  llmBaseUrl?: string;
  llmModel?: string;
  staticDir?: string;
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

export function createVirtualCompanyServer(
  options: ServerOptions
): VirtualCompanyServer {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const httpServer = createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const broadcast = (event: WsServerEvent) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  const db = new CompanyDatabase(options.dbPath);
  const brain = new HybridAiBrain({
    mode: options.llmMode,
    apiKey: options.llmApiKey,
    baseUrl: options.llmBaseUrl,
    model: options.llmModel,
  });

  const simulation = new CompanySimulation(
    db,
    brain,
    broadcast,
    options.requireHumanBoardApproval ?? true
  );

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'snapshot',
        payload: simulation.getSnapshot(),
      } satisfies WsServerEvent)
    );
  });

  // REST API Endpoints
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'ai-virtual-company',
      llmMode: brain.getStatus().mode,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(simulation.getSnapshot());
  });

  app.post('/api/directives', (req, res) => {
    const body = req.body as {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      budgetUsd?: number;
    };
    if (!body?.title || !body.title.trim()) {
      res.status(400).json({ error: 'Directive title is required.' });
      return;
    }
    const directive = simulation.issueDirective({
      title: body.title,
      description: body.description?.trim() || body.title,
      priority: body.priority,
      budgetUsd: body.budgetUsd,
    });
    res.status(201).json(directive);
  });

  app.post('/api/approvals/:id/decide', (req, res) => {
    const { decision, decidedBy } = (req.body ?? {}) as {
      decision?: 'approved' | 'rejected';
      decidedBy?: string;
    };
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'decision must be "approved" or "rejected".' });
      return;
    }
    const updated = simulation.decideApproval(
      req.params.id,
      decision,
      decidedBy?.trim() || 'Board Observer'
    );
    if (!updated) {
      res.status(404).json({ error: 'Pending approval request not found.' });
      return;
    }
    res.json(updated);
  });

  app.post('/api/agents/:id/chat', async (req, res) => {
    const { message } = (req.body ?? {}) as { message?: string };
    if (!message || !message.trim()) {
      res.status(400).json({ error: 'message is required.' });
      return;
    }
    const result = await simulation.chatWithAgent(req.params.id, message.trim());
    if (!result) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    res.json(result);
  });

  app.post('/api/simulation/control', (req, res) => {
    const body = (req.body ?? {}) as {
      paused?: boolean;
      speed?: 1 | 2 | 4;
      requireHumanBoardApproval?: boolean;
      autopilotEnabled?: boolean;
      reset?: boolean;
    };
    const snapshot = simulation.updateControl(body);
    res.json(snapshot);
  });

  app.get('/api/settings/llm/models', async (_req, res) => {
    const info = await brain.listOllamaModels();
    res.json(info);
  });

  app.post('/api/settings/llm', (req, res) => {
    const body = (req.body ?? {}) as {
      mode?: LlmBrainMode;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
    };
    const status = brain.updateSettings(body);
    broadcast({ type: 'llm_status', payload: status });
    res.json(status);
  });

  // Serve built Vite client in production
  const staticDir =
    options.staticDir ?? resolve(process.cwd(), 'dist/client');
  if (existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(resolve(staticDir, 'index.html'));
    });
  }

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
