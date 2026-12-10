export type DepartmentId = 'executive' | 'engineering' | 'business' | 'compliance';

export type ZoneId =
  | 'executive_suite'
  | 'boardroom'
  | 'engineering_bullpen'
  | 'server_room'
  | 'business_hub'
  | 'lounge';

export type AgentActivityState =
  | 'idle'
  | 'walking'
  | 'working'
  | 'meeting'
  | 'reviewing'
  | 'deploying'
  | 'break';

export type TaskStatus =
  | 'backlog'
  | 'in_progress'
  | 'code_review'
  | 'qa_security'
  | 'pending_approval'
  | 'done'
  | 'rejected';

export type TaskPriority = 'critical' | 'high' | 'medium' | 'low';

export type TaskDomain =
  | 'strategy'
  | 'architecture'
  | 'frontend'
  | 'backend'
  | 'database'
  | 'devops'
  | 'security'
  | 'qa'
  | 'design'
  | 'marketing'
  | 'finance'
  | 'hr'
  | 'support'
  | 'product'
  | 'compliance';

export interface Vec2 {
  x: number;
  z: number;
}

export type AgentGender = 'male' | 'female';

export type HairStyleId =
  | 'exec_sweep'
  | 'short_crop'
  | 'curly_fade'
  | 'pompadour'
  | 'slick_back'
  | 'bob_cut'
  | 'high_ponytail'
  | 'sleek_bun'
  | 'wavy_long'
  | 'asym_bob';

export type OutfitStyleId =
  | 'executive_suit'
  | 'smart_blazer'
  | 'tech_hoodie'
  | 'creative_turtleneck'
  | 'tactical_vest';

export interface AgentAppearance {
  hairStyle: HairStyleId;
  outfitStyle: OutfitStyleId;
  facialHair?: 'none' | 'stubble' | 'goatee' | 'beard';
  glasses?: 'none' | 'round' | 'rectangular' | 'visor';
  eyeColor: string;
  lipColor: string;
  accessory?: 'none' | 'watch' | 'headset' | 'earrings' | 'scarf';
}

export interface AgentRoleBlueprint {
  id: string;
  name: string;
  title: string;
  gender: AgentGender;
  appearance: AgentAppearance;
  department: DepartmentId;
  reportsTo: string | null;
  zone: ZoneId;
  deskPos: Vec2;
  deskFacing: number;
  shirtColor: string;
  accentColor: string;
  hairColor: string;
  skinColor: string;
  responsibilities: string[];
  domains: TaskDomain[];
  hourlyCostUsd: number;
}

export type AgentLogKind =
  | 'movement'
  | 'work'
  | 'review'
  | 'qa'
  | 'security'
  | 'deploy'
  | 'llm'
  | 'comms';

export interface AgentWorkLogEntry {
  id: string;
  agentId: string;
  kind: AgentLogKind;
  message: string;
  timestamp: number;
}

export interface AgentRuntimeState extends AgentRoleBlueprint {
  position: Vec2;
  targetPosition: Vec2;
  path: Vec2[];
  rotationY: number;
  activity: AgentActivityState;
  statusNote: string;
  speechBubble: string | null;
  speechExpiresAt: number;
  currentTaskId: string | null;
  energy: number; // 0-100
  performanceScore: number; // 0-100
  tasksCompleted: number;
  tokensUsed: number;
  walkCyclePhase: number;
  logs?: AgentWorkLogEntry[];
}

export interface CompanyDirective {
  id: string;
  title: string;
  description: string;
  issuedBy: string;
  priority: TaskPriority;
  status: 'active' | 'completed';
  progressPct: number;
  budgetAllocatedUsd: number;
  budgetSpentUsd: number;
  createdAt: number;
  completedAt: number | null;
}

export interface DeliverableArtifact {
  id: string;
  taskId: string;
  authorId: string;
  kind: 'plan' | 'code' | 'review' | 'qa_report' | 'security_audit' | 'compliance_audit' | 'campaign' | 'financial_report' | 'hr_eval';
  title: string;
  content: string;
  createdAt: number;
}

export interface WorkTask {
  id: string;
  directiveId: string;
  title: string;
  description: string;
  domain: TaskDomain;
  priority: TaskPriority;
  status: TaskStatus;
  assigneeId: string;
  reviewerId: string | null;
  progress: number; // 0-100
  estimatedCostUsd: number;
  actualCostUsd: number;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  deliverables: DeliverableArtifact[];
}

export interface AgentMessage {
  id: string;
  fromAgentId: string;
  toAgentId: string | 'all';
  channel: 'executive' | 'engineering' | 'business' | 'compliance' | 'operations' | 'direct';
  content: string;
  taskId?: string;
  timestamp: number;
}

