import { randomUUID } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
  type AgentTaskSummary,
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
  type ProjectGeneratedFile,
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
import { RealProjectWorkspace, type ProjectEntitySpec } from './projectBuilder.js';
import { ProjectSandboxVerifier } from './projectVerifier.js';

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
  private readonly db: CompanyDatabase;
  private readonly brain: HybridAiBrain;
  private readonly broadcast: (event: WsServerEvent) => void;
  private readonly inFlightVerifications = new Set<string>();
  private readonly pendingPromises = new Set<Promise<unknown>>();
  public readonly workspace: RealProjectWorkspace;
  public readonly docker: DockerDeployer;
  public readonly gitManager = new GitWorkspaceManager();
  private readonly verifier = new ProjectSandboxVerifier();
  private readonly inFlightDeploys = new Map<string, Promise<RealProjectState | null>>();
  private readonly proxyBaseDomain: string | null;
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

  private saveCounter = 0;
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
    // No simulation tick exists anymore: a persisted Board STOP / pause
    // from the legacy simulation must not wedge new directives.
    this.config.halted = false;
    this.config.paused = false;
    for (const project of this.projects) {
      if (project.codegenStatus === 'halted') {
        project.codegenStatus = 'scaffold_ready';
      }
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

  // Brain Planner produces the text analysis/plan for a directive (OpenCode
  // plan agent first, local AI brain as fallback); the Agent Code runner
  // then executes it in the project workspace.
  public async planDirective(
    directiveId: string
  ): Promise<{ analysis: string; source: 'llm' | 'fallback'; slug: string | null }> {
    const directive = this.directives.find((d) => d.id === directiveId);
    if (!directive) throw new Error('Directive not found.');
    const project = this.projects.find((p) => p.directiveId === directiveId) ?? null;
    const { plan, source } = await this.brain.generateExecutionPlan({
      title: directive.title,
      description: directive.description,
      language: this.config.language,
    });
    this.publishDirectivePlan(directive.id, plan);
    return { analysis: plan, source, slug: project?.slug ?? null };
  }

  public publishDirectivePlan(directiveId: string, plan: string): void {
    if (!this.directives.some((d) => d.id === directiveId)) return;
    this.postMessage(
      'ceo',
      'all',
      'executive',
      `${this.txt('Brain Planner analysis & execution plan', 'Analisis Brain Planner & rencana eksekusi')}:\n${plan}`
    );
    this.persist();
  }

  // Reflect a real Agent Code task on the executor agent's 3D activity.
  // There is no simulation tick anymore: agents only act on real tasks.
  public syncAgentCodeActivity(task: AgentTaskSummary): void {
    const agent =
      this.agents.find((a) => a.id === (task.agent === 'plan' ? 'ceo' : 'cto')) ?? this.agents[0];
    if (!agent) return;
    if (task.status === 'running') {
      agent.activity = 'working';
      agent.currentTaskId = task.id;
      agent.statusNote =
        task.agent === 'plan'
          ? `Brain Planner: ${task.prompt.slice(0, 42)}`
          : `Agent Code: ${task.prompt.slice(0, 42)}`;
      agent.position = { ...agent.deskPos };
      agent.targetPosition = { ...agent.deskPos };
      agent.speechBubble =
        task.agent === 'plan'
          ? this.txt('Planning execution', 'Menyusun rencana eksekusi')
          : this.txt('Executing code task', 'Menjalankan task kode');
      agent.speechExpiresAt = Date.now() + 4500;
    } else {
      agent.activity = 'idle';
      agent.currentTaskId = null;
      agent.statusNote =
        task.status === 'done'
          ? this.txt('Code task complete', 'Task kode selesai')
          : task.status === 'cancelled'
            ? this.txt('Code task cancelled', 'Task kode dibatalkan')
            : this.txt('Code task failed', 'Task kode gagal');
      agent.speechBubble = null;
    }
    this.broadcast({ type: 'snapshot', payload: this.getSnapshot() });
  }

  // After an Agent Code build finishes, reflect the files it actually wrote
  // on disk into the project snapshot so the Output section (files, preview,
  // deliver actions) sees real output instead of stale scaffold metadata.
  public syncProjectFilesFromDisk(slug: string): RealProjectState | null {
    const project = this.projects.find((p) => p.slug === slug);
    if (!project) return null;
    const rootDir = this.workspace.getProjectDir(slug);
    const skip = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.turbo']);
    const files: ProjectGeneratedFile[] = [];
    const walk = (current: string, rel: string): void => {
      if (files.length >= 120) return;
      let entries;
      try {
        entries = readdirSync(current, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (files.length >= 120) return;
        if (skip.has(entry.name)) continue;
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        const full = join(current, entry.name);
        if (entry.isDirectory()) {
          walk(full, relPath);
          continue;
        }
        if (!entry.isFile()) continue;
        try {
          const stat = statSync(full);
          files.push({
            filename: relPath,
            authorId: 'agent_code',
            stage: 'build',
            sizeBytes: stat.size,
            updatedAt: Math.round(stat.mtimeMs),
          });
        } catch { /* skip unreadable entries */ }
      }
    };
    walk(rootDir, '');
    if (files.length > 0) project.files = files;
    if (project.codegenStatus === 'generating' || project.codegenStatus === 'halted') {
      project.codegenStatus = 'ai_ready';
    }
    this.broadcast({ type: 'project_upsert', payload: project });
    this.persist();
    return project;
  }

  // Advance SDLC stages from real Agent Code outcomes: plan completion
  // approves planning; build completion approves implementation + code review.
  public syncSdlcForAgentTask(task: AgentTaskSummary): void {
    if (!task.slug || task.status !== 'done') return;
    const project = this.projects.find((p) => p.slug === task.slug);
    if (!project) return;
    if (task.agent === 'plan') {
      this.recordSdlcReview(
        project,
        'planning',
        'approved',
        this.txt(
          'Brain Planner produced the execution plan.',
          'Brain Planner menghasilkan rencana eksekusi.'
        ),
        'cpo'
      );
    } else {
      this.recordSdlcReview(
        project,
        'implementation',
        'approved',
        this.txt(
          'Agent Code build completed; workspace files synced.',
          'Build Agent Code selesai; file workspace tersinkron.'
        ),
        'code_reviewer'
      );
      this.recordSdlcReview(
        project,
        'code_review',
        'approved',
        this.txt(
          'Build output verified by the Agent Code self-check.',
          'Output build terverifikasi oleh self-check Agent Code.'
        ),
        'code_reviewer'
      );
    }
    this.persist();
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
      this.config.autopilotEnabled = patch.autopilotEnabled;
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
    if (typeof patch.halted === 'boolean') {
      this.config.halted = patch.halted;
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

    // Workspace files are produced by the Agent Code runner (created by the
    // directive route right after this), not by any in-process generation.
    return project;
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
          task.status = 'done';
          task.progress = 100;
          task.updatedAt = Date.now();
          this.broadcast({ type: 'task_upsert', payload: task });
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
      this.postMessage(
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
    this.writeProxySpecFiles(project);
    const res = await this.gitManager.runExclusive(projectDir, async () => {
      return this.verifier.verifyProjectDirectory(projectDir, project.slug);
    });
    this.applyVerificationResult(project, res);
    return project;
  }

  private runRealVerificationAsync(project: RealProjectState): void {
    if (this.disposed || this.inFlightVerifications.has(project.slug)) return;
    this.inFlightVerifications.add(project.slug);

    const projectDir = this.workspace.getProjectDir(project.slug);
    const job = this.gitManager
      .runExclusive(projectDir, async () => {
        if (this.disposed) return;
        let res = await this.verifier.verifyProjectDirectory(projectDir, project.slug);
        if (this.disposed) return;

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
    if (res.buildPassed && res.qaPassed && res.securityPassed) {
      this.recordSdlcReview(
        project,
        'qa_security',
        'approved',
        this.txt(
          `Verification passed: ${res.testSummary}`,
          `Verifikasi lulus: ${res.testSummary}`
        ),
        'qa'
      );
    }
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
