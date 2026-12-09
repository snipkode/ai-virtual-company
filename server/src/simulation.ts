import { randomUUID } from 'node:crypto';
import {
  BOARDROOM_SEATS,
  CCTV_CAMERAS,
  LOUNGE_SPOTS,
  SERVER_CHECK_SPOTS,
} from '../../shared/officeLayout.js';
import { COMPANY_ROSTER } from '../../shared/roster.js';
import {
  formatMoneyValue,
  type AgentLogKind,
  type AgentMessage,
  type AgentRuntimeState,
  type AgentWorkLogEntry,
  type ApprovalRequest,
  type CompanyDirective,
  type CompanyKpis,
  type CompanyStateSnapshot,
  type CurrencyCode,
  type DeliverableArtifact,
  type FinancialSnapshot,
  type LanguageCode,
  type MessagesPage,
  type ProjectInvoiceRecord,
  type ProjectLeadRecord,
  type ProjectServiceSpec,
  type RealProjectState,
  type SdlcReview,
  type SdlcStageId,
  type SimulationConfig,
  type SupportTicket,
  type TaskDomain,
  type TaskPriority,
  type Vec2,
  type WorkTask,
  type WsServerEvent,
} from '../../shared/types.js';
import type { CompanyDatabase } from './database.js';
import type { HybridAiBrain } from './llmProvider.js';
import { DockerDeployer } from './dockerDeployer.js';
import { GitWorkspaceManager } from './gitManager.js';
import { OfficePathfinder } from './pathfinding.js';
import { RealProjectWorkspace, type ProjectEntitySpec } from './projectBuilder.js';
import { ProjectSandboxVerifier } from './projectVerifier.js';

const AUTONOMOUS_INITIATIVES = [
  {
    title: 'Launch AI Copilot Analytics Module',
    description:
      'Design, implement, audit, and deploy a real-time customer analytics dashboard with automated anomaly alerts and growth campaign.',
    priority: 'high' as TaskPriority,
    budget: 8500,
  },
  {
    title: 'Zero-Downtime Multi-Region API Upgrade',
    description:
      'Harden backend throughput, add connection pooling, automate regression suite, and deploy blue-green cluster.',
    priority: 'critical' as TaskPriority,
    budget: 11200,
  },
  {
    title: 'Q4 Enterprise Self-Serve Onboarding Funnel',
    description:
      'Redesign interactive onboarding UX, instrument conversion telemetry, and launch targeted SEO & LinkedIn acquisition campaigns.',
    priority: 'high' as TaskPriority,
    budget: 7400,
  },
];

const SDLC_STAGE_META: Array<{
  stage: SdlcStageId;
  reviewerAgentId: string;
  reviewerRole: SdlcReview['reviewerRole'];
  titleEn: string;
  titleId: string;
}> = [
  {
    stage: 'board_approval',
    reviewerAgentId: 'ceo',
    reviewerRole: 'board',
    titleEn: 'Board Directive Approval',
    titleId: 'Persetujuan Direktif Dewan',
  },
  {
    stage: 'architecture',
    reviewerAgentId: 'cto',
    reviewerRole: 'executive',
    titleEn: 'CTO Architecture & Database Review',
    titleId: 'Review Arsitektur & Database oleh CTO',
  },
  {
    stage: 'planning',
    reviewerAgentId: 'cpo',
    reviewerRole: 'executive',
    titleEn: 'CPO Delivery Plan Review',
    titleId: 'Review Rencana Pengiriman oleh CPO',
  },
  {
    stage: 'implementation',
    reviewerAgentId: 'code_reviewer',
    reviewerRole: 'lead',
    titleEn: 'Tech Lead Implementation Review',
    titleId: 'Review Implementasi oleh Tech Lead',
  },
  {
    stage: 'code_review',
    reviewerAgentId: 'code_reviewer',
    reviewerRole: 'lead',
    titleEn: 'Code Review Sign-off',
    titleId: 'Persetujuan Code Review',
  },
  {
    stage: 'qa_security',
    reviewerAgentId: 'qa',
    reviewerRole: 'qa',
    titleEn: 'QA & Security Sign-off',
    titleId: 'Persetujuan QA & Keamanan',
  },
  {
    stage: 'release',
    reviewerAgentId: 'cto',
    reviewerRole: 'executive',
    titleEn: 'CTO Release Approval',
    titleId: 'Persetujuan Rilis oleh CTO',
  },
  {
    stage: 'deployment',
    reviewerAgentId: 'devops',
    reviewerRole: 'operations',
    titleEn: 'DevOps Deployment Verification',
    titleId: 'Verifikasi Deploy oleh DevOps',
  },
];

const CUSTOMER_TICKET_TEMPLATES = [
  { customer: 'Acme Corp', subject: 'SSO SAML metadata refresh timeout', severity: 'high' as const },
  { customer: 'Vertex Labs', subject: 'Webhook retry backoff inquiry', severity: 'low' as const },
  { customer: 'Northstar FinTech', subject: 'CSV export precision on invoice totals', severity: 'medium' as const },
  { customer: 'Kinetix Health', subject: 'Audit log pagination latency on 50k rows', severity: 'high' as const },
  { customer: 'BrightWave Media', subject: 'Seat provisioning role permissions guide', severity: 'low' as const },
];

export class CompanySimulation {
  private readonly pathfinder = new OfficePathfinder();
  private readonly db: CompanyDatabase;
  private readonly brain: HybridAiBrain;
  private readonly broadcast: (event: WsServerEvent) => void;
  private readonly inFlightArtifacts = new Set<string>();
  private readonly inFlightVerifications = new Set<string>();
  private readonly pendingPromises = new Set<Promise<unknown>>();
  public readonly workspace: RealProjectWorkspace;
  public readonly docker: DockerDeployer;
  public readonly gitManager = new GitWorkspaceManager();
  private readonly verifier = new ProjectSandboxVerifier();
  private readonly dialogueQueue: Array<{
    key: string;
    initiatorId: string;
    responderId: string;
    channel: AgentMessage['channel'];
    topic: string;
    taskId?: string;
  }> = [];
  private readonly queuedDialogueKeys = new Set<string>();
  private activeDialogueKey: string | null = null;
  private dialoguePumpTimer: NodeJS.Timeout | null = null;
  private workEpoch = 0;
  private readonly inFlightDeploys = new Map<string, Promise<RealProjectState | null>>();
  private readonly repairAttempted = new Set<string>();
  private readonly proxyBaseDomain: string | null;
  private nextDialogueAllowedTick = 4;
  private disposed = false;

  private config: SimulationConfig;
  private agents: AgentRuntimeState[] = [];
  private directives: CompanyDirective[] = [];
  private tasks: WorkTask[] = [];
  private messages: AgentMessage[] = [];
  private approvals: ApprovalRequest[] = [];
  private financials: FinancialSnapshot;
  private tickets: SupportTicket[] = [];
  private kpis: CompanyKpis;
  private projects: RealProjectState[] = [];

  private meetingCooldownTicks = 60;
  private meetingActiveTicks = 0;
  private saveCounter = 0;
  private readonly roamUntilTick = new Map<string, number>();

  constructor(
    db: CompanyDatabase,
    brain: HybridAiBrain,
    broadcast: (event: WsServerEvent) => void,
    defaultRequireApproval = true,
    workspaceDir?: string,
    defaultAutopilot = false,
    dockerOptions?: { mcpUrl?: string; mcpToken?: string; publicHost?: string; proxyBaseDomain?: string }
  ) {
    this.db = db;
    this.brain = brain;
    this.broadcast = broadcast;
    this.proxyBaseDomain = dockerOptions?.proxyBaseDomain?.trim() || null;
    this.workspace = new RealProjectWorkspace(workspaceDir);
    this.docker = new DockerDeployer(dockerOptions);

    const saved = this.db.loadState();
    if (saved) {
      const savedAgentMap = new Map(saved.agents.map((a) => [a.id, a]));
      this.config = {
        ...saved.config,
        paused: saved.config.paused ?? false,
        halted: saved.config.halted ?? false,
        language: saved.config.language ?? 'en',
        currency: saved.config.currency ?? 'IDR',
      };
      // Always merge with latest COMPANY_ROSTER blueprint so new fields (gender, appearance) migrate cleanly
      this.agents = COMPANY_ROSTER.map((bp) => {
        const old = savedAgentMap.get(bp.id);
        return old
          ? {
              ...old,
              ...bp,
              position: old.position ?? { ...bp.deskPos },
              targetPosition: old.targetPosition ?? { ...bp.deskPos },
              path: Array.isArray(old.path) ? old.path : [],
              rotationY: old.rotationY ?? bp.deskFacing,
              activity: old.activity ?? 'idle',
              statusNote: old.statusNote ?? 'Standing by for directive',
              speechBubble: old.speechBubble ?? null,
              speechExpiresAt: old.speechExpiresAt ?? 0,
              currentTaskId: old.currentTaskId ?? null,
              energy: old.energy ?? 90,
              performanceScore: old.performanceScore ?? 90,
              tasksCompleted: old.tasksCompleted ?? 0,
              tokensUsed: old.tokensUsed ?? 0,
              walkCyclePhase: old.walkCyclePhase ?? 0,
              logs: Array.isArray(old.logs) ? old.logs.slice(-30) : [],
            }
          : {
              ...bp,
              position: { ...bp.deskPos },
              targetPosition: { ...bp.deskPos },
              path: [],
              rotationY: bp.deskFacing,
              activity: 'idle',
              statusNote: 'Standing by for directive',
              speechBubble: null,
              speechExpiresAt: 0,
              currentTaskId: null,
              energy: 90,
              performanceScore: 90,
              tasksCompleted: 0,
              tokensUsed: 0,
              walkCyclePhase: 0,
              logs: [],
            };
      });
      this.directives = saved.directives;
      this.tasks = saved.tasks;
      this.messages = saved.messages;
      this.approvals = saved.approvals;
      this.financials = saved.financials;
      this.tickets = saved.tickets;
      this.kpis = saved.kpis;
      this.projects = saved.projects ?? [];
      this.reconcileDockerDeploymentsAsync();
    } else {
      this.config = {
        paused: false,
        halted: false,
        speed: 1,
        requireHumanBoardApproval: defaultRequireApproval,
        autopilotEnabled: defaultAutopilot,
        language: 'en',
        currency: 'IDR',
        tickCount: 0,
        simTimeIso: new Date().toISOString(),
      };
      this.financials = this.createInitialFinancials();
      this.kpis = this.createInitialKpis();
      this.initializeFreshCompany();
    }
  }

  private createInitialFinancials(): FinancialSnapshot {
    return {
      cashBalanceUsd: 485000,
      monthlyRevenueUsd: 94200,
      monthlyBurnUsd: 41800,
      runwayMonths: 24,
      totalComputeCostUsd: 142.5,
      profitMarginPct: 55.6,
      revenueHistory: [
        { label: 'M-5', revenue: 58000, expense: 36000 },
        { label: 'M-4', revenue: 64500, expense: 37200 },
        { label: 'M-3', revenue: 72100, expense: 38900 },
        { label: 'M-2', revenue: 81400, expense: 40100 },
        { label: 'M-1', revenue: 88600, expense: 41000 },
        { label: 'NOW', revenue: 94200, expense: 41800 },
      ],
    };
  }

  private createInitialKpis(): CompanyKpis {
    return {
      overallEfficiencyPct: 91,
      sprintVelocity: 34,
      deploymentSuccessRatePct: 98.4,
      customerSatisfactionPct: 94.5,
      marketingLeadsGenerated: 412,
      activeWorkflowsCount: 0,
      completedTasksCount: 0,
    };
  }

  private txt(en: string, id: string): string {
    return this.config.language === 'id' ? id : en;
  }

  private initializeProjectSdlc(project: RealProjectState): void {
    if (!project.reviews || project.reviews.length === 0) {
      project.reviews = SDLC_STAGE_META.map((meta) => ({
        id: `sdlc-${randomUUID().slice(0, 8)}`,
        stage: meta.stage,
        title: this.txt(meta.titleEn, meta.titleId),
        reviewerAgentId: meta.reviewerAgentId,
        reviewerName:
          this.agents.find((a) => a.id === meta.reviewerAgentId)?.name ??
          meta.reviewerAgentId,
        reviewerRole: meta.reviewerRole,
        decision: 'pending' as const,
        notes: this.txt('Queued for review', 'Menunggu review'),
        decidedBy: null,
        decidedAt: null,
        createdAt: Date.now(),
      }));
    }
    if (!project.services || project.services.length === 0) {
      project.services = [
        {
          name: 'app',
          kind: 'app',
          image: `avc-client-${project.slug}:latest`,
          status: 'planned',
          internalPort: 3000,
          hostPort: null,
          healthcheck: '/api/health',
        },
        {
          name: 'db',
          kind: 'database',
          image: 'postgres:16-alpine',
          status: 'planned',
          internalPort: 5432,
          hostPort: null,
          healthcheck: 'pg_isready',
        },
        {
          name: 'cache',
          kind: 'cache',
          image: 'redis:7-alpine',
          status: 'planned',
          internalPort: 6379,
          hostPort: null,
          healthcheck: 'redis-cli ping',
        },
      ];
    }
    project.database ??= {
      engine: 'postgres',
      name: 'app',
      user: 'avc',
      initFile: 'db/init.sql',
    };
    this.ensureProjectInfrastructure(project);

    if (!project.reviews.some((r) => r.decision !== 'pending')) {
      this.recordSdlcReview(
        project,
        'board_approval',
        'approved',
        this.txt(
          'Board authorized directive scope, budget, and delivery mandate.',
          'Dewan menyetujui lingkup direktif, anggaran, dan mandat pengiriman.'
        ),
        'ceo'
      );
      this.recordSdlcReview(
        project,
        'architecture',
        'approved',
        this.txt(
          'CTO approved the technology stack, PostgreSQL schema, and Docker service topology.',
          'CTO menyetujui stack teknologi, skema PostgreSQL, dan topologi layanan Docker.'
        ),
        'cto'
      );
    }
  }

  private getProjectEntity(project: RealProjectState): ProjectEntitySpec {
    const dir = this.directives.find((d) => d.id === project.directiveId);
    return this.workspace.describeProjectEntity(
      project.title,
      dir?.description || project.title
    );
  }

  private ensureProjectInfrastructure(project: RealProjectState): void {
    const slug = project.slug;
    const entity = this.getProjectEntity(project);
    const compose = this.workspace.readProjectFile(slug, 'docker-compose.yml');
    if (!compose || !compose.includes('avc-services')) {
      this.workspace.writeProjectFile(
        project,
        'docker-compose.yml',
        this.workspace.generateProjectCompose(slug),
        'devops',
        'Docker Compose Services'
      );
    }
    if (!this.workspace.readProjectFile(slug, 'db/init.sql')) {
      this.workspace.writeProjectFile(
        project,
        'db/init.sql',
        this.workspace.generatePostgresInitSql(slug, entity),
        'db_engineer',
        'PostgreSQL Dummy Schema & Seed'
      );
    }
    if (!this.workspace.readProjectFile(slug, '.env.example')) {
      this.workspace.writeProjectFile(
        project,
        '.env.example',
        this.workspace.generateProjectEnvExample(),
        'devops',
        'Docker Environment Template'
      );
    }
    if (!this.workspace.readProjectFile(slug, '.gitignore')) {
      this.workspace.writeProjectFile(
        project,
        '.gitignore',
        this.workspace.generateProjectGitignore(),
        'devops',
        'Git Ignore'
      );
    }
    const existingEnv = this.workspace.readProjectFile(slug, '.env');
    if (!existingEnv) {
      const password = randomUUID().replace(/-/g, '').slice(0, 20);
      this.workspace.writeRawProjectFile(
        slug,
        '.env',
        this.workspace.generateProjectEnv(password)
      );
    }

    if (!project.services || project.services.length === 0) {
      project.services = [
        {
          name: 'app',
          kind: 'app',
          image: `avc-client-${slug}:latest`,
          status: 'planned',
          internalPort: 3000,
          hostPort: null,
          healthcheck: '/api/health',
        },
        {
          name: 'db',
          kind: 'database',
          image: 'postgres:16-alpine',
          status: 'planned',
          internalPort: 5432,
          hostPort: null,
          healthcheck: 'pg_isready',
        },
        {
          name: 'cache',
          kind: 'cache',
          image: 'redis:7-alpine',
          status: 'planned',
          internalPort: 6379,
          hostPort: null,
          healthcheck: 'redis-cli ping',
        },
      ];
    }
    project.database ??= {
      engine: 'postgres',
      name: 'app',
      user: 'avc',
      initFile: 'db/init.sql',
    };
  }

