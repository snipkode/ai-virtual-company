import 'dotenv/config';
import type { LlmBrainMode } from '../../shared/types.js';
import { createVirtualCompanyServer } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? './data/virtual-company.db';
const TICK_MS = Number(process.env.SIM_TICK_MS ?? 250);
const REQUIRE_APPROVAL =
  (process.env.REQUIRE_HUMAN_BOARD_APPROVAL ?? 'true').toLowerCase() !== 'false';
const DEV_AUTOPILOT =
  (process.env.SIM_DEV_AUTOPILOT ?? 'false').toLowerCase() === 'true';

const claudeKey =
  process.env.CLAUDE_API_KEY?.trim() ||
  process.env.ANTHROPIC_API_KEY?.trim() ||
  process.env.ANTHROPIC_AUTH_TOKEN?.trim() ||
  '';
const opencodeKey =
  process.env.OPENCODE_API_KEY?.trim() ||
  process.env.OPENCODE_ZEN_API_KEY?.trim() ||
  '';
const genericKey = process.env.LLM_API_KEY?.trim() || '';

const explicitMode = process.env.LLM_MODE?.trim() as LlmBrainMode | undefined;
const resolvedMode: LlmBrainMode =
  explicitMode ||
  (claudeKey || genericKey.startsWith('sk-ant-')
    ? 'claude_api'
    : opencodeKey
      ? 'opencode_ai'
      : genericKey
        ? 'live_llm'
        : 'ollama_q4');

const resolvedApiKey =
  resolvedMode === 'claude_api'
    ? claudeKey || genericKey
    : resolvedMode === 'opencode_ai'
      ? opencodeKey || genericKey
      : claudeKey || opencodeKey || genericKey;

const resolvedBaseUrl =
  process.env.LLM_BASE_URL?.trim() ||
  (resolvedMode === 'claude_api'
    ? process.env.CLAUDE_BASE_URL?.trim() ||
      process.env.ANTHROPIC_BASE_URL?.trim() ||
      'https://api.anthropic.com/v1'
    : resolvedMode === 'opencode_ai'
      ? process.env.OPENCODE_BASE_URL?.trim() || 'https://opencode.ai/zen/v1'
      : undefined);

const resolvedModel =
  process.env.LLM_MODEL?.trim() ||
  (resolvedMode === 'claude_api'
    ? process.env.CLAUDE_MODEL?.trim() || 'claude-sonnet-4-20250514'
    : resolvedMode === 'opencode_ai'
      ? process.env.OPENCODE_MODEL?.trim() || 'big-pickle'
      : undefined);

const server = createVirtualCompanyServer({
  dbPath: DB_PATH,
  tickMs: TICK_MS,
  requireHumanBoardApproval: REQUIRE_APPROVAL,
  defaultAutopilot: DEV_AUTOPILOT,
  llmMode: resolvedMode,
  llmApiKey: resolvedApiKey,
  llmBaseUrl: resolvedBaseUrl,
  llmModel: resolvedModel,
  corsOrigin: process.env.CORS_ORIGIN,
  workspaceDir: process.env.WORKSPACE_DIR,
  mcpDockerUrl: process.env.MCP_DOCKER_URL,
  mcpDockerToken: process.env.MCP_DOCKER_TOKEN,
  dockerPublicHost: process.env.DOCKER_PUBLIC_HOST,
  boardAuthToken: process.env.AVC_BOARD_TOKEN,
  clientPortalToken: process.env.AVC_CLIENT_TOKEN,
  clientAllowedSlugs: process.env.AVC_CLIENT_PROJECTS
    ? process.env.AVC_CLIENT_PROJECTS.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined,
  proxyBaseDomain: process.env.AVC_PROXY_DOMAIN,
  billingWebhookSecret: process.env.AVC_WEBHOOK_SECRET,
  agentRunnerEnabled:
    process.env.AGENT_RUNNER_ENABLED === undefined
      ? undefined
      : process.env.AGENT_RUNNER_ENABLED.trim().toLowerCase() !== 'false',
  agentBinary: process.env.OPENCODE_BIN?.trim() || undefined,
  agentWorkspaceRoot: process.env.AGENT_WORKSPACE_ROOT?.trim() || undefined,
  agentModel: process.env.AGENT_MODEL?.trim() || undefined,
  agentName: process.env.AGENT_NAME?.trim() || undefined,
  agentAutoApprove: process.env.AGENT_AUTO_APPROVE?.trim().toLowerCase() === 'true',
  agentStandalone: process.env.AGENT_STANDALONE?.trim().toLowerCase() === 'true',
  agentTimeoutMs: process.env.AGENT_TASK_TIMEOUT_MS
    ? Number(process.env.AGENT_TASK_TIMEOUT_MS)
    : undefined,
  agentMaxConcurrent: process.env.AGENT_MAX_CONCURRENT
    ? Number(process.env.AGENT_MAX_CONCURRENT)
    : undefined,
});

server.httpServer.listen(PORT, () => {
  const status = server.brain.getStatus();
  console.log(
    `[AI-VIRTUAL-COMPANY] Server listening on http://localhost:${PORT} (mode: ${status.mode}, model: ${status.model})`
  );
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[AI-VIRTUAL-COMPANY] Flushing state & shutting down gracefully...');
  await server.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
