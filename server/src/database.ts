import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentMessage,
  AgentTaskSummary,
  AgentRuntimeState,
  ApprovalRequest,
  CompanyDirective,
  CompanyKpis,
  CurrencyCode,
  FinancialSnapshot,
  LlmBrainMode,
  ProjectInvoiceRecord,
  ProjectLeadRecord,
  RealProjectState,
  SimulationConfig,
  SupportTicket,
  WorkTask,
} from '../../shared/types.js';

export interface PersistedLlmSettings {
  mode: LlmBrainMode;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface PersistedAgentTask extends AgentTaskSummary {
  cwd: string;
  lines: Array<{ stream: 'stdout' | 'stderr'; text: string; data?: unknown; at: number }>;
  payload: string;
}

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
      CREATE TABLE IF NOT EXISTS project_leads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_slug TEXT NOT NULL,
        email TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_leads_slug ON project_leads(project_slug);
      CREATE TABLE IF NOT EXISTS llm_settings (
        id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL,
        api_key TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_invoices (
        id TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        project_title TEXT NOT NULL,
        amount_usd REAL NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL,
        provider TEXT NOT NULL,
        payment_url TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        paid_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_invoices_slug ON project_invoices(project_slug);
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        slug TEXT,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_slug ON agent_tasks(slug);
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

  public insertProjectLead(projectSlug: string, email: string): ProjectLeadRecord {
    const createdAt = Date.now();
    const stmt = this.db.prepare(
      'INSERT INTO project_leads (project_slug, email, created_at) VALUES (?, ?, ?)'
    );
    const res = stmt.run(projectSlug, email, createdAt);
    return {
      id: Number(res.lastInsertRowid),
      projectSlug,
      email,
      createdAt,
    };
  }

  public listProjectLeads(projectSlug: string): ProjectLeadRecord[] {
    const stmt = this.db.prepare(
      'SELECT id, project_slug AS projectSlug, email, created_at AS createdAt FROM project_leads WHERE project_slug = ? ORDER BY id DESC LIMIT 100'
    );
    return stmt.all(projectSlug) as unknown as ProjectLeadRecord[];
  }

  public saveLlmSettings(settings: PersistedLlmSettings): void {
    const stmt = this.db.prepare(`
      INSERT INTO llm_settings (id, mode, base_url, model, api_key, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        mode = excluded.mode,
        base_url = excluded.base_url,
        model = excluded.model,
        api_key = excluded.api_key,
        updated_at = excluded.updated_at
    `);
    stmt.run(
      'default',
      settings.mode,
      settings.baseUrl,
      settings.model,
      settings.apiKey,
      Date.now()
    );
  }

  public loadLlmSettings(): PersistedLlmSettings | null {
    const stmt = this.db.prepare(
      'SELECT mode, base_url AS baseUrl, model, api_key AS apiKey FROM llm_settings WHERE id = ?'
    );
    const row = stmt.get('default') as PersistedLlmSettings | undefined;
    return row ?? null;
  }

  public insertProjectInvoice(record: ProjectInvoiceRecord): void {
    const stmt = this.db.prepare(`
      INSERT INTO project_invoices (
        id, project_slug, project_title, amount_usd, currency, status, provider, payment_url, created_at, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      record.id,
      record.projectSlug,
      record.projectTitle,
      record.amountUsd,
      record.currency,
      record.status,
      record.provider,
      record.paymentUrl,
      record.createdAt,
      record.paidAt
    );
  }

  public getProjectInvoice(invoiceId: string): ProjectInvoiceRecord | null {
    const stmt = this.db.prepare(`
      SELECT id, project_slug AS projectSlug, project_title AS projectTitle,
             amount_usd AS amountUsd, currency, status, provider,
             payment_url AS paymentUrl, created_at AS createdAt, paid_at AS paidAt
      FROM project_invoices WHERE id = ?
    `);
    return (stmt.get(invoiceId) as ProjectInvoiceRecord | undefined) ?? null;
  }

  public markInvoicePaid(invoiceId: string): ProjectInvoiceRecord | null {
    const existing = this.getProjectInvoice(invoiceId);
    if (!existing) return null;
    if (existing.status === 'paid') return existing;
    const paidAt = Date.now();
    this.db
      .prepare('UPDATE project_invoices SET status = ?, paid_at = ? WHERE id = ?')
      .run('paid', paidAt, invoiceId);
    return { ...existing, status: 'paid', paidAt };
  }

  public resetState(): void {
    this.db.exec('DELETE FROM company_state; DELETE FROM event_audit; DELETE FROM project_leads; DELETE FROM project_invoices; DELETE FROM agent_tasks;');
  }

  public upsertAgentTask(task: PersistedAgentTask): void {
    const stmt = this.db.prepare(`
      INSERT INTO agent_tasks (id, slug, status, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        status = excluded.status,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(task.id, task.slug ?? null, task.status, JSON.stringify(task), Date.now());
  }

  public loadAgentTasks(limit = 100): PersistedAgentTask[] {
    const stmt = this.db.prepare(
      'SELECT payload_json FROM agent_tasks ORDER BY updated_at DESC LIMIT ?'
    );
    const rows = stmt.all(Math.max(1, Math.floor(limit))) as Array<{ payload_json: string }>;
    const out: PersistedAgentTask[] = [];
    for (const row of rows) {
      try {
        out.push(JSON.parse(row.payload_json) as PersistedAgentTask);
      } catch { /* skip corrupt row */ }
    }
    return out;
  }

  public clearAgentTasks(): void {
    this.db.exec('DELETE FROM agent_tasks;');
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