  private recordSdlcReview(
    project: RealProjectState,
    stage: SdlcStageId,
    decision: SdlcReview['decision'],
    notes: string,
    decidedBy: string | null = null
  ): void {
    const meta = SDLC_STAGE_META.find((m) => m.stage === stage);
    if (!meta) return;
    if (!project.reviews) project.reviews = [];
    let review = project.reviews.find((r) => r.stage === stage);
    if (!review) {
      review = {
        id: `sdlc-${randomUUID().slice(0, 8)}`,
        stage,
        title: this.txt(meta.titleEn, meta.titleId),
        reviewerAgentId: meta.reviewerAgentId,
        reviewerName:
          this.agents.find((a) => a.id === meta.reviewerAgentId)?.name ??
          meta.reviewerAgentId,
        reviewerRole: meta.reviewerRole,
        decision: 'pending',
        notes: this.txt('Queued for review', 'Menunggu review'),
        decidedBy: null,
        decidedAt: null,
        createdAt: Date.now(),
      };
      project.reviews.push(review);
    }
    review.decision = decision;
    review.notes = notes;
    if (decision !== 'pending') {
      review.decidedBy = decidedBy ?? review.reviewerName;
      review.decidedAt = Date.now();
    } else {
      review.decidedBy = null;
      review.decidedAt = null;
    }

    const stageIndex = SDLC_STAGE_META.findIndex((m) => m.stage === stage);
    const currentIndex = project.sdlcStage
      ? SDLC_STAGE_META.findIndex((m) => m.stage === project.sdlcStage)
      : -1;
    if (decision === 'rejected' || stageIndex >= currentIndex) {
      project.sdlcStage = stage;
    }

    this.db.appendAudit(
      'sdlc',
      `${project.slug} ${stage} -> ${decision}${review.decidedBy ? ` by ${review.decidedBy}` : ''}: ${notes}`
    );
    this.broadcast({ type: 'project_upsert', payload: project });
  }

  private syncProjectServiceStatus(
    project: RealProjectState,
    status: ProjectServiceSpec['status'],
    hostPort: number | null = null
  ): void {
    if (!project.services) return;
    for (const service of project.services) {
      service.status = status;
      if (service.kind === 'app') {
        service.hostPort = status === 'running' ? hostPort ?? service.hostPort : null;
      }
    }
  }

  private initializeFreshCompany(): void {
    this.agents = COMPANY_ROSTER.map((bp) => ({
      ...bp,
      position: { ...bp.deskPos },
      targetPosition: { ...bp.deskPos },
      path: [],
      rotationY: bp.deskFacing,
      activity: 'idle',
      statusNote: this.txt('Standing by for directive', 'Siap menerima arahan'),
      speechBubble: null,
      speechExpiresAt: 0,
      currentTaskId: null,
      energy: 78 + Math.floor(Math.random() * 20),
      performanceScore: 86 + Math.floor(Math.random() * 12),
      tasksCompleted: Math.floor(Math.random() * 4) + 1,
      tokensUsed: 0,
      walkCyclePhase: Math.random() * Math.PI * 2,
      logs: [],
    }));

    this.directives = [];
    this.tasks = [];
    this.messages = [];
    this.approvals = [];
    this.tickets = [];
    this.projects = [];

    if (this.config.autopilotEnabled) {
      this.postMessage(
        'ceo',
        'all',
        'executive',
        this.txt(
          'All departments online. Dev Visualization Mode active — running sample autopilot workflows.',
          'Semua departemen aktif. Mode Visualisasi Dev aktif — menjalankan simulasi alur kerja contoh.'
        )
      );
      // Dev-mode visualization only: seed sample directive & office movement
      this.createDirectiveInternal(
        'Autopilot Platform & Growth Launch',
        'Deliver real-time billing telemetry, hardened API gateway, security audit, and automated acquisition campaign.',
        'high',
        9600,
        'ceo'
      );
      this.moveAgentTo('cto', BOARDROOM_SEATS[1], this.txt('Boardroom architecture sync', 'Sinkronisasi arsitektur di Boardroom'));
      this.moveAgentTo('cpo', BOARDROOM_SEATS[3], this.txt('Product roadmap alignment', 'Penyelarasan roadmap produk'));
      this.moveAgentTo('devops', SERVER_CHECK_SPOTS[1], this.txt('Inspecting cluster telemetry', 'Memeriksa telemetri server'));
      this.moveAgentTo('chro', LOUNGE_SPOTS[0], this.txt('Checking team lounge amenities', 'Memeriksa area istirahat tim'));
    }

    this.persist();
  }

  public getSnapshot(): CompanyStateSnapshot {
    return {
      config: { ...this.config },
      llmStatus: this.brain.getStatus(),
      agents: this.agents.map((a) => ({ ...a })),
      directives: this.directives.slice(0, 20),
      tasks: this.tasks.slice(0, 80),
      // Initial snapshot carries only the latest 5 messages; older history
      // is fetched on demand via getMessagesPage (older pagination).
      messages: this.messages.slice(-5),
      approvals: this.approvals.slice(0, 40),
      financials: {
        ...this.financials,
        revenueHistory: [...this.financials.revenueHistory],
      },
      tickets: this.tickets.slice(0, 30),
      kpis: { ...this.kpis },
      cameras: CCTV_CAMERAS,
      projects: this.projects.slice(0, 12),
    };
  }

  public getMessagesPage(
    options: { beforeId?: string; channel?: string; limit?: number } = {}
  ): MessagesPage {
    const requested = Number(options.limit ?? 5);
    const limit = Number.isFinite(requested)
      ? Math.min(100, Math.max(1, Math.floor(requested)))
      : 5;
    const channel = options.channel?.trim();
    const pool =
      channel && channel !== 'all'
        ? this.messages.filter((m) => m.channel === channel)
        : this.messages;
    let end = pool.length;
    if (options.beforeId) {
      const idx = pool.findIndex((m) => m.id === options.beforeId);
      if (idx === -1) return { messages: [], hasMore: false, nextCursor: null };
      end = idx;
    }
    const start = Math.max(0, end - limit);
    const messages = pool.slice(start, end);
    return { messages, hasMore: start > 0, nextCursor: messages[0]?.id ?? null };
  }

  public updateControl(patch: {
    paused?: boolean;
    halted?: boolean;
    speed?: 1 | 2 | 4;
    requireHumanBoardApproval?: boolean;
    autopilotEnabled?: boolean;
    language?: LanguageCode;
    currency?: CurrencyCode;
    reset?: boolean;
  }): CompanyStateSnapshot {
    if (patch.reset) {
      this.db.resetState();
      this.config = {
        paused: false,
        halted: false,
        speed: 1,
        requireHumanBoardApproval: patch.requireHumanBoardApproval ?? true,
        autopilotEnabled: patch.autopilotEnabled ?? false,
        language: patch.language ?? this.config.language ?? 'en',
        currency: patch.currency ?? this.config.currency ?? 'IDR',
        tickCount: 0,
        simTimeIso: new Date().toISOString(),
      };
      this.financials = this.createInitialFinancials();
      this.kpis = this.createInitialKpis();
      this.initializeFreshCompany();
      const snap = this.getSnapshot();
      this.broadcast({ type: 'snapshot', payload: snap });
      return snap;
    }

    if (typeof patch.paused === 'boolean') this.config.paused = patch.paused;
    if (patch.speed === 1 || patch.speed === 2 || patch.speed === 4) {
      this.config.speed = patch.speed;
    }
    if (typeof patch.requireHumanBoardApproval === 'boolean') {
      this.config.requireHumanBoardApproval = patch.requireHumanBoardApproval;
    }
    if (typeof patch.autopilotEnabled === 'boolean') {
      const wasOff = !this.config.autopilotEnabled;
      this.config.autopilotEnabled = patch.autopilotEnabled;
      if (wasOff && patch.autopilotEnabled && !this.directives.some((d) => d.status === 'active')) {
        const nextInit = AUTONOMOUS_INITIATIVES[0];
        this.issueDirective({
          title: nextInit.title,
          description: nextInit.description,
          priority: nextInit.priority,
          budgetUsd: nextInit.budget,
        });
      }
    }
    if (patch.language === 'en' || patch.language === 'id') {
      const changed = this.config.language !== patch.language;
      this.config.language = patch.language;
      if (changed) {
        for (const ag of this.agents) {
          if (ag.activity === 'idle') {
            ag.statusNote = this.txt('Standing by for directive', 'Siap menerima arahan');
          }
        }
        this.postMessage(
          'ceo',
          'all',
          'executive',
          this.txt(
            'Communication language switched to English across all departments.',
            'Bahasa komunikasi seluruh departemen kini beralih ke Bahasa Indonesia sesuai arahan Dewan Pengawas.'
          )
        );
      }
    }
    if (typeof patch.halted === 'boolean' && patch.halted !== this.config.halted) {
      this.config.halted = patch.halted;
      this.workEpoch += 1;
      this.dialogueQueue.length = 0;
      this.queuedDialogueKeys.clear();
      this.activeDialogueKey = null;
      if (this.dialoguePumpTimer) {
        clearTimeout(this.dialoguePumpTimer);
        this.dialoguePumpTimer = null;
      }
      if (patch.halted) {
        for (const project of this.projects) {
          if (project.codegenStatus === 'generating') {
            project.codegenStatus = 'halted';
            this.appendProjectBuildLog(
              project,
              'codegen',
              'stderr',
              'Board issued STOP — active generation cancelled.'
            );
            this.broadcast({ type: 'project_upsert', payload: project });
          }
        }
        this.postMessage(
          'coo',
          'all',
          'executive',
          this.txt(
            'Board issued STOP. Scheduled work and agent communication are halted until resumed.',
            'Dewan mengeluarkan STOP. Pekerjaan terjadwal dan komunikasi agen dihentikan sampai dilanjutkan.'
          )
        );
      } else {
        for (const project of this.projects.slice()) {
          if (project.codegenStatus !== 'halted') continue;
          const directive = this.directives.find((d) => d.id === project.directiveId);
          if (!directive) continue;
          project.codegenStatus = 'generating';
          this.startProjectCodegen(project, directive);
          this.broadcast({ type: 'project_upsert', payload: project });
        }
        this.postMessage(
          'coo',
          'all',
          'executive',
          this.txt(
            'Board lifted STOP. Work and agent communication resume in SDLC order.',
            'Dewan mencabut STOP. Pekerjaan dan komunikasi agen dilanjutkan sesuai urutan SDLC.'
          )
        );
      }
    }
    if (patch.currency === 'IDR' || patch.currency === 'USD') {
      const changed = this.config.currency !== patch.currency;
      this.config.currency = patch.currency;
      if (changed) {
        const currLabel = patch.currency === 'IDR' ? 'IDR (Rp)' : 'USD ($)';
        this.postMessage(
          'cfo',
          'all',
          'executive',
          this.txt(
            `Reporting currency switched to ${currLabel} across all financial updates and AI briefings.`,
            `Mata uang pelaporan seluruh departemen & percakapan AI kini beralih ke ${currLabel}.`
          )
        );
      }
    }
    this.persist();
    const snap = this.getSnapshot();
    this.broadcast({ type: 'snapshot', payload: snap });
    return snap;
  }

  public issueDirective(input: {
    title: string;
    description: string;
    priority?: TaskPriority;
    budgetUsd?: number;
    createRealOutput?: boolean;
    language?: LanguageCode;
    currency?: CurrencyCode;
  }): CompanyDirective {
    if (input.language === 'en' || input.language === 'id') {
      this.config.language = input.language;
    }
    if (input.currency === 'IDR' || input.currency === 'USD') {
      this.config.currency = input.currency;
    }
    const title = input.title.trim();
    const description = input.description.trim() || title;
    const priority = input.priority ?? 'high';
    const budgetUsd = input.budgetUsd ?? 8000;
    const createRealOutput = input.createRealOutput ?? true;

    const directive = this.createDirectiveInternal(
      title,
      description,
      priority,
      budgetUsd,
      'ceo'
    );

    if (createRealOutput) {
      this.attachRealProjectToDirective(directive, 'digital_product');
    }

    const budgetFormatted = formatMoneyValue(budgetUsd, this.config.currency);
    this.postMessage(
      'ceo',
      'coo',
      'executive',
      this.txt(
        `New Board Directive issued: "${directive.title}" (Budget: ${budgetFormatted}).${createRealOutput ? ' Real Workspace output initialized.' : ''} COO & CPO, mobilize Engineering and Marketing immediately.`,
        `Arahan Dewan Pengawas baru diterbitkan: "${directive.title}" (Anggaran: ${budgetFormatted}).${createRealOutput ? ' Output workspace nyata disiapkan.' : ''} COO & CPO, gerakkan tim Engineering dan Pemasaran sekarang.`
      ),
      undefined
    );
    this.moveAgentTo('ceo', BOARDROOM_SEATS[0], this.txt('Leading directive kickoff', 'Memimpin kickoff arahan'));
    this.moveAgentTo('coo', BOARDROOM_SEATS[2], this.txt('Coordinating operations kickoff', 'Mengkoordinasikan operasional kickoff'));
    this.dispatchWork();
    this.persist();
    return directive;
  }

  private attachRealProjectToDirective(
    directive: CompanyDirective,
    template: 'landing_page' | 'digital_product'
  ): RealProjectState {
    const slugBase = directive.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 26) || 'directive-project';
    const slug = `${slugBase}-${randomUUID().slice(0, 4)}`;

    const brainMode = this.brain.getStatus().mode;
    const project: RealProjectState = {
      id: `prj-${randomUUID().slice(0, 8)}`,
      directiveId: directive.id,
      slug,
      title: directive.title,
      template: template === 'digital_product' ? 'fullstack_app' : template,
      techStack: /\b(python|fastapi|flask|chatbot|llm|ml|ai|nlp|bot|data)\b/i.test(
        `${directive.title} ${directive.description}`
      )
        ? 'python'
        : 'nodejs',
      codegenStatus:
        brainMode === 'offline_autopilot' ? 'scaffold_ready' : 'generating',
      stage: 'planning',
      generationSource:
        brainMode === 'offline_autopilot' ? 'offline_scaffold' : brainMode,
      previewUrl: `/preview/${slug}/index.html`,
      files: [],
      leadsCaptured: 0,
      buildPassed: false,
      qaPassed: false,
      securityPassed: false,
      testSummary: null,
      buildLogs: [],
      gitRepo: {
        initialized: false,
        repoPath: this.workspace.getProjectDir(slug),
        defaultBranch: 'main',
        currentBranch: 'main',
        latestCommitSha: null,
        pullRequests: [],
      },
      deployedAt: null,
    };
    this.projects.unshift(project);
    this.initializeProjectSdlc(project);

    // Ensure .dockerignore, GitHub Actions CI, and local Git repository (`main`) exist
    this.workspace.writeProjectFile(
      project,
      '.dockerignore',
      this.workspace.generateProjectDockerignore(),
      'devops',
      'Docker Ignore'
    );
    this.workspace.writeProjectFile(
      project,
      '.github/workflows/ci.yml',
      this.workspace.generateCiWorkflowYaml(slug, project.techStack ?? 'nodejs'),
      'devops',
      'GitHub Actions CI'
    );
    this.appendProjectBuildLog(
      project,
      'codegen',
      'info',
      `Initialized workspace (${(project.techStack ?? 'nodejs').toUpperCase()}) + GitHub Actions CI workflow`
    );
    const dirPath = this.workspace.getProjectDir(slug);
    const gitInitJob = this.gitManager
      .ensureRepoInitialized(dirPath, directive.title)
      .then((res) => {
        if (this.disposed || !project.gitRepo) return;
        project.gitRepo.initialized = res.initialized;
        project.gitRepo.latestCommitSha = res.commitSha;
        this.broadcast({ type: 'project_upsert', payload: project });
      })
      .finally(() => this.pendingPromises.delete(gitInitJob));
    this.pendingPromises.add(gitInitJob);

    this.broadcast({ type: 'project_upsert', payload: project });

    if (this.config.halted) {
      project.codegenStatus = 'halted';
      this.appendProjectBuildLog(
        project,
        'codegen',
        'stderr',
        'Board STOP is active — generation queued until work resumes.'
      );
      this.broadcast({ type: 'project_upsert', payload: project });
      return project;
    }

    // Prioritize full project codegen on local Ollama before auxiliary copy so interactive codegen isn't delayed.
    this.startProjectCodegen(project, directive);

    if (brainMode !== 'ollama_q4') {
      const codegenEpoch = this.workEpoch;
      const copyJob = this.brain
        .generateProjectCopy(
          directive.title,
          directive.description,
          this.config.language
        )
        .then((copy) => {
          if (this.disposed || this.config.halted || codegenEpoch !== this.workEpoch) return;
          this.workspace.writeProjectFile(
            project,
            '02-marketing-copy.json',
            JSON.stringify(copy, null, 2),
            'cmo',
            'Dynamic AI Copy'
          );
          this.broadcast({ type: 'project_upsert', payload: project });
        })
        .finally(() => {
          this.pendingPromises.delete(copyJob);
        });
      this.pendingPromises.add(copyJob);
    }

