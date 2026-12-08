import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentMessage,
  AgentRuntimeState,
  ApprovalRequest,
  CompanyDirective,
  CompanyKpis,
  FinancialSnapshot,
  RealProjectState,
  SimulationConfig,
  SupportTicket,
  WorkTask,
} from '../../shared/types.js';

export interface PersistedCompanyData {
  config: SimulationConfig;
  agents: AgentRuntimeState[];
  directives: CompanyDirective[];
  tasks: WorkTask[];
  messages: AgentMessage[];
  approvals: ApprovalRequest[];
  financials: FinancialSnapshot;
  tickets: SupportTicket[];
  kpis: CompanyKpis;
  projects?: RealProjectState[];
}

export class CompanyDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS company_state (
        id TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS event_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  public loadState(): PersistedCompanyData | null {
    const stmt = this.db.prepare(
      'SELECT payload_json FROM company_state WHERE id = ?'
    );
    const row = stmt.get('primary') as { payload_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload_json) as PersistedCompanyData;
    } catch {
      return null;
    }
  }

  public saveState(data: PersistedCompanyData): void {
    const stmt = this.db.prepare(`
      INSERT INTO company_state (id, payload_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    stmt.run('primary', JSON.stringify(data), Date.now());
  }

  public appendAudit(kind: string, summary: string): void {
    const stmt = this.db.prepare(
      'INSERT INTO event_audit (kind, summary, created_at) VALUES (?, ?, ?)'
    );
    stmt.run(kind, summary, Date.now());
  }

  public resetState(): void {
    this.db.exec('DELETE FROM company_state; DELETE FROM event_audit;');
  }

  public isReady(): boolean {
    try {
      const row = this.db.prepare('SELECT 1 AS ok').get() as
        | { ok: number }
        | undefined;
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  public close(): void {
    this.db.close();
  }
}