export interface MessagesPage {
  messages: AgentMessage[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ApprovalRequest {
  id: string;
  type: 'deployment' | 'budget' | 'strategy' | 'hiring';
  title: string;
  summary: string;
  requestedBy: string;
  relatedTaskId?: string;
  amountUsd?: number;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy: string | null;
  createdAt: number;
  decidedAt: number | null;
}

export interface FinancialSnapshot {
  cashBalanceUsd: number;
  monthlyRevenueUsd: number;
  monthlyBurnUsd: number;
  runwayMonths: number;
  totalComputeCostUsd: number;
  profitMarginPct: number;
  revenueHistory: Array<{ label: string; revenue: number; expense: number }>;
}

export interface SupportTicket {
  id: string;
  customerName: string;
  subject: string;
  severity: 'low' | 'medium' | 'high';
  status: 'open' | 'investigating' | 'resolved';
  assignedAgentId: string;
  createdAt: number;
}

export interface CompanyKpis {
  overallEfficiencyPct: number;
  sprintVelocity: number;
  deploymentSuccessRatePct: number;
  customerSatisfactionPct: number;
  marketingLeadsGenerated: number;
  activeWorkflowsCount: number;
  completedTasksCount: number;
}

export interface CctvCameraPreset {
  id: string;
  code: string;
  label: string;
  zone: ZoneId | 'overview';
  position: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
  fov: number;
}

export type LanguageCode = 'en' | 'id';

export type PortalRole = 'board_admin' | 'client_viewer';

export interface AuthStatusResponse {
  required: boolean;
  clientPortalEnabled: boolean;
  authenticated: boolean;
  role: PortalRole;
  allowedSlugs: string[] | null;
}

export type CurrencyCode = 'IDR' | 'USD';

export const USD_TO_IDR_RATE = 16_000;

export function formatMoneyValue(
  amountUsd: number,
  currency: CurrencyCode = 'IDR'
): string {
  if (currency === 'USD') {
    if (amountUsd > 0 && amountUsd < 100 && !Number.isInteger(amountUsd)) {
      return `$${amountUsd.toFixed(2)}`;
    }
    return `$${Math.round(amountUsd).toLocaleString('en-US')}`;
  }
  const idr = Math.round(amountUsd * USD_TO_IDR_RATE);
  return `Rp ${idr.toLocaleString('id-ID')}`;
}

export type LlmBrainMode =
  | 'ollama_q4'
  | 'claude_api'
  | 'opencode_ai'
  | 'live_llm'
  | 'offline_autopilot';

export interface LlmConfigStatus {
  configured: boolean;
  hasApiKey: boolean;
  providerUrl: string;
  model: string;
  mode: LlmBrainMode;
}

export interface SimulationConfig {
  paused: boolean;
  halted: boolean;
  speed: 1 | 2 | 4;
  autopilotEnabled: boolean;
  language: LanguageCode;
  currency: CurrencyCode;
  tickCount: number;
  simTimeIso: string;
}

export type ProjectTemplateType = 'landing_page' | 'fullstack_app' | 'none';

export interface ProjectGeneratedFile {
  filename: string;
  authorId: string;
  stage: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface ProjectLeadRecord {
  id: number;
  projectSlug: string;
  email: string;
  createdAt: number;
}

export interface ProjectDeploymentInfo {
  target: 'preview_only' | 'docker_cli' | 'mcp_docker';
  status: 'not_deployed' | 'deploying' | 'running' | 'stopped' | 'failed';
  containerName: string | null;
  imageTag: string | null;
  hostPort: number | null;
  liveUrl: string | null;
  domainUrl?: string | null;
  lastError: string | null;
  gitBranch?: string | null;
  gitCommitSha?: string | null;
  updatedAt: number | null;
}

export interface ProjectInvoiceRecord {
  id: string;
  projectSlug: string;
  projectTitle: string;
  amountUsd: number;
  currency: CurrencyCode;
  status: 'unpaid' | 'paid';
  provider: 'midtrans' | 'xendit' | 'stripe' | 'manual';
  paymentUrl: string;
  createdAt: number;
  paidAt: number | null;
}

export interface ProjectPullRequest {
  id: string;
  taskId: string;
  title: string;
  branch: string;
  baseBranch: string;
  commitSha: string | null;
  mergeCommitSha: string | null;
  authorId: string;
  reviewerId: string;
  status: 'open' | 'approved' | 'merged';
  diffSummary: string;
  filesChanged: number;
  createdAt: number;
  mergedAt: number | null;
}

export interface ProjectGitRepoInfo {
  initialized: boolean;
  repoPath: string;
  defaultBranch: string;
  currentBranch: string;
  latestCommitSha: string | null;
  remoteUrl?: string | null;
  lastPushedAt?: number | null;
  pullRequests: ProjectPullRequest[];
}

export type SdlcStageId =
  | 'board_approval'
  | 'architecture'
  | 'planning'
  | 'implementation'
  | 'code_review'
  | 'qa_security'
  | 'deployment';

export type SdlcDecision = 'pending' | 'approved' | 'rejected';

export interface SdlcReview {
  id: string;
  stage: SdlcStageId;
  title: string;
  reviewerAgentId: string;
  reviewerName: string;
  reviewerRole: 'board' | 'executive' | 'lead' | 'qa' | 'operations';
  decision: SdlcDecision;
  notes: string;
  decidedBy: string | null;
  decidedAt: number | null;
  createdAt: number;
}

export interface ProjectServiceSpec {
  name: string;
  kind: 'app' | 'database' | 'cache';
  image: string | null;
  status: 'planned' | 'running' | 'stopped' | 'failed';
  internalPort: number | null;
  hostPort: number | null;
  healthcheck: string | null;
}

export interface ProjectDatabaseSpec {
  engine: 'postgres';
  name: string;
  user: string;
  initFile: string;
}

export interface ProjectBuildStreamEvent {
  slug: string;
  stage: 'codegen' | 'verify' | 'git_pr' | 'docker_build' | 'docker_run';
  stream: 'stdout' | 'stderr' | 'info';
  line: string;
  timestamp: number;
}

export interface RealProjectState {
  id: string;
  directiveId: string;
  slug: string;
  title: string;
  template: 'landing_page' | 'digital_product' | 'fullstack_app';
  techStack?: 'nodejs' | 'python';
  codegenStatus?: 'generating' | 'ai_ready' | 'scaffold_ready' | 'halted';
  stage: 'planning' | 'design_copy' | 'building' | 'verifying' | 'pending_deploy' | 'live';
  generationSource?:
    | 'claude_api'
    | 'ollama_q4'
    | 'opencode_ai'
    | 'live_llm'
    | 'offline_scaffold';
  previewUrl: string;
  files: ProjectGeneratedFile[];
  leadsCaptured: number;
  buildPassed: boolean;
  qaPassed: boolean;
  securityPassed: boolean;
  testSummary: string | null;
  buildLogs?: string[];
  latestInvoice?: ProjectInvoiceRecord | null;
  gitRepo?: ProjectGitRepoInfo;
  deployment?: ProjectDeploymentInfo;
  sdlcStage?: SdlcStageId;
  reviews?: SdlcReview[];
  services?: ProjectServiceSpec[];
  database?: ProjectDatabaseSpec;
  deployedAt: number | null;
}

export interface CompanyStateSnapshot {
  config: SimulationConfig;
  llmStatus: LlmConfigStatus;
  agents: AgentRuntimeState[];
  directives: CompanyDirective[];
  tasks: WorkTask[];
  messages: AgentMessage[];
  approvals: ApprovalRequest[];
  financials: FinancialSnapshot;
  tickets: SupportTicket[];
  kpis: CompanyKpis;
  cameras: CctvCameraPreset[];
  projects: RealProjectState[];
}

export interface AgentTaskSummary {
  id: string;
  prompt: string;
  planAnalysis?: string;
  agent?: string;
  sessionId?: string;
  resumedFromTaskId?: string;
  slug: string | null;
  cwd: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  error: string | null;
  lineCount: number;
}

export type WsServerEvent =
  | { type: 'snapshot'; payload: CompanyStateSnapshot }
  | {
      type: 'tick';
      payload: {
        config: SimulationConfig;
        agents: Array<
          Pick<
            AgentRuntimeState,
            | 'id'
            | 'position'
            | 'targetPosition'
            | 'rotationY'
            | 'activity'
            | 'statusNote'
            | 'speechBubble'
            | 'speechExpiresAt'
            | 'currentTaskId'
            | 'energy'
            | 'performanceScore'
            | 'tasksCompleted'
            | 'tokensUsed'
            | 'walkCyclePhase'
          >
        >;
        kpis: CompanyKpis;
        financials: FinancialSnapshot;
      };
    }
  | { type: 'message'; payload: AgentMessage }
  | { type: 'task_upsert'; payload: WorkTask }
  | { type: 'directive_upsert'; payload: CompanyDirective }
  | { type: 'approval_upsert'; payload: ApprovalRequest }
  | { type: 'ticket_upsert'; payload: SupportTicket }
  | { type: 'project_upsert'; payload: RealProjectState }
  | { type: 'project_build_log'; payload: ProjectBuildStreamEvent }
  | { type: 'agent_log'; payload: AgentWorkLogEntry }
  | { type: 'llm_status'; payload: LlmConfigStatus }
  | { type: 'agent_task_upsert'; payload: AgentTaskSummary };