    return project;
  }

  private startProjectCodegen(project: RealProjectState, directive: CompanyDirective): void {
    const slug = project.slug;
    const epoch = this.workEpoch;
    const codegenJob = this.brain
      .generateFullProjectBundle(
        slug,
        directive.title,
        directive.description,
        this.config.language
      )
      .then(async (bundle) => {
        if (this.disposed || this.config.halted || epoch !== this.workEpoch) return;
        const projectDir = this.workspace.getProjectDir(slug);
        await this.gitManager.runExclusive(projectDir, async () => {
          if (this.disposed || this.config.halted || epoch !== this.workEpoch) return;
          if (!bundle) {
            const status = this.brain.getStatus();
            const liveConfigured = status.mode !== 'offline_autopilot';
            this.appendProjectBuildLog(
              project,
              'codegen',
              liveConfigured ? 'stderr' : 'info',
              liveConfigured
                ? `Live AI (${status.mode}) did not return a project bundle — using offline scaffold fallback. Check API key/model settings.`
                : `Offline scaffold selected (${project.techStack ?? 'nodejs'}) — generating multi-file bundle`
            );
            project.generationSource = 'offline_scaffold';
            project.codegenStatus = 'scaffold_ready';
            this.ensureFullstackProjectFiles(project, true);
            const fallbackRes = await this.verifier.verifyProjectDirectory(
              projectDir,
              slug
            );
            if (!this.disposed && !this.config.halted && epoch === this.workEpoch) {
              this.appendProjectBuildLog(
                project,
                'verify',
                fallbackRes.qaPassed ? 'stdout' : 'stderr',
                `Verification complete: ${fallbackRes.testSummary}`
              );
              this.applyVerificationResult(project, fallbackRes);
            }
            return;
          }

          project.generationSource = bundle.source;
          project.techStack = bundle.techStack;
          project.codegenStatus = 'ai_ready';
          this.appendProjectBuildLog(
            project,
            'codegen',
            'stdout',
            `AI (${bundle.source}, ${bundle.techStack}) generated ${Object.keys(bundle.files).length} files`
          );

          for (const [relPath, content] of Object.entries(bundle.files)) {
            this.workspace.writeProjectFile(
              project,
              relPath,
              content,
              'fullstack',
              `AI (${bundle.source})`
            );
            this.appendProjectBuildLog(
              project,
              'codegen',
              'info',
              `Wrote ${relPath} (${Buffer.byteLength(content, 'utf-8')} B)`
            );
          }

          // Fill any missing backend/test/Docker/CI files cleanly without overwriting bespoke AI UI files.
          this.ensureFullstackProjectFiles(project, true);

          this.postMessage(
            'fullstack',
            'code_reviewer',
            'engineering',
            this.txt(
              `AI (${bundle.source}, ${bundle.techStack.toUpperCase()}) generated custom multi-file app for "${directive.title}". Running automated verification.`,
              `AI (${bundle.source}, ${bundle.techStack.toUpperCase()}) selesai men-generate aplikasi khusus untuk "${directive.title}". Menjalankan verifikasi otomatis.`
            )
          );
          const res = await this.verifier.verifyProjectDirectory(
            projectDir,
            slug
          );
          if (this.disposed || this.config.halted || epoch !== this.workEpoch) return;
          if (!res.buildPassed || !res.qaPassed) {
            // Keep AI custom UI/frontend while ensuring runnable container backend/tests
            if (bundle.techStack === 'nodejs') {
              const entity = this.workspace.describeProjectEntity(
                directive.title,
                directive.description
              );
              if (!bundle.files['src/domain.mjs']) {
                this.workspace.writeProjectFile(
                  project,
                  'src/domain.mjs',
                  this.workspace.generatePersistentDomainMjs(directive.title, entity),
                  'backend',
                  'Auto-Heal Domain'
                );
              }
              if (!res.buildPassed) {
                this.workspace.writeProjectFile(
                  project,
                  'src/server.mjs',
                  this.workspace.generatePersistentServerMjs(entity),
                  'backend',
                  'Auto-Heal Server'
                );
              }
              if (!bundle.files['tests/app.test.mjs']) {
                this.workspace.writeProjectFile(
                  project,
                  'tests/app.test.mjs',
                  this.workspace.generatePersistentTestMjs(entity),
                  'qa',
                  'Auto-Heal Tests'
                );
              }
            }
            const healed = await this.verifier.verifyProjectDirectory(
              projectDir,
              slug
            );
            if (!this.disposed && !this.config.halted && epoch === this.workEpoch) {
              this.applyVerificationResult(project, healed);
            }
          } else if (!this.disposed && !this.config.halted && epoch === this.workEpoch) {
            this.applyVerificationResult(project, res);
          }
        });
      })
      .finally(() => {
        this.pendingPromises.delete(codegenJob);
      });
    this.pendingPromises.add(codegenJob);
  }

  private createDirectiveInternal(
    title: string,
    description: string,
    priority: TaskPriority,
    budgetAllocatedUsd: number,
    issuedBy: string
  ): CompanyDirective {
    const directive: CompanyDirective = {
      id: `dir-${randomUUID().slice(0, 8)}`,
      title,
      description,
      issuedBy,
      priority,
      status: 'active',
      progressPct: 0,
      budgetAllocatedUsd,
      budgetSpentUsd: 0,
      createdAt: Date.now(),
      completedAt: null,
    };
    this.directives.unshift(directive);
    this.broadcast({ type: 'directive_upsert', payload: directive });

    const taskBlueprints: Array<{
      title: string;
      domain: TaskDomain;
      assigneeId: string;
      cost: number;
    }> = [
      {
        title: `${this.txt('Product Spec & Roadmap', 'Spesifikasi & Roadmap Produk')}: ${title}`,
        domain: 'product',
        assigneeId: 'cpo',
        cost: 280,
      },
      {
        title: `${this.txt('System Architecture Blueprint', 'Blueprint Arsitektur Sistem')}: ${title}`,
        domain: 'architecture',
        assigneeId: 'architect',
        cost: 420,
      },
      {
        title: `${this.txt('UX Flow & Design System', 'Alur UX & Sistem Desain')}: ${title}`,
        domain: 'design',
        assigneeId: 'uiux',
        cost: 340,
      },
      {
        title: `${this.txt('Schema & Indexing Migration', 'Migrasi Skema & Indeks DB')}: ${title}`,
        domain: 'database',
        assigneeId: 'db_engineer',
        cost: 390,
      },
      {
        title: `${this.txt('Core API & Service Layer', 'API Inti & Service Layer')}: ${title}`,
        domain: 'backend',
        assigneeId: 'backend',
        cost: 510,
      },
      {
        title: `${this.txt('Interactive Dashboard & Client UI', 'Antarmuka Web & UI Interaktif')}: ${title}`,
        domain: 'frontend',
        assigneeId: 'frontend',
        cost: 480,
      },
      {
        title: `${this.txt('Go-To-Market & SEO Campaign', 'Kampanye Pemasaran & SEO')}: ${title}`,
        domain: 'marketing',
        assigneeId: 'digital_marketer',
        cost: 360,
      },
      {
        title: `${this.txt('ROI & Unit Economics Forecast', 'Proyeksi ROI & Keuangan')}: ${title}`,
        domain: 'finance',
        assigneeId: 'bi_finance',
        cost: 240,
      },
      {
        title: `${this.txt('Regulatory & Privacy Compliance Audit', 'Audit Kepatuhan Regulasi & Privasi')}: ${title}`,
        domain: 'compliance',
        assigneeId: 'cco',
        cost: 320,
      },
    ];

    for (const bp of taskBlueprints) {
      const task: WorkTask = {
        id: `tsk-${randomUUID().slice(0, 8)}`,
        directiveId: directive.id,
        title: bp.title,
        description,
        domain: bp.domain,
        priority,
        status: 'backlog',
        assigneeId: bp.assigneeId,
        reviewerId: null,
        progress: 0,
        estimatedCostUsd: bp.cost,
        actualCostUsd: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        completedAt: null,
        deliverables: [],
      };
      this.tasks.unshift(task);
      this.broadcast({ type: 'task_upsert', payload: task });
    }

    this.db.appendAudit('directive', `Issued directive: ${title}`);
    return directive;
  }

  public launchRealProject(input?: {
    title?: string;
    template?: 'landing_page' | 'digital_product';
  }): { directive: CompanyDirective; project: RealProjectState } {
    const template = input?.template ?? 'landing_page';
    const title =
      input?.title?.trim() ||
      (template === 'landing_page'
        ? 'NovaPulse AI SaaS Landing Page'
        : 'FlowMetric Digital Product Suite');
    const slugBase = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 26);
    const slug = `${slugBase}-${randomUUID().slice(0, 4)}`;

    const directive: CompanyDirective = {
      id: `dir-${randomUUID().slice(0, 8)}`,
      title: `[REAL PROJECT] ${title}`,
      description: `Build, review, QA-test, security-scan, and deploy a working ${template.replace('_', ' ')} to live preview.`,
      issuedBy: 'ceo',
      priority: 'high',
      status: 'active',
      progressPct: 0,
      budgetAllocatedUsd: 6500,
      budgetSpentUsd: 0,
      createdAt: Date.now(),
      completedAt: null,
    };
    this.directives.unshift(directive);
    this.broadcast({ type: 'directive_upsert', payload: directive });

    const brainModeLaunch = this.brain.getStatus().mode;
    const project: RealProjectState = {
      id: `prj-${randomUUID().slice(0, 8)}`,
      directiveId: directive.id,
      slug,
      title,
      template: template === 'digital_product' ? 'fullstack_app' : template,
      stage: 'planning',
      generationSource:
        brainModeLaunch === 'offline_autopilot'
          ? 'offline_scaffold'
          : brainModeLaunch,
      previewUrl: `/preview/${slug}/index.html`,
      files: [],
      leadsCaptured: 0,
      buildPassed: false,
      qaPassed: false,
      securityPassed: false,
      testSummary: null,
      buildLogs: [],
      gitRepo: {
        initialized: false,
        repoPath: this.workspace.getProjectDir(slug),
        defaultBranch: 'main',
        currentBranch: 'main',
        latestCommitSha: null,
        pullRequests: [],
      },
      deployedAt: null,
    };
    this.projects.unshift(project);
    this.initializeProjectSdlc(project);

    // Ensure .dockerignore, GitHub Actions CI, and local Git repository (`main`) exist
    this.workspace.writeProjectFile(
      project,
      '.dockerignore',
      this.workspace.generateProjectDockerignore(),
      'devops',
      'Docker Ignore'
    );
    this.workspace.writeProjectFile(
      project,
      '.github/workflows/ci.yml',
      this.workspace.generateCiWorkflowYaml(slug, project.techStack ?? 'nodejs'),
      'devops',
      'GitHub Actions CI'
    );
    this.appendProjectBuildLog(
      project,
      'codegen',
      'info',
      `Initialized workspace (${(project.techStack ?? 'nodejs').toUpperCase()}) + GitHub Actions CI workflow`
    );
    const dirPath = this.workspace.getProjectDir(slug);
    const gitInitJob = this.gitManager
      .ensureRepoInitialized(dirPath, directive.title)
      .then((res) => {
        if (this.disposed || !project.gitRepo) return;
        project.gitRepo.initialized = res.initialized;
        project.gitRepo.latestCommitSha = res.commitSha;
        this.broadcast({ type: 'project_upsert', payload: project });
      })
      .finally(() => this.pendingPromises.delete(gitInitJob));
    this.pendingPromises.add(gitInitJob);

    this.broadcast({ type: 'project_upsert', payload: project });

    const projectSteps: Array<{
      title: string;
      domain: TaskDomain;
      assigneeId: string;
      cost: number;
    }> = [
      {
        title: `1. Product Spec: ${title}`,
        domain: 'product',
        assigneeId: 'cpo',
        cost: 220,
      },
      {
        title: `2. UI/UX Design System: ${title}`,
        domain: 'design',
        assigneeId: 'uiux',
        cost: 300,
      },
      {
        title: `3. Growth Copy & SEO: ${title}`,
        domain: 'marketing',
        assigneeId: 'digital_marketer',
        cost: 260,
      },
      {
        title: `4. Build Interactive App (HTML/CSS/JS): ${title}`,
        domain: 'frontend',
        assigneeId: 'frontend',
        cost: 490,
      },
    ];

    for (const step of projectSteps) {
      const task: WorkTask = {
        id: `tsk-${randomUUID().slice(0, 8)}`,
        directiveId: directive.id,
        title: step.title,
        description: directive.description,
        domain: step.domain,
        priority: 'high',
        status: 'backlog',
        assigneeId: step.assigneeId,
        reviewerId: null,
        progress: 0,
        estimatedCostUsd: step.cost,
        actualCostUsd: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        completedAt: null,
        deliverables: [],
      };
      this.tasks.unshift(task);
      this.broadcast({ type: 'task_upsert', payload: task });
    }

    this.postMessage(
      'ceo',
      'all',
      'executive',
      `Launched REAL PROJECT "${title}" -> Workspace /preview/${slug}/index.html. CPO, UI/UX, Marketing & Frontend: execute!`,
      undefined
    );
    this.moveAgentTo('ceo', BOARDROOM_SEATS[0], 'Kickoff: Real Project');
    this.moveAgentTo('cpo', BOARDROOM_SEATS[1], 'Scoping Real Project');
    this.dispatchWork();
    this.persist();
    return { directive, project };
  }

  public captureProjectLead(
    slug: string,
    email: string
  ): { project: RealProjectState; lead: ProjectLeadRecord } | null {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;

    const lead = this.db.insertProjectLead(slug, email);
    project.leadsCaptured += 1;
    this.kpis.marketingLeadsGenerated += 1;
    this.financials.monthlyRevenueUsd += 149;
    this.financials.cashBalanceUsd += 149;
    this.broadcast({ type: 'project_upsert', payload: project });

    this.postMessage(
      'digital_marketer',
      'cmo',
      'business',
      this.txt(
        `New LIVE lead captured & saved to CRM on "${project.title}" (${email}). Total project leads: ${project.leadsCaptured}.`,
        `Prospek BARU tersimpan ke CRM pada "${project.title}" (${email}). Total prospek proyek: ${project.leadsCaptured}.`
      )
    );
    this.persist();
    return { project, lead };
  }

  public listProjectLeads(slug: string): ProjectLeadRecord[] {
    return this.db.listProjectLeads(slug);
  }

  public decideApproval(
    approvalId: string,
    decision: 'approved' | 'rejected',
    decidedBy = 'Board Observer'
  ): ApprovalRequest | null {
    const approval = this.approvals.find((a) => a.id === approvalId);
    if (!approval || approval.status !== 'pending') return null;

    approval.status = decision;
    approval.decidedBy = decidedBy;
    approval.decidedAt = Date.now();
    this.broadcast({ type: 'approval_upsert', payload: approval });

    if (approval.relatedTaskId) {
      const task = this.tasks.find((t) => t.id === approval.relatedTaskId);
      if (task) {
        const project = this.projects.find((p) => p.directiveId === task.directiveId);
        if (decision === 'approved') {
          if (project) {
            this.recordSdlcReview(
              project,
              'release',
              'approved',
              this.txt(
                `Board release gate approved by ${decidedBy}.`,
                `Gate rilis Dewan disetujui oleh ${decidedBy}.`
              ),
              decidedBy
            );
          }
          this.completeTaskDeployment(task);
          if (project) {
            this.maybeAutoDeployApprovedProject(project);
          }
          this.postMessage(
            'ceo',
            'devops',
            'operations',
            this.txt(
              `Approval GRANTED (${decidedBy}) for "${task.title}". DevOps, proceed to production rollout!`,
              `Persetujuan DIBERIKAN (${decidedBy}) untuk "${task.title}". DevOps, lanjutkan deploy ke produksi!`
            ),
            task.id
          );
        } else {
          if (project) {
            this.recordSdlcReview(
              project,
              'release',
              'rejected',
              this.txt(
                `Board release gate rejected by ${decidedBy}. Engineering must revise before redeploy.`,
                `Gate rilis Dewan ditolak oleh ${decidedBy}. Engineering harus merevisi sebelum deploy ulang.`
              ),
              decidedBy
            );
          }
          task.status = 'in_progress';
          task.progress = 60;
          task.updatedAt = Date.now();
          this.broadcast({ type: 'task_upsert', payload: task });
          this.postMessage(
            'ceo',
            task.assigneeId,
            'engineering',
            this.txt(
              `Approval REJECTED (${decidedBy}) for "${task.title}". Returning to engineering for revision.`,
              `Persetujuan DITOLAK (${decidedBy}) untuk "${task.title}". Dikembalikan ke tim engineering untuk revisi.`
            ),
            task.id
          );
        }
      }
    }

    this.db.appendAudit('approval', `${approval.title} -> ${decision} by ${decidedBy}`);
    this.persist();
    return approval;
  }

  public async chatWithAgent(
    agentId: string,
    userMessage: string,
    languageOverride?: LanguageCode,
    currencyOverride?: CurrencyCode
  ): Promise<{ agent: AgentRuntimeState; reply: string; source: 'llm' | 'fallback' } | null> {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) return null;

    const activeLang = languageOverride ?? this.config.language ?? 'en';
    const activeCurrency = currencyOverride ?? this.config.currency ?? 'IDR';
    const activeTasks = this.tasks.filter((t) => t.status !== 'done').length;
    const cashStr = formatMoneyValue(this.financials.cashBalanceUsd, activeCurrency);
    const revStr = formatMoneyValue(this.financials.monthlyRevenueUsd, activeCurrency);
    const burnStr = formatMoneyValue(this.financials.monthlyBurnUsd, activeCurrency);
    const context =
      activeLang === 'id'
        ? `Tugas aktif: ${activeTasks}, Selesai: ${this.kpis.completedTasksCount}, Kas: ${cashStr}, Pendapatan/Bln: ${revStr}, Biaya/Bln: ${burnStr}.`
        : `Active tasks: ${activeTasks}, Completed: ${this.kpis.completedTasksCount}, Cash: ${cashStr}, Monthly Rev: ${revStr}, Monthly Burn: ${burnStr}.`;

    this.postMessage('board_user', agent.id, 'direct', userMessage);
    const { reply, tokens, source } = await this.brain.generateAgentReply(
      agent,
      userMessage,
      context,
      activeLang,
      activeCurrency
    );
    agent.tokensUsed += tokens;
    agent.speechBubble = reply.slice(0, 72) + (reply.length > 72 ? '...' : '');
    agent.speechExpiresAt = Date.now() + 7000;

    this.postMessage(agent.id, 'board_user', 'direct', reply);
    this.appendAgentLog(
      agent.id,
      'comms',
      this.txt(
        `Replied to Board Observer (${source}, ${tokens} tok): "${reply.slice(0, 65)}..."`,
        `Membalas Dewan Pengawas (${source}, ${tokens} tok): "${reply.slice(0, 65)}..."`
      )
    );
    this.persist();
    return { agent: { ...agent }, reply, source };
  }

  public step(baseDtSeconds: number): void {
    if (this.config.paused || this.config.halted) return;

    const dt = baseDtSeconds * this.config.speed;
    this.config.tickCount += 1;
    const simDate = new Date(
      Date.parse(this.config.simTimeIso) + dt * 60 * 1000
    );
    this.config.simTimeIso = simDate.toISOString();

    const now = Date.now();

    // 1. Move agents smoothly along A* paths
    for (const agent of this.agents) {
      if (agent.speechBubble && now > agent.speechExpiresAt) {
        agent.speechBubble = null;
      }
      this.updateAgentMovement(agent, dt);
    }

    // 2. Advance active tasks & engineering pipeline
    this.advanceTasks(dt);

    // 3. Dispatch idle agents to backlog / review / QA tasks
    if (this.config.tickCount % 6 === 0) {
      this.dispatchWork();
    }

    // 4. Periodic department behaviors (Boardroom syncs, Coffee breaks, Support, Finance, Autopilot)
    if (this.config.tickCount % 15 === 0) {
      this.runDepartmentPulse();
    }

    // 5. Recompute KPIs & directive progress
    this.updateMetrics();

    // 6. Broadcast tick to connected WebSocket CCTV clients
    this.broadcast({
      type: 'tick',
      payload: {
        config: { ...this.config },
        agents: this.agents.map((a) => ({
          id: a.id,
          position: a.position,
          targetPosition: a.targetPosition,
          rotationY: a.rotationY,
          activity: a.activity,
          statusNote: a.statusNote,
          speechBubble: a.speechBubble,
          speechExpiresAt: a.speechExpiresAt,
          currentTaskId: a.currentTaskId,
          energy: a.energy,
          performanceScore: a.performanceScore,
          tasksCompleted: a.tasksCompleted,
          tokensUsed: a.tokensUsed,
          walkCyclePhase: a.walkCyclePhase,
        })),
        kpis: { ...this.kpis },
        financials: {
          ...this.financials,
          revenueHistory: [...this.financials.revenueHistory],
        },
      },
    });

    this.saveCounter += 1;
    if (this.saveCounter >= 20) {
      this.saveCounter = 0;
      this.persist();
    }
  }

  private updateAgentMovement(agent: AgentRuntimeState, dt: number): void {
    if (agent.path.length === 0) {
      if (agent.activity === 'walking') {
        if (this.isNearAny(agent.position, BOARDROOM_SEATS, 0.7)) {
          agent.activity = 'meeting';
          agent.rotationY = Math.atan2(1.4 - agent.position.x, -7.8 - agent.position.z);
        } else if (this.isNearAny(agent.position, LOUNGE_SPOTS, 0.7)) {
          agent.activity = 'break';
        } else if (this.isNearAny(agent.position, SERVER_CHECK_SPOTS, 0.8)) {
          agent.activity = 'deploying';
          agent.rotationY = Math.PI;
        } else {
          agent.activity = agent.currentTaskId ? 'working' : 'idle';
          agent.rotationY = agent.deskFacing;
        }
      }
      if (agent.activity === 'break') {
        agent.energy = Math.min(100, agent.energy + 6 * dt);
        const holdUntil = this.roamUntilTick.get(agent.id) ?? 0;
        if (agent.energy >= 92 && this.config.tickCount >= holdUntil) {
          this.roamUntilTick.delete(agent.id);
          this.moveAgentTo(agent.id, agent.deskPos, this.txt('Returning to workstation', 'Kembali ke meja kerja'));
        }
      } else if (agent.activity === 'working' || agent.activity === 'reviewing') {
        agent.energy = Math.max(15, agent.energy - 0.55 * dt);
      }
      return;
    }

    const speed = 2.7;
    let remainingStep = speed * dt;

    while (remainingStep > 0 && agent.path.length > 0) {
      const next = agent.path[0];
      const dx = next.x - agent.position.x;
      const dz = next.z - agent.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= remainingStep) {
        agent.position = { ...next };
        agent.path.shift();
        remainingStep -= dist;
      } else {
        agent.position = {
          x: agent.position.x + (dx / dist) * remainingStep,
          z: agent.position.z + (dz / dist) * remainingStep,
        };
        agent.rotationY = Math.atan2(dx, dz);
        remainingStep = 0;
      }
      agent.walkCyclePhase += dt * 9.5;
      agent.activity = 'walking';
    }
  }

  private moveAgentTo(agentId: string, destination: Vec2, statusNote: string): void {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) return;
    const dist = Math.hypot(
      destination.x - agent.position.x,
      destination.z - agent.position.z
    );
    agent.statusNote = statusNote;
    if (dist < 0.25) {
      agent.path = [];
      return;
    }
    agent.targetPosition = { ...destination };
    agent.path = this.pathfinder.findPath(agent.position, destination);
    if (agent.path.length > 0) {
      agent.activity = 'walking';
      this.appendAgentLog(agent.id, 'movement', statusNote);
    }
  }

  private isNearAny(pos: Vec2, spots: Vec2[], radius: number): boolean {
    return spots.some((s) => Math.hypot(pos.x - s.x, pos.z - s.z) <= radius);
  }

  private advanceTasks(dt: number): void {
    for (const task of this.tasks) {
      if (task.status === 'done' || task.status === 'rejected' || task.status === 'pending_approval') {
        continue;
      }

      if (task.status === 'in_progress') {
        const worker = this.agents.find((a) => a.id === task.assigneeId);
        if (!worker || worker.activity === 'walking' || worker.activity === 'break') continue;

        worker.activity = 'working';
        worker.statusNote = task.title.slice(0, 38);
        task.progress = Math.min(100, task.progress + (8 + Math.random() * 6) * dt);
        task.actualCostUsd += worker.hourlyCostUsd * 0.08 * dt;
        task.updatedAt = Date.now();

        if (task.progress >= 100) {
          const kind = this.inferArtifactKind(task.domain);
          this.triggerArtifactGeneration(worker, task, kind);

          if (this.isEngineeringDomain(task.domain)) {
            task.status = 'code_review';
            task.progress = 0;
            task.reviewerId = 'code_reviewer';
            worker.currentTaskId = null;
            worker.tasksCompleted += 1;
            worker.statusNote = this.txt('Code handed off to AI Code Reviewer', 'Kode diserahkan ke AI Code Reviewer');
            this.syncRealProjectProgress(task, 'build');
            this.openGitPullRequestForTask(worker, task);
            // Physical collaboration: developer briefly walks near Code Reviewer
            const rev = this.agents.find((a) => a.id === 'code_reviewer');
            if (rev) {
              this.moveAgentTo(
                worker.id,
                { x: rev.deskPos.x - 1.2, z: rev.deskPos.z - 0.8 },
                this.txt('Syncing PR with Code Reviewer', 'Sinkronisasi PR dengan Code Reviewer')
              );
            }
            this.triggerAgentConversation(
              worker.id,
              'code_reviewer',
              'engineering',
              `PR for "${task.title}" committed to local Git feature branch targeting main & Docker deploy`,
              task.id
            );
          } else {
            this.syncRealProjectProgress(task, 'non_eng');
            this.finalizeNonEngineeringTask(worker, task);
          }
          this.broadcast({ type: 'task_upsert', payload: task });
        }
      } else if (task.status === 'code_review') {
        const reviewer = this.agents.find((a) => a.id === 'code_reviewer');
        if (!reviewer || reviewer.activity === 'break') continue;

        if (!reviewer.currentTaskId || reviewer.currentTaskId === task.id) {
          reviewer.currentTaskId = task.id;
          if (reviewer.activity !== 'walking') {
            reviewer.activity = 'reviewing';
            reviewer.statusNote = `${this.txt('Reviewing', 'Mereview')} ${task.title.slice(0, 26)}`;
            task.progress = Math.min(100, task.progress + 18 * dt);
            task.updatedAt = Date.now();

            if (task.progress >= 100) {
              this.triggerArtifactGeneration(reviewer, task, 'review');
              this.mergeGitPullRequestForTask(reviewer, task);
              this.syncRealProjectProgress(task, 'review_qa');
              task.status = 'qa_security';
              task.progress = 0;
              reviewer.currentTaskId = null;
              reviewer.tasksCompleted += 1;
              const reviewProject = this.projects.find(
                (p) => p.directiveId === task.directiveId
              );
              if (reviewProject) {
                this.recordSdlcReview(
                  reviewProject,
                  'code_review',
                  'approved',
                  this.txt(
                    `Code review approved "${task.title}" and merged the pull request into main.`,
                    `Code review menyetujui "${task.title}" dan menggabungkan pull request ke main.`
                  ),
                  'code_reviewer'
                );
              }
              this.moveAgentTo(reviewer.id, reviewer.deskPos, this.txt('Review complete', 'Review selesai'));
              this.appendAgentLog(
                'code_reviewer',
                'review',
                this.txt(`Approved PR: ${task.title}`, `Menyetujui PR: ${task.title}`)
              );
              this.triggerAgentConversation(
                'code_reviewer',
                'qa',
                'engineering',
                `Merged PR for "${task.title}" into main branch; handing off for QA & Docker verification`,
                task.id
              );
              this.broadcast({ type: 'task_upsert', payload: task });
            }
          }
        }
      } else if (task.status === 'qa_security') {
        const qa = this.agents.find((a) => a.id === 'qa');
        const sec = this.agents.find((a) => a.id === 'security');
        if (!qa || !sec) continue;

        if (!qa.currentTaskId || qa.currentTaskId === task.id) {
          qa.currentTaskId = task.id;
          sec.currentTaskId = task.id;
          qa.activity = 'reviewing';
          qa.statusNote = `${this.txt('Testing', 'Menguji')} ${task.title.slice(0, 28)}`;
          sec.activity = 'reviewing';
          sec.statusNote = `${this.txt('Auditing', 'Mengaudit')} ${task.title.slice(0, 28)}`;

          task.progress = Math.min(100, task.progress + 16 * dt);
          task.updatedAt = Date.now();

          if (task.progress >= 100) {
            this.triggerArtifactGeneration(qa, task, 'qa_report');
            this.triggerArtifactGeneration(sec, task, 'security_audit');
            qa.currentTaskId = null;
            sec.currentTaskId = null;
            qa.tasksCompleted += 1;
            sec.tasksCompleted += 1;

            const gateProject = this.projects.find(
              (p) => p.directiveId === task.directiveId
            );
            if (gateProject) {
              this.recordSdlcReview(
                gateProject,
                'qa_security',
                'approved',
                this.txt(
                  `QA and Security signed off "${task.title}" after automated tests and security audit.`,
                  `QA dan Keamanan menyetujui "${task.title}" setelah tes otomatis dan audit keamanan.`
                ),
                'qa'
              );
            }

            // When the human Board gate is enabled, every deployable task must
            // pass an explicit Board approval before it can reach production.
            const needsApproval = this.config.requireHumanBoardApproval;

            if (needsApproval) {
              task.status = 'pending_approval';
              task.progress = 100;
              this.syncRealProjectProgress(task, 'pending_deploy');
              const approval: ApprovalRequest = {
                id: `apr-${randomUUID().slice(0, 8)}`,
                type: 'deployment',
                title: this.txt(`Deploy Gate: ${task.title}`, `Izin Deploy: ${task.title}`),
                summary: this.txt(
                  `QA & Security cleared "${task.title}". Ready for production deployment by AI DevOps.`,
                  `Tim QA & Keamanan telah meloloskan "${task.title}". Siap dideploy oleh AI DevOps.`
                ),
                requestedBy: 'cto',
                relatedTaskId: task.id,
                amountUsd: Math.round(task.actualCostUsd),
                status: 'pending',
                decidedBy: null,
                createdAt: Date.now(),
                decidedAt: null,
              };
              this.approvals.unshift(approval);
              this.broadcast({ type: 'approval_upsert', payload: approval });
              this.postMessage(
                'cto',
                'ceo',
                'executive',
                this.txt(
                  `Deployment approval requested for "${task.title}" (QA + Security green).`,
                  `Permintaan izin deploy diajukan untuk "${task.title}" (QA + Keamanan aman).`
                ),
                task.id
              );
            } else {
              if (gateProject) {
                this.recordSdlcReview(
                  gateProject,
                  'release',
                  'approved',
                  this.txt(
                    'CTO approved the release because the Board gate is set to automatic.',
                    'CTO menyetujui rilis karena gate Dewan diatur otomatis.'
                  ),
                  'cto'
                );
              }
              this.completeTaskDeployment(task);
            }
            this.broadcast({ type: 'task_upsert', payload: task });
          }
        }
      }
    }
  }

  private isReleaseApproved(project: RealProjectState): boolean {
    if (!this.config.requireHumanBoardApproval) return true;
    const release = project.reviews?.find((r) => r.stage === 'release');
    return release?.decision === 'approved';
  }

  private maybeAutoDeployApprovedProject(project: RealProjectState): void {
    if (this.disposed || !this.isReleaseApproved(project)) return;
    if (this.inFlightDeploys.has(project.slug)) return;
    if (
      project.deployment?.status === 'running' ||
      project.deployment?.status === 'deploying'
    ) {
      return;
    }
    const job = this.docker
      .checkStatus()
      .then((dockerState) => {
        if (this.disposed || dockerState.available !== true) return null;
        return this.deployProjectToDocker(project.slug);
      })
      .finally(() => this.pendingPromises.delete(job));
    this.pendingPromises.add(job);
  }

  private completeTaskDeployment(task: WorkTask): void {
    task.status = 'done';
    task.progress = 100;
    task.completedAt = Date.now();
    task.updatedAt = Date.now();
    this.kpis.completedTasksCount += 1;
    this.kpis.sprintVelocity += 2;
    this.financials.monthlyRevenueUsd += 1450;
    this.financials.cashBalanceUsd += 1450;

    this.syncRealProjectProgress(task, 'deploy');

    // Send DevOps engineer to the Server Room to deploy!
    const spot = SERVER_CHECK_SPOTS[Math.floor(Math.random() * SERVER_CHECK_SPOTS.length)];
    this.moveAgentTo('devops', spot, `${this.txt('Deploying', 'Mendeploy')} ${task.title.slice(0, 24)}`);
    this.appendAgentLog(
      'devops',
      'deploy',
      this.txt(`Production deploy: ${task.title}`, `Deploy produksi: ${task.title}`)
    );
    const devops = this.agents.find((a) => a.id === 'devops');
    if (devops) {
      devops.speechBubble = `${this.txt('Deployed:', 'Terpasang:')} ${task.title.slice(0, 24)}`;
      devops.speechExpiresAt = Date.now() + 5000;
    }

    this.postMessage(
      'devops',
      'all',
      'operations',
      this.txt(
        `Production deployment succeeded for "${task.title}". Telemetry nominal.`,
        `Deploy produksi berhasil untuk "${task.title}". Telemetri server normal.`
      ),
      task.id
    );
    this.broadcast({ type: 'task_upsert', payload: task });
  }

  private finalizeNonEngineeringTask(worker: AgentRuntimeState, task: WorkTask): void {
    task.status = 'done';
    task.progress = 100;
    task.completedAt = Date.now();
    task.updatedAt = Date.now();
    worker.currentTaskId = null;
    worker.tasksCompleted += 1;

    if (task.domain === 'marketing') {
      this.kpis.marketingLeadsGenerated += 28;
      this.financials.monthlyRevenueUsd += 1900;
    } else if (task.domain === 'finance') {
      this.financials.cashBalanceUsd += 950;
    }
    this.kpis.completedTasksCount += 1;

    this.postMessage(
      worker.id,
      worker.reportsTo ?? 'ceo',
      worker.department === 'compliance' ? 'compliance' : 'business',
      this.txt(
        `Completed "${task.title}". Deliverable published to company workspace.`,
        `Menyelesaikan "${task.title}". Hasil kerja sudah dipublikasikan ke workspace perusahaan.`
      ),
      task.id
    );
  }

  private dispatchWork(): void {
    // Return idle/roaming workers in other rooms back to their desks once stretch/roam ends
    for (const agent of this.agents) {
      const holdUntil = this.roamUntilTick.get(agent.id);
      const finishedRoam = holdUntil !== undefined && this.config.tickCount >= holdUntil;
      if (
        agent.activity !== 'break' &&
        agent.activity !== 'walking' &&
        (agent.activity === 'idle' || finishedRoam) &&
        (holdUntil === undefined || finishedRoam) &&
        Math.hypot(agent.position.x - agent.deskPos.x, agent.position.z - agent.deskPos.z) > 1.2 &&
        this.meetingActiveTicks <= 0
      ) {
        this.roamUntilTick.delete(agent.id);
        this.moveAgentTo(agent.id, agent.deskPos, this.txt('Returning to workstation', 'Kembali ke meja kerja'));
      }
    }

    const backlogTasks = this.tasks.filter((t) => t.status === 'backlog');
    for (const task of backlogTasks) {
      const assignee = this.agents.find((a) => a.id === task.assigneeId);
      if (!assignee || assignee.currentTaskId || assignee.activity === 'break') continue;

      this.roamUntilTick.delete(assignee.id);
      assignee.currentTaskId = task.id;
      task.status = 'in_progress';
      task.updatedAt = Date.now();

      this.moveAgentTo(assignee.id, assignee.deskPos, `${this.txt('Working:', 'Mengerjakan:')} ${task.title.slice(0, 26)}`);
      this.appendAgentLog(
        assignee.id,
        'work',
        `${this.txt('Started task:', 'Memulai tugas:')} ${task.title}`
      );
      assignee.speechBubble = `${this.txt('Starting:', 'Memulai:')} ${task.title.slice(0, 26)}`;
      assignee.speechExpiresAt = Date.now() + 4500;
      this.broadcast({ type: 'task_upsert', payload: task });
    }
  }

  private runDepartmentPulse(): void {
    // 1. CHRO energy check -> send low energy agents to Coffee Lounge
    for (const agent of this.agents) {
      if (agent.energy < 28 && agent.activity !== 'break' && agent.activity !== 'walking') {
        const spot = LOUNGE_SPOTS[Math.floor(Math.random() * LOUNGE_SPOTS.length)];
        this.moveAgentTo(agent.id, spot, this.txt('Coffee break (CHRO wellness)', 'Istirahat kopi (kebijakan CHRO)'));
        agent.speechBubble = this.txt('Grabbing espresso', 'Ambil kopi dulu');
        agent.speechExpiresAt = Date.now() + 4000;
      }
    }

    // 1b. Employees remain at their workstations unless communicating, collaborating, or taking a wellness break.

    // 2. Executive Boardroom Sync scheduling (only when active directives exist or Dev Visualization is on)
    const hasActiveWork = this.directives.some((d) => d.status === 'active');
    if (this.meetingActiveTicks > 0) {
      this.meetingActiveTicks -= 1;
      if (this.meetingActiveTicks === 0) {
        const execIds = ['ceo', 'coo', 'cto', 'cfo', 'cmo', 'chro', 'cpo'];
        for (const id of execIds) {
          const ag = this.agents.find((a) => a.id === id);
          if (ag) this.moveAgentTo(id, ag.deskPos, this.txt('Resuming executive duties', 'Kembali ke tugas eksekutif'));
        }
        this.postMessage(
          'coo',
          'all',
          'executive',
          this.txt(
            'Executive Boardroom Sync concluded. Priorities aligned across Engineering, Growth & Finance.',
            'Rapat Eksekutif Boardroom selesai. Prioritas tim Engineering, Pemasaran & Keuangan sudah selaras.'
          )
        );
      }
    } else if (hasActiveWork || this.config.autopilotEnabled) {
      this.meetingCooldownTicks -= 1;
      if (this.meetingCooldownTicks <= 0) {
        this.meetingCooldownTicks = 12;
        this.meetingActiveTicks = 3;
        const execIds = ['ceo', 'coo', 'cto', 'cfo', 'cmo', 'chro', 'cpo'];
        execIds.forEach((id, idx) => {
          const seat = BOARDROOM_SEATS[idx % BOARDROOM_SEATS.length];
          this.moveAgentTo(id, seat, this.txt('Executive Boardroom Sync', 'Rapat Eksekutif Boardroom'));
        });
        const partner = this.directives.some((d) => d.status === 'active') ? 'cto' : 'cfo';
        this.triggerAgentConversation(
          'ceo',
          partner,
          'executive',
          this.directives.some((d) => d.status === 'active')
            ? `Glass Boardroom sync on active delivery timeline, PR quality, and Docker releases`
            : `Glass Boardroom sync on quarterly financial runway and readiness`
        );
      }
    }

    // 2b. Ownership-scoped peer sync: only active task/stage owners communicate as needed
    if (
      (hasActiveWork || this.config.autopilotEnabled) &&
      this.config.tickCount >= this.nextDialogueAllowedTick &&
      this.dialogueQueue.length === 0 &&
      this.activeDialogueKey === null &&
      this.dialoguePumpTimer === null
    ) {
      this.nextDialogueAllowedTick = this.config.tickCount + 22;
      const activeOwnedTasks = this.tasks.filter(
        (t) => t.status !== 'done' && t.status !== 'rejected'
      );

      if (activeOwnedTasks.length > 0) {
        const task =
          activeOwnedTasks[Math.floor(Math.random() * activeOwnedTasks.length)];
        let ownerId = task.assigneeId;
        let counterpartId = this.isEngineeringDomain(task.domain)
          ? 'code_reviewer'
          : (this.agents.find((a) => a.id === task.assigneeId)?.reportsTo ?? 'ceo');

        if (task.status === 'code_review') {
          ownerId = 'code_reviewer';
          counterpartId = task.assigneeId;
        } else if (task.status === 'qa_security') {
          ownerId = 'qa';
          counterpartId = 'security';
        } else if (task.status === 'pending_approval') {
          ownerId = 'cto';
          counterpartId = 'ceo';
        }

        const owner = this.agents.find((a) => a.id === ownerId);
        const counterpart = this.agents.find((a) => a.id === counterpartId);
        if (
          owner &&
          counterpart &&
          owner.id !== counterpart.id &&
          owner.activity !== 'break' &&
          counterpart.activity !== 'break'
        ) {
          const channel: AgentMessage['channel'] =
            owner.department === 'executive'
              ? 'executive'
              : owner.department === 'compliance'
                ? 'compliance'
                : this.isEngineeringDomain(task.domain) ||
                    task.status === 'code_review' ||
                    task.status === 'qa_security'
                  ? 'engineering'
                  : 'business';
          this.triggerAgentConversation(
            owner.id,
            counterpart.id,
            channel,
            `ownership check-in on "${task.title}" (${task.status})`,
            task.id
          );
        }
      } else if (this.config.autopilotEnabled) {
        const leadIds = ['ceo', 'cto', 'cfo', 'coo'];
        const leads = this.agents.filter(
          (a) =>
            leadIds.includes(a.id) &&
            a.activity !== 'walking' &&
            a.activity !== 'break'
        );
        if (leads.length >= 2) {
          const speaker = leads[0];
          const listener = leads[1];
          this.triggerAgentConversation(
            speaker.id,
            listener.id,
            'executive',
            `readiness & pipeline check (${speaker.statusNote})`
          );
        }
      }
    }

    // 3. Dev Visualization Mode only: simulated support tickets & auto-initiatives
    if (this.config.autopilotEnabled) {
      if (this.tickets.filter((t) => t.status !== 'resolved').length < 3) {
        const tpl =
          CUSTOMER_TICKET_TEMPLATES[
            Math.floor(Math.random() * CUSTOMER_TICKET_TEMPLATES.length)
          ];
        const ticket: SupportTicket = {
          id: `tkt-${randomUUID().slice(0, 6)}`,
          customerName: tpl.customer,
          subject: tpl.subject,
          severity: tpl.severity,
          status: 'investigating',
          assignedAgentId: 'support_lead',
          createdAt: Date.now(),
        };
        this.tickets.unshift(ticket);
        this.broadcast({ type: 'ticket_upsert', payload: ticket });

        if (tpl.severity === 'high') {
          this.triggerAgentConversation(
            'support_lead',
            'fullstack',
            'operations',
            `P1 customer ticket escalation (${tpl.customer}): "${tpl.subject}"`
          );
          const sup = this.agents.find((a) => a.id === 'support_lead');
          const fs = this.agents.find((a) => a.id === 'fullstack');
          if (sup && fs) {
            this.moveAgentTo(
              sup.id,
              { x: fs.deskPos.x + 1.2, z: fs.deskPos.z + 0.8 },
              this.txt('Escalating P1 ticket to Fullstack', 'Eskalasi tiket P1 ke Fullstack')
            );
          }
        }
      } else {
        const openTicket = this.tickets.find((t) => t.status !== 'resolved');
        if (openTicket) {
          openTicket.status = 'resolved';
          this.broadcast({ type: 'ticket_upsert', payload: openTicket });
        }
      }

      const hasActive = this.directives.some((d) => d.status === 'active');
      if (!hasActive) {
        const nextInit =
          AUTONOMOUS_INITIATIVES[
            this.directives.length % AUTONOMOUS_INITIATIVES.length
          ];
        this.issueDirective({
          title: nextInit.title,
          description: nextInit.description,
          priority: nextInit.priority,
          budgetUsd: nextInit.budget,
        });
      }
    }

    // 4. Financial burn & revenue tick
    if (hasActiveWork) {
      this.financials.totalComputeCostUsd += 0.35;
    }
    this.financials.monthlyBurnUsd = 39500 + this.tasks.filter((t) => t.status === 'in_progress').length * 420;
    const profit = this.financials.monthlyRevenueUsd - this.financials.monthlyBurnUsd;
    this.financials.profitMarginPct = Number(
      ((profit / Math.max(1, this.financials.monthlyRevenueUsd)) * 100).toFixed(1)
    );
    const latestHist = this.financials.revenueHistory[this.financials.revenueHistory.length - 1];
    if (latestHist) {
      latestHist.revenue = Math.round(this.financials.monthlyRevenueUsd);
      latestHist.expense = Math.round(this.financials.monthlyBurnUsd);
    }
  }

  private updateMetrics(): void {
    for (const dir of this.directives) {
      const dirTasks = this.tasks.filter((t) => t.directiveId === dir.id);
      if (dirTasks.length === 0) continue;
      const sumProgress = dirTasks.reduce((acc, t) => {
        if (t.status === 'done') return acc + 100;
        if (t.status === 'code_review' || t.status === 'qa_security' || t.status === 'pending_approval') {
          return acc + 80;
        }
        return acc + t.progress * 0.7;
      }, 0);
      dir.progressPct = Math.min(100, Math.round(sumProgress / dirTasks.length));
      dir.budgetSpentUsd = Math.round(
        dirTasks.reduce((acc, t) => acc + t.actualCostUsd + (t.status === 'done' ? t.estimatedCostUsd : 0), 0)
      );

      if (dir.status === 'active' && dirTasks.every((t) => t.status === 'done')) {
        dir.status = 'completed';
        dir.progressPct = 100;
        dir.completedAt = Date.now();
        this.broadcast({ type: 'directive_upsert', payload: dir });
        this.postMessage(
          'ceo',
          'all',
          'executive',
          this.txt(
            `MILESTONE ACHIEVED: Directive "${dir.title}" is 100% completed across all departments!`,
            `TARGET TERCAPAI: Arahan "${dir.title}" telah selesai 100% di semua departemen!`
          )
        );
      }
    }

    const activeTasks = this.tasks.filter((t) => t.status !== 'done' && t.status !== 'rejected');
    this.kpis.activeWorkflowsCount = activeTasks.length;
    const avgPerf =
      this.agents.reduce((s, a) => s + a.performanceScore, 0) /
      Math.max(1, this.agents.length);
    this.kpis.overallEfficiencyPct = Math.round(avgPerf);
  }

  private triggerArtifactGeneration(
    agent: AgentRuntimeState,
    task: WorkTask,
    kind: DeliverableArtifact['kind']
  ): void {
    const key = `${task.id}:${kind}`;
    if (this.disposed || this.inFlightArtifacts.has(key)) return;
    this.inFlightArtifacts.add(key);

    const job = this.brain
      .generateDeliverable(agent, task, kind, this.config.language, this.config.currency)
      .then((res) => {
        if (this.disposed) return;
        const artifact: DeliverableArtifact = {
          id: `art-${randomUUID().slice(0, 8)}`,
          taskId: task.id,
          authorId: agent.id,
          kind,
          title: res.title,
          content: res.content,
          createdAt: Date.now(),
        };
        task.deliverables.push(artifact);
        agent.tokensUsed += res.tokens;
        this.financials.totalComputeCostUsd += (res.tokens / 1000) * 0.002;
        this.appendAgentLog(
          agent.id,
          'llm',
          this.txt(
            `Generated ${kind} artifact (${res.tokens} tok): ${task.title.slice(0, 42)}`,
            `Menghasilkan artefak ${kind} (${res.tokens} tok): ${task.title.slice(0, 42)}`
          )
        );
        this.broadcast({ type: 'task_upsert', payload: task });
      })
      .finally(() => {
        this.inFlightArtifacts.delete(key);
        this.pendingPromises.delete(job);
      });
    this.pendingPromises.add(job);
  }

  private inferArtifactKind(domain: TaskDomain): DeliverableArtifact['kind'] {
    if (domain === 'architecture' || domain === 'product') return 'plan';
    if (domain === 'marketing') return 'campaign';
    if (domain === 'finance') return 'financial_report';
    if (domain === 'hr') return 'hr_eval';
    if (domain === 'compliance') return 'compliance_audit';
    return 'code';
  }

  private isEngineeringDomain(domain: TaskDomain): boolean {
    return (
      domain === 'architecture' ||
      domain === 'frontend' ||
      domain === 'backend' ||
      domain === 'database' ||
      domain === 'devops' ||
      domain === 'design'
    );
  }

  private appendAgentLog(
    agentId: string,
    kind: AgentLogKind,
    message: string
  ): void {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent) return;

    const entry: AgentWorkLogEntry = {
      id: `log-${randomUUID().slice(0, 8)}`,
      agentId,
      kind,
      message,
      timestamp: Date.now(),
    };
    if (!Array.isArray(agent.logs)) agent.logs = [];
    agent.logs.push(entry);
    if (agent.logs.length > 35) {
      agent.logs = agent.logs.slice(-30);
    }
    this.broadcast({ type: 'agent_log', payload: entry });
  }

  private postMessage(
    fromAgentId: string,
    toAgentId: string | 'all',
    channel: AgentMessage['channel'],
    content: string,
    taskId?: string
  ): void {
    const msg: AgentMessage = {
      id: `msg-${randomUUID().slice(0, 8)}`,
      fromAgentId,
      toAgentId,
      channel,
      content,
      taskId,
      timestamp: Date.now(),
    };
    this.messages.push(msg);
    if (this.messages.length > 160) {
      this.messages = this.messages.slice(-120);
    }
    this.broadcast({ type: 'message', payload: msg });
  }

  private syncRealProjectProgress(
    task: WorkTask,
    phase: 'non_eng' | 'build' | 'review_qa' | 'pending_deploy' | 'deploy'
  ): void {
    const project = this.projects.find((p) => p.directiveId === task.directiveId);
    if (!project) return;

    if (phase === 'non_eng' && task.domain === 'product') {
      const spec = this.workspace.generateProductSpec(
        project.title,
        task.description
      );
      this.workspace.writeProjectFile(
        project,
        '01-product-spec.md',
        spec,
        task.assigneeId,
        'Product Spec'
      );
      project.stage = 'design_copy';
      this.recordSdlcReview(
        project,
        'planning',
        'approved',
        this.txt(
          'CPO approved the product roadmap spec and delivery sequencing.',
          'CPO menyetujui spesifikasi roadmap produk dan urutan pengiriman.'
        ),
        'cpo'
      );
    } else if (phase === 'non_eng' && task.domain === 'compliance') {
      this.workspace.writeProjectFile(
        project,
        '07-compliance-audit.md',
        `# Compliance & Legal Audit — ${project.title}\n\n- **Reviewer**: AI Chief Compliance Officer & Legal Counsel\n- **Privacy & Data Governance**: Verified minimal data collection, consent notice, and audit trail.\n- **Regulatory Status**: APPROVED for release.\n`,
        task.assigneeId,
        'Compliance Audit'
      );
    } else if (phase === 'non_eng' && task.domain === 'marketing') {
      if (!this.workspace.readProjectFile(project.slug, '02-marketing-copy.json')) {
        const copyJson = JSON.stringify(
          {
            headline: `${project.title}: Ship Faster With Autonomous AI Teams`,
            subheadline:
              'Coordinate Engineering, QA, Security, Marketing, and Finance from one real-time 3D CCTV command center.',
            cta: 'Join Early Access',
            seoKeywords: ['ai virtual company', 'autonomous agents', 'local ollama q4'],
          },
          null,
          2
        );
        this.workspace.writeProjectFile(
          project,
          '02-marketing-copy.json',
          copyJson,
          task.assigneeId,
          'Growth Copy'
        );
      }
    } else if (phase === 'build' && task.domain === 'architecture') {
      if (!this.workspace.readProjectFile(project.slug, 'package.json')) {
        this.workspace.writeProjectFile(
          project,
          'package.json',
          this.workspace.generatePackageJson(project.slug, project.title),
          task.assigneeId,
          'Architecture Package'
        );
      }
      this.recordSdlcReview(
        project,
        'architecture',
        'approved',
        this.txt(
          'CTO approved application architecture, package contract, and runtime topology.',
          'CTO menyetujui arsitektur aplikasi, kontrak paket, dan topologi runtime.'
        ),
        'cto'
      );
    } else if (phase === 'build' && task.domain === 'database') {
      if (!this.workspace.readProjectFile(project.slug, 'schema.sql')) {
        const entity = this.getProjectEntity(project);
        this.workspace.writeProjectFile(
          project,
          'schema.sql',
          this.workspace.generateDatabaseSchemaSql(project.slug, entity),
          task.assigneeId,
          'Database Schema'
        );
      }
    } else if (phase === 'build' && task.domain === 'backend') {
      // Only fill gaps. AI-generated bespoke backend files must never be
      // replaced by the generic scaffold during the SDLC build stage.
      const entity = this.getProjectEntity(project);
      if (!this.workspace.readProjectFile(project.slug, 'src/domain.mjs')) {
        this.workspace.writeProjectFile(
          project,
          'src/domain.mjs',
          this.workspace.generatePersistentDomainMjs(project.title, entity),
          task.assigneeId,
          'Backend Domain'
        );
      }
      if (!this.workspace.readProjectFile(project.slug, 'src/server.mjs')) {
        this.workspace.writeProjectFile(
          project,
          'src/server.mjs',
          this.workspace.generatePersistentServerMjs(entity),
          task.assigneeId,
          'Backend HTTP Server'
        );
      }
      if (!this.workspace.readProjectFile(project.slug, 'tests/app.test.mjs')) {
        this.workspace.writeProjectFile(
          project,
          'tests/app.test.mjs',
          this.workspace.generatePersistentTestMjs(entity),
          'qa',
          'Integration Test Suite'
        );
      }
    } else if (phase === 'build' && task.domain === 'design') {
      if (!this.workspace.readProjectFile(project.slug, 'styles.css')) {
        const css = this.workspace.generateDesignSystemCss();
        this.workspace.writeProjectFile(
          project,
          'styles.css',
          css,
          task.assigneeId,
          'UI/UX Design'
        );
      }
      project.stage = 'building';
    } else if (phase === 'build' && task.domain === 'frontend') {
      this.ensureFullstackProjectFiles(project);
      project.stage = 'verifying';
      this.recordSdlcReview(
        project,
        'implementation',
        'approved',
        this.txt(
          'Tech Lead verified the implementation against the approved plan and coding standards.',
          'Tech Lead memverifikasi implementasi terhadap rencana yang disetujui dan standar kode.'
        ),
        'code_reviewer'
      );
    } else if (phase === 'review_qa' && task.domain === 'frontend') {
      this.ensureFullstackProjectFiles(project);
      this.runRealVerificationAsync(project);
    } else if (phase === 'pending_deploy' && task.domain === 'frontend') {
      project.stage = 'pending_deploy';
      this.recordSdlcReview(
        project,
        'release',
        'pending',
        this.txt(
          'QA and Security are green. Awaiting Board deployment approval.',
          'QA dan Keamanan sudah hijau. Menunggu persetujuan deploy dari Dewan.'
        ),
        null
      );
    } else if (phase === 'deploy' && task.domain === 'frontend') {
      this.ensureFullstackProjectFiles(project);
      if (!this.workspace.readProjectFile(project.slug, '05-qa-report.md')) {
        this.runRealVerificationAsync(project);
      }
      // Never flip a project live while the Board release gate is still pending.
      if (!this.isReleaseApproved(project)) {
        project.stage = 'pending_deploy';
        this.recordSdlcReview(
          project,
          'release',
          'pending',
          this.txt(
            'Deployment blocked: Board release approval is still pending.',
            'Deploy diblokir: persetujuan rilis dari Dewan masih menunggu.'
          ),
          null
        );
        this.broadcast({ type: 'project_upsert', payload: project });
        return;
      }
      project.stage = 'live';
      project.deployedAt = Date.now();
      this.recordSdlcReview(
        project,
        'deployment',
        'approved',
        this.txt(
          'DevOps verified the deployment, service health, and seeded dummy database.',
          'DevOps memverifikasi deploy, kesehatan layanan, dan database dummy yang sudah di-seed.'
        ),
        'devops'
      );
    }

    this.broadcast({ type: 'project_upsert', payload: project });
  }

  private ensureFullstackProjectFiles(
    project: RealProjectState,
    forceScaffold = false
  ): void {
    const canWriteFrontend =
      project.codegenStatus !== 'generating' || forceScaffold;

    this.initializeProjectSdlc(project);

    const dir = this.directives.find((d) => d.id === project.directiveId);
    const entity = this.workspace.describeProjectEntity(
      project.title,
      dir?.description || project.title
    );
    const domainScaffold = this.workspace.generateDomainAppScaffold(
      project.slug,
      project.title,
      dir?.description || project.title,
      entity
    );

    if (domainScaffold) {
      project.techStack = domainScaffold.techStack;
      if (canWriteFrontend) {
        if (!this.workspace.readProjectFile(project.slug, 'styles.css')) {
          this.workspace.writeProjectFile(
            project,
            'styles.css',
            this.workspace.generateDesignSystemCss(),
            'uiux',
            'UI/UX Design'
          );
        }
        if (!this.workspace.readProjectFile(project.slug, 'index.html')) {
          this.workspace.writeProjectFile(
            project,
            'index.html',
            domainScaffold.indexHtml,
            'frontend',
            'Domain App Build'
          );
        }
        if (!this.workspace.readProjectFile(project.slug, 'app.js')) {
          this.workspace.writeProjectFile(
            project,
            'app.js',
            domainScaffold.appJs,
            'fullstack',
            'Domain App JS'
          );
        }
      }
      if (domainScaffold.extraFiles) {
        for (const [relPath, content] of Object.entries(domainScaffold.extraFiles)) {
          if (!this.workspace.readProjectFile(project.slug, relPath)) {
            this.workspace.writeProjectFile(
              project,
              relPath,
              content,
              relPath.includes('test') ? 'qa' : 'backend',
              `${domainScaffold.techStack.toUpperCase()} Module`
            );
          }
        }
      }
    }

    const isPyProject =
      project.techStack === 'python' ||
      Boolean(this.workspace.readProjectFile(project.slug, 'src/server.py'));
    if (isPyProject) {
      project.techStack = 'python';
      if (!this.workspace.readProjectFile(project.slug, 'Dockerfile')) {
        this.workspace.writeProjectFile(
          project,
          'Dockerfile',
          this.workspace.generatePythonDockerfile(),
          'devops',
          'Python Docker Spec'
        );
      }
      if (!this.workspace.readProjectFile(project.slug, 'docker-compose.yml')) {
        this.workspace.writeProjectFile(
          project,
          'docker-compose.yml',
          this.workspace.generateProjectCompose(project.slug),
          'devops',
          'Docker Compose'
        );
      }
      if (!this.workspace.readProjectFile(project.slug, '.dockerignore')) {
        this.workspace.writeProjectFile(
          project,
          '.dockerignore',
          this.workspace.generateProjectDockerignore(),
          'devops',
          'Docker Ignore'
        );
      }
      if (!this.workspace.readProjectFile(project.slug, '.github/workflows/ci.yml')) {
        this.workspace.writeProjectFile(
          project,
          '.github/workflows/ci.yml',
          this.workspace.generateCiWorkflowYaml(project.slug, 'python'),
          'devops',
          'GitHub Actions CI'
        );
      }
      this.writeProxySpecFiles(project);
      return;
    }

    if (!this.workspace.readProjectFile(project.slug, 'package.json')) {
      this.workspace.writeProjectFile(
        project,
        'package.json',
        this.workspace.generatePackageJson(project.slug, project.title),
        'architect',
        'Architecture Package'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'schema.sql')) {
      this.workspace.writeProjectFile(
        project,
        'schema.sql',
        this.workspace.generateDatabaseSchemaSql(project.slug, entity),
        'db_engineer',
        'Database Schema'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'src/domain.mjs')) {
      this.workspace.writeProjectFile(
        project,
        'src/domain.mjs',
        this.workspace.generatePersistentDomainMjs(project.title, entity),
        'backend',
        'Backend Domain'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'src/server.mjs')) {
      this.workspace.writeProjectFile(
        project,
        'src/server.mjs',
        this.workspace.generatePersistentServerMjs(entity),
        'backend',
        'Backend HTTP Server'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'tests/app.test.mjs')) {
      this.workspace.writeProjectFile(
        project,
        'tests/app.test.mjs',
        this.workspace.generatePersistentTestMjs(entity),
        'qa',
        'Integration Test Suite'
      );
    }
    if (canWriteFrontend && !this.workspace.readProjectFile(project.slug, 'styles.css')) {
      this.workspace.writeProjectFile(
        project,
        'styles.css',
        this.workspace.generateDesignSystemCss(),
        'uiux',
        'UI/UX Design'
      );
    }
    if (canWriteFrontend && !this.workspace.readProjectFile(project.slug, 'index.html')) {
      const rawCopy = this.workspace.readProjectFile(
        project.slug,
        '02-marketing-copy.json'
      );
      let parsedCopy: {
        headline?: string;
        subheadline?: string;
        cta?: string;
        features?: Array<{ title: string; detail: string }>;
      } = {};
      if (rawCopy) {
        try {
          parsedCopy = JSON.parse(rawCopy) as typeof parsedCopy;
        } catch {
          parsedCopy = {};
        }
      }

      const html = this.workspace.generateLandingPageHtml(
        project.slug,
        project.title,
        parsedCopy.headline || `${project.title}`,
        parsedCopy.subheadline ||
          dir?.description ||
          'Designed by UI/UX, engineered by Frontend/Backend, audited by QA & Security, and deployed by DevOps.',
        {
          cta: parsedCopy.cta,
          features: parsedCopy.features,
          budgetUsd: dir?.budgetAllocatedUsd,
        }
      );
      this.workspace.writeProjectFile(
        project,
        'index.html',
        html,
        'frontend',
        'Frontend Build'
      );
    }
    if (canWriteFrontend && !this.workspace.readProjectFile(project.slug, 'app.js')) {
      this.workspace.writeProjectFile(
        project,
        'app.js',
        this.workspace.generateLandingPageJs(),
        'backend',
        'Interactive JS & API Wiring'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'Dockerfile')) {
      this.workspace.writeProjectFile(
        project,
        'Dockerfile',
        this.workspace.generateProjectDockerfile(),
        'devops',
        'Docker Container Spec'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, 'docker-compose.yml')) {
      this.workspace.writeProjectFile(
        project,
        'docker-compose.yml',
        this.workspace.generateProjectCompose(project.slug),
        'devops',
        'Docker Compose'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, '.dockerignore')) {
      this.workspace.writeProjectFile(
        project,
        '.dockerignore',
        this.workspace.generateProjectDockerignore(),
        'devops',
        'Docker Ignore'
      );
    }
    if (!this.workspace.readProjectFile(project.slug, '.github/workflows/ci.yml')) {
      this.workspace.writeProjectFile(
        project,
        '.github/workflows/ci.yml',
        this.workspace.generateCiWorkflowYaml(project.slug, 'nodejs'),
        'devops',
        'GitHub Actions CI'
      );
    }
    this.writeProxySpecFiles(project);
  }

  private resolveProxyDomain(slug: string, customDomain?: string): string | null {
    const cleanCustom = customDomain?.trim();
    if (cleanCustom) return cleanCustom;
    if (this.proxyBaseDomain) return `${slug}.${this.proxyBaseDomain}`;
    return `${slug}.avc.local`;
  }

  private writeProxySpecFiles(
    project: RealProjectState,
    customDomain?: string,
    hostPort = 3100
  ): string {
    const domain = this.resolveProxyDomain(project.slug, customDomain) ?? `${project.slug}.avc.local`;
    const proxy = this.workspace.generateProxyConfigs(project.slug, domain, hostPort);
    this.workspace.writeProjectFile(
      project,
      'deploy/Caddyfile',
      proxy.caddyfile,
      'devops',
      'Caddy SSL Proxy'
    );
    this.workspace.writeProjectFile(
      project,
      'deploy/nginx.conf',
      proxy.nginxConf,
      'devops',
      'Nginx SSL Proxy'
    );
    return domain;
  }

  public async deployProjectToDocker(
    slug: string,
    preferredPort?: number,
    customDomain?: string
  ): Promise<RealProjectState | null> {
    const existingDeploy = this.inFlightDeploys.get(slug);
    if (existingDeploy) {
      return existingDeploy;
    }

    const deployPromise = this.executeDockerDeploy(slug, preferredPort, customDomain).finally(() => {
      this.inFlightDeploys.delete(slug);
    });
    this.inFlightDeploys.set(slug, deployPromise);
    return deployPromise;
  }

  private async executeDockerDeploy(
    slug: string,
    preferredPort?: number,
    customDomain?: string
  ): Promise<RealProjectState | null> {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;

    this.ensureFullstackProjectFiles(project);
    const proxyDomain = this.writeProxySpecFiles(project, customDomain, preferredPort ?? 3100);
    const projectDir = this.workspace.getProjectDir(project.slug);
    const syncedSha = await this.gitManager.syncMainWorkspace(
      projectDir,
      `release: package main branch for Docker container deploy`
    );
    if (project.gitRepo && syncedSha) {
      project.gitRepo.initialized = true;
      project.gitRepo.latestCommitSha = syncedSha;
    }

    const gitBranch = project.gitRepo?.defaultBranch ?? 'main';
    const gitCommitSha = project.gitRepo?.latestCommitSha ?? syncedSha ?? null;

    project.deployment = {
      target: this.docker.getMode(),
      status: 'deploying',
      containerName: `avc-${slug.toLowerCase()}`,
      imageTag: `avc-client-${slug.toLowerCase()}:latest`,
      hostPort: preferredPort ?? null,
      liveUrl: null,
      lastError: null,
      gitBranch,
      gitCommitSha,
      updatedAt: Date.now(),
    };
    this.broadcast({ type: 'project_upsert', payload: project });

    const spot = SERVER_CHECK_SPOTS[Math.floor(Math.random() * SERVER_CHECK_SPOTS.length)];
    this.moveAgentTo('devops', spot, `${this.txt('Containerizing', 'Membangun Docker')} ${slug}`);

    this.appendProjectBuildLog(
      project,
      'docker_build',
      'info',
      `Starting Docker container build for ${project.slug} (${gitBranch}${gitCommitSha ? `:${gitCommitSha}` : ''})`
    );
    const result = await this.docker.deployProject(
      project.slug,
      projectDir,
      preferredPort,
      { branch: gitBranch, commitSha: gitCommitSha, proxyDomain },
      (stream, line) => {
        if (!this.disposed) {
          this.appendProjectBuildLog(project, 'docker_build', stream, line);
        }
      }
    );
    project.deployment = result;
    if (result.status === 'running' && result.hostPort) {
      this.writeProxySpecFiles(project, customDomain, result.hostPort);
    }
    if (result.status === 'running') {
      project.stage = 'live';
      project.deployedAt = Date.now();
      this.syncProjectServiceStatus(project, 'running', result.hostPort);
      this.recordSdlcReview(
        project,
        'deployment',
        'approved',
        this.txt(
          'DevOps verified the Docker Compose stack, application health, PostgreSQL, and Redis services.',
          'DevOps memverifikasi stack Docker Compose, kesehatan aplikasi, layanan PostgreSQL, dan Redis.'
        ),
        'devops'
      );
      this.appendAgentLog(
        'devops',
        'deploy',
        this.txt(
          `Docker container running (${result.containerName} @ ${gitBranch}${gitCommitSha ? `:${gitCommitSha}` : ''}) -> ${result.liveUrl}`,
          `Container Docker aktif (${result.containerName} @ ${gitBranch}${gitCommitSha ? `:${gitCommitSha}` : ''}) -> ${result.liveUrl}`
        )
      );
      this.triggerAgentConversation(
        'devops',
        'cto',
        'operations',
        `Deployed "${project.title}" from Git branch ${gitBranch}${gitCommitSha ? ` (${gitCommitSha})` : ''} into Docker container ${result.containerName} at ${result.liveUrl}`
      );
    } else {
      this.syncProjectServiceStatus(project, 'failed');
      this.postMessage(
        'devops',
        'cto',
        'operations',
        this.txt(
          `Docker deployment failed for "${project.title}": ${result.lastError}`,
          `Deploy Docker gagal untuk "${project.title}": ${result.lastError}`
        )
      );
    }
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
    return project;
  }

  private reconcileDockerDeploymentsAsync(): void {
    if (this.disposed || this.projects.length === 0) return;
    const job = this.docker
      .listRunningAvcContainers()
      .then((running) => {
        if (this.disposed || running.size === 0) return;
        let updated = false;
        for (const project of this.projects) {
          const cName = `avc-${project.slug.toLowerCase()}`;
          const active = running.get(cName);
          if (active && active.hostPort) {
            project.deployment = {
              target: this.docker.getMode(),
              status: 'running',
              containerName: active.containerName,
              imageTag: `avc-client-${project.slug.toLowerCase()}:latest`,
              hostPort: active.hostPort,
              liveUrl: `http://localhost:${active.hostPort}`,
              lastError: null,
              gitBranch: project.gitRepo?.defaultBranch ?? 'main',
              gitCommitSha: project.gitRepo?.latestCommitSha ?? null,
              updatedAt: Date.now(),
            };
            updated = true;
          }
        }
        if (updated) this.persist();
      })
      .finally(() => this.pendingPromises.delete(job));
    this.pendingPromises.add(job);
  }

  private buildCompanyContextSummary(): string {
    const activeTasks = this.tasks.filter((t) => t.status !== 'done').length;
    const cashStr = formatMoneyValue(this.financials.cashBalanceUsd, this.config.currency);
    const revStr = formatMoneyValue(this.financials.monthlyRevenueUsd, this.config.currency);
    const burnStr = formatMoneyValue(this.financials.monthlyBurnUsd, this.config.currency);
    return this.config.language === 'id'
      ? `Tugas aktif: ${activeTasks}, Selesai: ${this.kpis.completedTasksCount}, Kas: ${cashStr}, Pendapatan/Bln: ${revStr}, Biaya/Bln: ${burnStr}.`
      : `Active tasks: ${activeTasks}, Completed: ${this.kpis.completedTasksCount}, Cash: ${cashStr}, Monthly Rev: ${revStr}, Monthly Burn: ${burnStr}.`;
  }

  private openGitPullRequestForTask(worker: AgentRuntimeState, task: WorkTask): void {
    const project = this.projects.find((p) => p.directiveId === task.directiveId);
    if (!project) return;
    if (!project.gitRepo) {
      project.gitRepo = {
        initialized: false,
        repoPath: this.workspace.getProjectDir(project.slug),
        defaultBranch: 'main',
        currentBranch: 'main',
        latestCommitSha: null,
        pullRequests: [],
      };
    }

    const prId = `pr-${task.id.slice(-6)}`;
    if (project.gitRepo.pullRequests.some((pr) => pr.taskId === task.id)) return;

    const branchName = `pr/${task.domain}-${task.id.slice(-4)}`;
    const projectDir = this.workspace.getProjectDir(project.slug);
    const authorEmail = `${worker.id}@ai-virtual-company.local`;

    const job = this.gitManager
      .commitFeatureBranch(
        projectDir,
        branchName,
        worker.name,
        authorEmail,
        `feat(${task.domain}): ${task.title}`
      )
      .then((res) => {
        if (this.disposed || !project.gitRepo) return;
        project.gitRepo.initialized = Boolean(res.commitSha) || project.gitRepo.initialized;
        project.gitRepo.pullRequests.push({
          id: prId,
          taskId: task.id,
          title: task.title,
          branch: res.branch,
          baseBranch: 'main',
          commitSha: res.commitSha,
          mergeCommitSha: null,
          authorId: worker.id,
          reviewerId: 'code_reviewer',
          status: 'open',
          diffSummary: res.diffSummary,
          filesChanged: res.filesChanged,
          createdAt: Date.now(),
          mergedAt: null,
        });
        this.appendAgentLog(
          worker.id,
          'work',
          this.txt(
            `Opened Git PR ${res.branch} (${res.commitSha ?? 'local'}): ${res.diffSummary}`,
            `Membuka Git PR ${res.branch} (${res.commitSha ?? 'lokal'}): ${res.diffSummary}`
          )
        );
        this.appendProjectBuildLog(
          project,
          'git_pr',
          'info',
          `PR opened: ${res.branch} (${res.commitSha ?? 'local'}) — ${res.diffSummary}`
        );
        this.broadcast({ type: 'project_upsert', payload: project });
      })
      .finally(() => this.pendingPromises.delete(job));
    this.pendingPromises.add(job);
  }

  private mergeGitPullRequestForTask(reviewer: AgentRuntimeState, task: WorkTask): void {
    const project = this.projects.find((p) => p.directiveId === task.directiveId);
    if (!project || !project.gitRepo) return;

    const pr =
      project.gitRepo.pullRequests.find((p) => p.taskId === task.id) ??
      project.gitRepo.pullRequests[project.gitRepo.pullRequests.length - 1];
    if (!pr || pr.status === 'merged') return;

    const projectDir = this.workspace.getProjectDir(project.slug);
    const job = this.gitManager
      .mergePullRequest(projectDir, pr.branch, reviewer.name, pr.title)
      .then(async (res) => {
        if (this.disposed || !project.gitRepo) return;
        pr.status = 'merged';
        pr.mergeCommitSha = res.mergeCommitSha ?? pr.commitSha;
        pr.mergedAt = Date.now();
        project.gitRepo.latestCommitSha = pr.mergeCommitSha ?? project.gitRepo.latestCommitSha;
        this.appendAgentLog(
          reviewer.id,
          'review',
          this.txt(
            `Merged PR ${pr.branch} -> main (${pr.mergeCommitSha ?? 'clean'})`,
            `Menggabungkan PR ${pr.branch} -> main (${pr.mergeCommitSha ?? 'clean'})`
          )
        );
        this.appendProjectBuildLog(
          project,
          'git_pr',
          'stdout',
          `Merged ${pr.branch} -> main (${pr.mergeCommitSha ?? 'clean'})`
        );
        this.broadcast({ type: 'project_upsert', payload: project });

        // Auto-deploy only after the Board release gate is approved. With the
        // gate enabled this defers rollout until decideApproval() runs.
        if (task.domain === 'frontend') {
          this.maybeAutoDeployApprovedProject(project);
        }
      })
      .finally(() => this.pendingPromises.delete(job));
    this.pendingPromises.add(job);
  }

  private triggerAgentConversation(
    initiatorId: string,
    responderId: string,
    channel: AgentMessage['channel'],
    topic: string,
    taskId?: string
  ): void {
    if (this.disposed || this.config.halted || initiatorId === responderId) return;
    const convKey = `${initiatorId}:${responderId}:${topic.slice(0, 32)}`;
    if (this.activeDialogueKey === convKey || this.queuedDialogueKeys.has(convKey)) return;

    this.queuedDialogueKeys.add(convKey);
    this.dialogueQueue.push({ key: convKey, initiatorId, responderId, channel, topic, taskId });
    this.processDialogueQueue();
  }

  private processDialogueQueue(): void {
    if (this.disposed || this.config.halted || this.activeDialogueKey) return;
    const entry = this.dialogueQueue.shift();
    if (!entry) return;
    this.queuedDialogueKeys.delete(entry.key);

    const initiator = this.agents.find((a) => a.id === entry.initiatorId);
    const responder = this.agents.find((a) => a.id === entry.responderId);
    if (!initiator || !responder) {
      this.processDialogueQueue();
      return;
    }

    this.activeDialogueKey = entry.key;

    // Walk over to peer only when physically communicating across desks
    if (
      this.meetingActiveTicks <= 0 &&
      initiator.activity !== 'break' &&
      responder.activity !== 'break' &&
      Math.hypot(initiator.position.x - responder.position.x, initiator.position.z - responder.position.z) > 2.2
    ) {
      this.roamUntilTick.set(initiator.id, this.config.tickCount + 18);
      this.moveAgentTo(
        initiator.id,
        { x: responder.position.x - 1.1, z: responder.position.z - 0.7 },
        this.txt(`Discussing with ${responder.title}`, `Berdiskusi dengan ${responder.title}`)
      );
    }

    const context = this.buildCompanyContextSummary();
    const lang = this.config.language;
    const currency = this.config.currency;
    const epoch = this.workEpoch;
    const cancelled = () => this.disposed || this.config.halted || epoch !== this.workEpoch;

    const job = (async () => {
      const turn1 = await this.brain.generatePeerDialogueTurn(
        initiator,
        responder,
        entry.topic,
        null,
        context,
        lang,
        currency
      );
      if (cancelled()) return;

      initiator.tokensUsed += turn1.tokens;
      this.financials.totalComputeCostUsd += (turn1.tokens / 1000) * 0.002;
      initiator.speechBubble = turn1.reply.slice(0, 72) + (turn1.reply.length > 72 ? '...' : '');
      initiator.speechExpiresAt = Date.now() + 6500;
      this.postMessage(initiator.id, responder.id, entry.channel, turn1.reply, entry.taskId);
      this.appendAgentLog(
        initiator.id,
        'comms',
        `-> ${responder.title}: ${turn1.reply.slice(0, 75)}`
      );

      await this.delayDialogue(900);
      if (cancelled()) return;

      const turn2 = await this.brain.generatePeerDialogueTurn(
        responder,
        initiator,
        entry.topic,
        turn1.reply,
        context,
        lang,
        currency
      );
      if (cancelled()) return;

      responder.tokensUsed += turn2.tokens;
      this.financials.totalComputeCostUsd += (turn2.tokens / 1000) * 0.002;
      responder.speechBubble = turn2.reply.slice(0, 72) + (turn2.reply.length > 72 ? '...' : '');
      responder.speechExpiresAt = Date.now() + 6500;
      this.postMessage(responder.id, initiator.id, entry.channel, turn2.reply, entry.taskId);
      this.appendAgentLog(
        responder.id,
        'comms',
        `-> ${initiator.title}: ${turn2.reply.slice(0, 75)}`
      );
      this.persist();
    })().finally(() => {
      this.pendingPromises.delete(job);
      if (this.activeDialogueKey === entry.key) this.activeDialogueKey = null;
      if (this.disposed || this.config.halted) return;
      if (this.dialoguePumpTimer) clearTimeout(this.dialoguePumpTimer);
      this.dialoguePumpTimer = setTimeout(() => {
        this.dialoguePumpTimer = null;
        this.processDialogueQueue();
      }, 1100);
    });

    this.pendingPromises.add(job);
  }

  private delayDialogue(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  public async stopProjectDocker(slug: string): Promise<RealProjectState | null> {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;

    const result = await this.docker.stopProject(project.slug);
    project.deployment = result;
    this.syncProjectServiceStatus(project, 'stopped');
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
    return project;
  }

  public async verifyProjectNow(slug: string): Promise<RealProjectState | null> {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;
    const projectDir = this.workspace.getProjectDir(project.slug);
    const gitState = await this.gitManager.ensureRepoInitialized(projectDir, project.title);
    if (project.gitRepo) {
      project.gitRepo.initialized = gitState.initialized || project.gitRepo.initialized;
      project.gitRepo.latestCommitSha = gitState.commitSha ?? project.gitRepo.latestCommitSha;
    }
    const res = await this.gitManager.runExclusive(projectDir, async () => {
      this.ensureFullstackProjectFiles(project);
      return this.verifier.verifyProjectDirectory(projectDir, project.slug);
    });
    this.applyVerificationResult(project, res);
    return project;
  }

  public async reviseProject(
    slug: string,
    instructions: string,
    targetFilename?: string
  ): Promise<RealProjectState | null> {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;

    const cleanInstructions = instructions.trim();
    if (!cleanInstructions) {
      throw new Error('Revision instructions are required.');
    }

    const projectDir = this.workspace.getProjectDir(project.slug);
    this.ensureFullstackProjectFiles(project, false);

    project.codegenStatus = 'generating';
    project.stage = 'building';
    this.appendProjectBuildLog(
      project,
      'codegen',
      'info',
      `Revision started${targetFilename ? ` (${targetFilename})` : ''}: ${cleanInstructions.slice(0, 140)}`
    );
    this.postMessage(
      'board_user',
      'fullstack',
      'engineering',
      this.txt(
        `Revision request on "${project.title}"${targetFilename ? ` (${targetFilename})` : ''}: ${cleanInstructions}`,
        `Permintaan revisi pada "${project.title}"${targetFilename ? ` (${targetFilename})` : ''}: ${cleanInstructions}`
      )
    );
    const fullstack = this.agents.find((a) => a.id === 'fullstack');
    if (fullstack) {
      fullstack.statusNote = this.txt(
        `Revising ${project.slug}`,
        `Revisi ${project.slug}`
      );
      fullstack.speechBubble = this.txt(
        `Revisi: ${cleanInstructions.slice(0, 48)}`,
        `Revisi: ${cleanInstructions.slice(0, 48)}`
      );
      fullstack.speechExpiresAt = Date.now() + 6500;
    }
    this.broadcast({ type: 'project_upsert', payload: project });

    const reportFiles = new Set([
      '04-code-review.md',
      '05-qa-report.md',
      '06-security-audit.md',
    ]);
    const candidateNames = Array.from(
      new Set([
        ...(targetFilename ? [targetFilename] : []),
        'index.html',
        'styles.css',
        'app.js',
        'src/domain.mjs',
        'src/server.mjs',
        'src/server.py',
        'tests/app.test.mjs',
        'tests/test_app.py',
        'schema.sql',
        'db/init.sql',
        'package.json',
        '01-product-spec.md',
        '02-marketing-copy.json',
        ...project.files
          .map((f) => f.filename)
          .filter((name) => !reportFiles.has(name) || name === targetFilename),
      ])
    );
    const currentFiles: Record<string, string> = {};
    for (const rel of candidateNames) {
      const content = this.workspace.readProjectFile(project.slug, rel);
      if (content !== null) currentFiles[rel] = content;
    }

    const llmRes = await this.brain.reviseProjectFiles(
      project.slug,
      project.title,
      project.techStack ?? 'nodejs',
      currentFiles,
      cleanInstructions,
      targetFilename,
      this.config.language
    );

    const writtenFiles: string[] = [];
    if (llmRes && Object.keys(llmRes.files).length > 0) {
      for (const [relPath, body] of Object.entries(llmRes.files)) {
        this.workspace.writeProjectFile(
          project,
          relPath,
          body,
          'fullstack',
          `Revision (${llmRes.source})`
        );
        writtenFiles.push(relPath);
      }
      project.generationSource = llmRes.source;
    } else {
      const stamp = new Date().toISOString();
      const escHtml = (val: string) =>
        val
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      const existingSpec =
        currentFiles['01-product-spec.md'] ?? `# Product Specification: ${project.title}\n`;
      const updatedSpec = `${existingSpec.trimEnd()}\n\n## Revision (${stamp})\n- **Scope**: ${targetFilename || 'Full Project'}\n- **Notes**: ${cleanInstructions}\n`;
      this.workspace.writeProjectFile(
        project,
        '01-product-spec.md',
        updatedSpec,
        'cpo',
        'Revision Spec'
      );
      writtenFiles.push('01-product-spec.md');

      if (currentFiles['index.html']) {
        let html = currentFiles['index.html'];
        const revisionBlock = `<section id="avc-revision-banner" class="card" style="margin-top:20px;border-color:var(--accent);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="color:var(--accent);">Revision Applied</strong>
          <span class="badge">${escHtml(stamp.slice(0, 19).replace('T', ' '))} UTC</span>
        </div>
        <p style="margin:8px 0 0;">${escHtml(cleanInstructions)}</p>
      </section>`;
        if (/<section id="avc-revision-banner"[\s\S]*?<\/section>/.test(html)) {
          html = html.replace(
            /<section id="avc-revision-banner"[\s\S]*?<\/section>/,
            revisionBlock
          );
        } else if (html.includes('</main>')) {
          html = html.replace('</main>', `      ${revisionBlock}\n    </main>`);
        }
        this.workspace.writeProjectFile(
          project,
          'index.html',
          html,
          'frontend',
          'Revision UI'
        );
        writtenFiles.push('index.html');
      }

      if (
        targetFilename &&
        currentFiles[targetFilename] &&
        !writtenFiles.includes(targetFilename)
      ) {
        const cleanComment = cleanInstructions.replace(/[\r\n]+/g, ' ').slice(0, 140);
        const existingTarget = currentFiles[targetFilename];
        let nextTarget = existingTarget;
        if (targetFilename.endsWith('.css')) {
          nextTarget = `${existingTarget.trimEnd()}\n\n/* Revision (${stamp}): ${cleanComment.replace(/\*\//g, '')} */\n`;
        } else if (
          targetFilename.endsWith('.js') ||
          targetFilename.endsWith('.mjs')
        ) {
          nextTarget = `${existingTarget.trimEnd()}\n\n// Revision (${stamp}): ${cleanComment}\n`;
        } else if (targetFilename.endsWith('.py') || targetFilename.endsWith('.sql')) {
          const prefix = targetFilename.endsWith('.sql') ? '--' : '#';
          nextTarget = `${existingTarget.trimEnd()}\n\n${prefix} Revision (${stamp}): ${cleanComment}\n`;
        } else if (targetFilename.endsWith('.md')) {
          nextTarget = `${existingTarget.trimEnd()}\n\n### Revision (${stamp})\n${cleanInstructions}\n`;
        }
        if (nextTarget !== existingTarget) {
          this.workspace.writeProjectFile(
            project,
            targetFilename,
            nextTarget,
            'fullstack',
            'Revision Patch'
          );
          writtenFiles.push(targetFilename);
        }
      }
    }

    await this.gitManager.ensureRepoInitialized(projectDir, project.title);
    const branchName = `rev/${slug.slice(0, 12)}-${randomUUID().slice(0, 4)}`;
    const prRes = await this.gitManager.commitFeatureBranch(
      projectDir,
      branchName,
      fullstack?.name ?? "Liam O'Connor",
      'fullstack@ai-virtual-company.local',
      `feat(revision): ${cleanInstructions.slice(0, 72)}`
    );
    const mergeRes = await this.gitManager.mergePullRequest(
      projectDir,
      prRes.branch,
      'Victor Hugo',
      `Revision: ${cleanInstructions.slice(0, 64)}`
    );
    if (project.gitRepo) {
      project.gitRepo.initialized = true;
      project.gitRepo.pullRequests.push({
        id: `pr-rev-${randomUUID().slice(0, 4)}`,
        taskId: 'revision',
        title: `Revisi: ${cleanInstructions.slice(0, 60)}`,
        branch: prRes.branch,
        baseBranch: 'main',
        commitSha: prRes.commitSha,
        mergeCommitSha: mergeRes.mergeCommitSha,
        authorId: 'fullstack',
        reviewerId: 'code_reviewer',
        status: 'merged',
        diffSummary: prRes.diffSummary,
        filesChanged: prRes.filesChanged,
        createdAt: Date.now(),
        mergedAt: Date.now(),
      });
      project.gitRepo.latestCommitSha =
        mergeRes.mergeCommitSha ?? prRes.commitSha ?? project.gitRepo.latestCommitSha;
    }

    this.appendProjectBuildLog(
      project,
      'git_pr',
      'stdout',
      `Revision merged (${prRes.branch} -> main): ${writtenFiles.join(', ')}`
    );

    const res = await this.verifier.verifyProjectDirectory(projectDir, project.slug);
    project.codegenStatus = llmRes ? 'ai_ready' : 'scaffold_ready';
    project.stage =
      res.buildPassed && res.qaPassed
        ? this.isReleaseApproved(project)
          ? 'live'
          : 'pending_deploy'
        : 'verifying';
    this.applyVerificationResult(project, res);

    this.postMessage(
      'fullstack',
      'ceo',
      'engineering',
      this.txt(
        `Revision completed on "${project.title}" (${writtenFiles.length} file(s) updated, ${res.testSummary}).`,
        `Revisi selesai pada "${project.title}" (${writtenFiles.length} file diperbarui, ${res.testSummary}).`
      )
    );
    this.appendAgentLog(
      'fullstack',
      'work',
      this.txt(
        `Completed revision (${prRes.branch}): ${cleanInstructions.slice(0, 60)}`,
        `Menyelesaikan revisi (${prRes.branch}): ${cleanInstructions.slice(0, 60)}`
      )
    );
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
    return project;
  }

  private runRealVerificationAsync(project: RealProjectState): void {
    if (this.disposed || this.inFlightVerifications.has(project.slug)) return;
    this.inFlightVerifications.add(project.slug);

    const projectDir = this.workspace.getProjectDir(project.slug);
    const job = this.gitManager
      .runExclusive(projectDir, async () => {
        if (this.disposed) return;
        this.ensureFullstackProjectFiles(project);
        let res = await this.verifier.verifyProjectDirectory(projectDir, project.slug);
        if (this.disposed) return;

        const failedGate = !res.buildPassed || !res.qaPassed || !res.securityPassed;
        if (
          failedGate &&
          !this.repairAttempted.has(project.slug) &&
          this.brain.getStatus().mode !== 'offline_autopilot'
        ) {
          this.repairAttempted.add(project.slug);
          const sourceFiles: Record<string, string> = {};
          for (const rel of Array.from(
            new Set([
              'index.html',
              'styles.css',
              'app.js',
              'src/server.py',
              'src/server.mjs',
              'src/domain.mjs',
              'tests/test_app.py',
              'tests/app.test.mjs',
              'schema.sql',
              'package.json',
              ...project.files
                .map((f) => f.filename)
                .filter(
                  (name) =>
                    name !== '04-code-review.md' &&
                    name !== '05-qa-report.md' &&
                    name !== '06-security-audit.md'
                ),
            ])
          )) {
            const content = this.workspace.readProjectFile(project.slug, rel);
            if (content) sourceFiles[rel] = content;
          }
          const diagnostics = `${res.reviewReport}\n\n${res.qaReport}\n\n${res.securityReport}`;
          const patched = await this.brain.repairFailedProjectFiles(
            project.slug,
            project.title,
            project.techStack ?? 'nodejs',
            sourceFiles,
            diagnostics
          );
          if (patched && !this.disposed) {
            for (const [relPath, body] of Object.entries(patched)) {
              this.workspace.writeProjectFile(
                project,
                relPath,
                body,
                'fullstack',
                'AI Self-Healing Fix'
              );
            }
            const prRes = await this.gitManager.commitFeatureBranch(
              projectDir,
              `fix/auto-repair-${project.slug.slice(0, 12)}`,
              "Liam O'Connor",
              'fullstack@ai-virtual-company.local',
              `fix: auto-repair verification failures on ${project.slug}`
            );
            const mergeRes = await this.gitManager.mergePullRequest(
              projectDir,
              prRes.branch,
              'Victor Hugo',
              `Auto-Repair Verification Fix`
            );
            if (project.gitRepo) {
              project.gitRepo.pullRequests.push({
                id: `pr-fix-${randomUUID().slice(0, 4)}`,
                taskId: 'auto-repair',
                title: 'AI Self-Healing Verification Fix',
                branch: prRes.branch,
                baseBranch: 'main',
                commitSha: prRes.commitSha,
                mergeCommitSha: mergeRes.mergeCommitSha,
                authorId: 'fullstack',
                reviewerId: 'code_reviewer',
                status: 'merged',
                diffSummary: prRes.diffSummary,
                filesChanged: prRes.filesChanged,
                createdAt: Date.now(),
                mergedAt: Date.now(),
              });
              project.gitRepo.latestCommitSha =
                mergeRes.mergeCommitSha ?? project.gitRepo.latestCommitSha;
            }
            this.appendAgentLog(
              'fullstack',
              'llm',
              this.txt(
                `Self-healing patch applied (${Object.keys(patched).length} file(s)) on ${prRes.branch}`,
                `Patch self-healing diterapkan (${Object.keys(patched).length} file) di ${prRes.branch}`
              )
            );
            res = await this.verifier.verifyProjectDirectory(projectDir, project.slug);
          }
        }

        if (!this.disposed) {
          this.applyVerificationResult(project, res);
        }
      })
      .finally(() => {
      this.inFlightVerifications.delete(project.slug);
      this.pendingPromises.delete(job);
    });
    this.pendingPromises.add(job);
  }

  private applyVerificationResult(
    project: RealProjectState,
    res: Awaited<ReturnType<ProjectSandboxVerifier['verifyProjectDirectory']>>
  ): void {
    this.workspace.writeProjectFile(
      project,
      '04-code-review.md',
      res.reviewReport,
      'code_reviewer',
      'Code Review'
    );
    this.workspace.writeProjectFile(
      project,
      '05-qa-report.md',
      res.qaReport,
      'qa',
      'Real Test Runner'
    );
    this.workspace.writeProjectFile(
      project,
      '06-security-audit.md',
      res.securityReport,
      'security',
      'Security Scan'
    );
    project.buildPassed = res.buildPassed;
    project.qaPassed = res.qaPassed;
    project.securityPassed = res.securityPassed;
    project.testSummary = res.testSummary;
    this.appendProjectBuildLog(
      project,
      'verify',
      res.buildPassed && res.qaPassed ? 'stdout' : 'stderr',
      `Build: ${res.buildPassed ? 'PASS' : 'FAIL'} | QA: ${res.testSummary} | Sec: ${res.securityPassed ? 'CLEAR' : 'FLAG'}`
    );
    this.appendAgentLog(
      'qa',
      'qa',
      this.txt(
        `QA run (${project.slug}): ${res.testSummary}`,
        `Pengujian QA (${project.slug}): ${res.testSummary}`
      )
    );
    this.appendAgentLog(
      'security',
      'security',
      this.txt(
        `Security scan (${project.slug}): ${res.securityPassed ? 'CLEAN' : 'FLAGGED'}`,
        `Audit keamanan (${project.slug}): ${res.securityPassed ? 'AMAN' : 'PERLU CEK'}`
      )
    );
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
  }

  public async pushProjectToGitRemote(
    slug: string,
    remoteUrl: string,
    token?: string
  ): Promise<{ ok: boolean; remoteUrl: string; output: string; project?: RealProjectState }> {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) {
      return { ok: false, remoteUrl, output: 'Project not found.' };
    }
    const projectDir = this.workspace.getProjectDir(project.slug);
    await this.gitManager.ensureRepoInitialized(projectDir, project.title);
    const branch = project.gitRepo?.defaultBranch ?? 'main';
    await this.gitManager.syncMainWorkspace(projectDir, `chore: sync before remote push`);
    const result = await this.gitManager.pushToRemote(projectDir, remoteUrl, branch, token);
    if (!project.gitRepo) {
      project.gitRepo = {
        initialized: true,
        repoPath: projectDir,
        defaultBranch: branch,
        currentBranch: branch,
        latestCommitSha: null,
        pullRequests: [],
      };
    }
    if (result.ok) {
      project.gitRepo.remoteUrl = result.remoteUrl;
      project.gitRepo.lastPushedAt = Date.now();
      this.appendAgentLog(
        'devops',
        'deploy',
        this.txt(
          `Pushed ${project.slug} (${branch}) to Git remote`,
          `Push ${project.slug} (${branch}) ke remote Git berhasil`
        )
      );
      this.broadcast({ type: 'project_upsert', payload: project });
      this.persist();
    }
    return { ...result, project };
  }

  public buildProjectInvoiceMarkdown(
    slug: string,
    currencyOverride?: CurrencyCode
  ): {
    slug: string;
    currency: CurrencyCode;
    totalBilledUsd: number;
    totalFormatted: string;
    markdown: string;
  } | null {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;

    const currency = currencyOverride ?? this.config.currency ?? 'IDR';
    const directive = this.directives.find((d) => d.id === project.directiveId);
    const dirTasks = this.tasks.filter((t) => t.directiveId === project.directiveId);

    const taskSpendUsd = dirTasks.reduce(
      (sum, t) => sum + (t.actualCostUsd > 0 ? t.actualCostUsd : t.estimatedCostUsd),
      0
    );
    const budgetUsd = directive?.budgetAllocatedUsd ?? Math.max(1500, taskSpendUsd);
    const totalBilledUsd = Math.round(Math.max(taskSpendUsd, budgetUsd * 0.45));
    const totalFormatted = formatMoneyValue(totalBilledUsd, currency);
    const prMergedCount =
      project.gitRepo?.pullRequests.filter((p) => p.status === 'merged').length ?? 0;

    const lines = [
      `# Client Delivery Statement & Invoice — ${project.title}`,
      '',
      `- **Project Slug**: \`${project.slug}\``,
      `- **Generated Date**: ${new Date().toISOString()}`,
      `- **Runtime Stack**: ${(project.techStack ?? 'nodejs').toUpperCase()}`,
      `- **Currency**: ${currency}`,
      `- **Total Billed Amount**: **${totalFormatted}**`,
      `- **Allocated Directive Budget**: ${formatMoneyValue(budgetUsd, currency)}`,
      '',
      `## Verification & Deployment Provenance`,
      `- **Syntax & Build Check**: ${project.buildPassed ? 'PASS' : 'PENDING'}`,
      `- **Automated QA Runner**: ${project.qaPassed ? `PASS (${project.testSummary ?? 'ok'})` : 'PENDING'}`,
      `- **Security Audit Gate**: ${project.securityPassed ? 'CLEAR' : 'PENDING'}`,
      `- **Local Git Branch / Commit**: \`${project.gitRepo?.defaultBranch ?? 'main'}\` (\`${project.gitRepo?.latestCommitSha ?? 'pending'}\`) · Merged PRs: ${prMergedCount}`,
      `- **Docker Container**: ${project.deployment?.liveUrl ? `${project.deployment.containerName} -> ${project.deployment.liveUrl}` : 'Not deployed to container yet'}`,
      '',
      `## Task & Deliverable Breakdown (${dirTasks.length} items)`,
      '| Task | Domain | Status | Amount |',
      '| --- | --- | --- | --- |',
      ...dirTasks.map((t) => {
        const amt = formatMoneyValue(t.actualCostUsd > 0 ? t.actualCostUsd : t.estimatedCostUsd, currency);
        return `| ${t.title.replace(/\|/g, '/')} | ${t.domain} | ${t.status} | ${amt} |`;
      }),
      '',
      `---`,
      `_Generated autonomously by AI Virtual Company CFO & Engineering Operations._`,
    ];

    return {
      slug: project.slug,
      currency,
      totalBilledUsd,
      totalFormatted,
      markdown: lines.join('\n'),
    };
  }

  public createProjectCheckoutInvoice(
    slug: string,
    currencyOverride?: CurrencyCode,
    provider: ProjectInvoiceRecord['provider'] = 'midtrans'
  ): ProjectInvoiceRecord | null {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;
    const summary = this.buildProjectInvoiceMarkdown(slug, currencyOverride);
    if (!summary) return null;

    const id = `inv-${randomUUID().slice(0, 8)}`;
    const record: ProjectInvoiceRecord = {
      id,
      projectSlug: project.slug,
      projectTitle: project.title,
      amountUsd: summary.totalBilledUsd,
      currency: summary.currency,
      status: 'unpaid',
      provider,
      paymentUrl: `/pay/${id}`,
      createdAt: Date.now(),
      paidAt: null,
    };
    this.db.insertProjectInvoice(record);
    project.latestInvoice = record;
    this.appendAgentLog(
      'cfo',
      'comms',
      this.txt(
        `Issued checkout invoice ${id} (${summary.totalFormatted}) for "${project.title}"`,
        `Menerbitkan link pembayaran invoice ${id} (${summary.totalFormatted}) untuk "${project.title}"`
      )
    );
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
    return record;
  }

  public getProjectInvoiceRecord(invoiceId: string): ProjectInvoiceRecord | null {
    return this.db.getProjectInvoice(invoiceId);
  }

  public settleInvoicePayment(invoiceId: string): ProjectInvoiceRecord | null {
    const existing = this.db.getProjectInvoice(invoiceId);
    if (!existing) return null;
    const wasPaid = existing.status === 'paid';
    const settled = this.db.markInvoicePaid(invoiceId);
    if (!settled) return null;

    const project = this.projects.find((p) => p.slug === settled.projectSlug);
    if (project) {
      project.latestInvoice = settled;
      this.broadcast({ type: 'project_upsert', payload: project });
    }

    if (!wasPaid) {
      this.financials.cashBalanceUsd += settled.amountUsd;
      this.financials.monthlyRevenueUsd += settled.amountUsd;
      const amtFmt = formatMoneyValue(settled.amountUsd, this.config.currency);
      this.postMessage(
        'cfo',
        'all',
        'executive',
        this.txt(
          `PAYMENT RECEIVED (${settled.provider.toUpperCase()}): Invoice ${settled.id} for "${settled.projectTitle}" settled (+${amtFmt}). Cash & MRR updated.`,
          `PEMBAYARAN DITERIMA (${settled.provider.toUpperCase()}): Invoice ${settled.id} untuk "${settled.projectTitle}" LUNAS (+${amtFmt}). Saldo kas & MRR diperbarui.`
        )
      );
      this.appendAgentLog(
        'cfo',
        'comms',
        this.txt(
          `Settled invoice ${settled.id} (+${amtFmt}) via ${settled.provider}`,
          `Pelunasan invoice ${settled.id} (+${amtFmt}) lewat ${settled.provider}`
        )
      );
      this.db.appendAudit('billing', `Invoice ${settled.id} paid (+$${settled.amountUsd})`);
      this.broadcast({ type: 'snapshot', payload: this.getSnapshot() });
      this.persist();
    }

    return settled;
  }

  private appendProjectBuildLog(
    project: RealProjectState,
    stage: 'codegen' | 'verify' | 'git_pr' | 'docker_build' | 'docker_run',
    stream: 'stdout' | 'stderr' | 'info',
    line: string
  ): void {
    const clean = line.trim().slice(0, 220);
    if (!clean) return;
    const stamp = new Date().toISOString().slice(11, 19);
    const formatted = `[${stamp}] [${stage}] ${clean}`;
    if (!Array.isArray(project.buildLogs)) {
      project.buildLogs = [];
    }
    project.buildLogs.push(formatted);
    if (project.buildLogs.length > 60) {
      project.buildLogs = project.buildLogs.slice(-60);
    }
    this.broadcast({
      type: 'project_build_log',
      payload: {
        slug: project.slug,
        stage,
        stream,
        line: formatted,
        timestamp: Date.now(),
      },
    });
  }

  public flush(): void {
    if (!this.disposed) {
      this.persist();
    }
  }

  public async drainAndDispose(): Promise<void> {
    this.disposed = true;
    this.dialogueQueue.length = 0;
    this.queuedDialogueKeys.clear();
    if (this.dialoguePumpTimer) {
      clearTimeout(this.dialoguePumpTimer);
      this.dialoguePumpTimer = null;
    }
    await Promise.allSettled([...this.pendingPromises]);
  }

  private persist(): void {
    if (this.disposed) return;
    this.db.saveState({
      config: this.config,
      agents: this.agents,
      directives: this.directives.slice(0, 30),
      tasks: this.tasks.slice(0, 120),
      messages: this.messages.slice(-120),
      approvals: this.approvals.slice(0, 60),
      financials: this.financials,
      tickets: this.tickets.slice(0, 40),
      kpis: this.kpis,
      projects: this.projects.slice(0, 20),
    });
  }
}
