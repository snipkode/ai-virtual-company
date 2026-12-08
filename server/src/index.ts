import 'dotenv/config';
import type { LlmBrainMode } from '../../shared/types.js';
import { createVirtualCompanyServer } from './app.js';

const PORT = Number(process.env.PORT ?? 4000);
const DB_PATH = process.env.DB_PATH ?? './data/virtual-company.db';
const TICK_MS = Number(process.env.SIM_TICK_MS ?? 250);
const REQUIRE_APPROVAL =
  (process.env.REQUIRE_HUMAN_BOARD_APPROVAL ?? 'true').toLowerCase() !== 'false';
const LLM_MODE = (process.env.LLM_MODE as LlmBrainMode | undefined) ?? 'ollama_q4';

const server = createVirtualCompanyServer({
  dbPath: DB_PATH,
  tickMs: TICK_MS,
  requireHumanBoardApproval: REQUIRE_APPROVAL,
  llmMode: LLM_MODE,
  llmApiKey: process.env.LLM_API_KEY,
  llmBaseUrl: process.env.LLM_BASE_URL,
  llmModel: process.env.LLM_MODEL,
});

server.httpServer.listen(PORT, () => {
  console.log(
    `[AI-VIRTUAL-COMPANY] Server listening on http://localhost:${PORT} (LLM mode: ${server.brain.getStatus().mode})`
  );
  server.startLoop();
});

const shutdown = async () => {
  console.log('\n[AI-VIRTUAL-COMPANY] Shutting down gracefully...');
  await server.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
