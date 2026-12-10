#!/usr/bin/env node
// MCP Postgres Connector — read-only local/container PostgreSQL inspector.
// Zero dependencies: shells out (no shell) to a local `psql` when present,
// otherwise falls back to `docker exec <container> psql` for container DBs.
// Every query runs inside a single BEGIN TRANSACTION READ ONLY statement.
// Env: MCP_PG_CONTAINER (default penpot-penpot-postgres-1),
//      MCP_PG_DATABASE, MCP_PG_USER, MCP_PG_PASSWORD, MCP_PG_HOST, MCP_PG_PORT,
//      MCP_POSTGRES_PORT=4106, MCP_POSTGRES_TOKEN (optional Bearer for HTTP bridge)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

const execFileAsync = promisify(execFile);
const CONTAINER = (process.env.MCP_PG_CONTAINER || 'penpot-penpot-postgres-1').trim();
const DATABASE = (process.env.MCP_PG_DATABASE || 'penpot').trim();
const PGUSER = (process.env.MCP_PG_USER || 'penpot').trim();
const PGPASSWORD = process.env.MCP_PG_PASSWORD || '';
const PGHOST = (process.env.MCP_PG_HOST || '').trim();
const PGPORT = (process.env.MCP_PG_PORT || '').trim();
const HARD_MAX_ROWS = 1000;
const QUERY_TIMEOUT_MS = 15000;

let cachedMode = null; // 'local' | 'docker' | null (unresolved)

const TRANSIENT_EXIT = new Set(['ENOENT']);

async function probeBinary(bin, args) {
  try {
    await execFileAsync(bin, args, { timeout: 5000, maxBuffer: 1024 * 1024 });
    return true;
  } catch (err) {
    return !err || TRANSIENT_EXIT.has(err.code) ? false : true;
  }
}

async function resolveMode() {
  if (cachedMode) return cachedMode;
  // Prefer a host psql when it exists and a host is reachable / configured.
  if (await probeBinary('psql', ['--version'])) {
    cachedMode = 'local';
    return cachedMode;
  }
  cachedMode = 'docker';
  return cachedMode;
}

function basePsqlArgs() {
  const args = ['-v', 'ON_ERROR_STOP=1', '-AtqF', '\t'];
  if (PGHOST) args.push('-h', PGHOST);
  if (PGPORT) args.push('-p', PGPORT);
  if (PGUSER) args.push('-U', PGUSER);
  if (DATABASE) args.push('-d', DATABASE);
  return args;
}

function runPsql(mode, sql) {
  const args = [...basePsqlArgs(), '-c', sql];
  const env = { ...process.env };
  if (PGPASSWORD) env.PGPASSWORD = PGPASSWORD;
  if (mode === 'docker') {
    return execFileAsync('docker', ['exec', '-i', CONTAINER, 'psql', ...args], {
      timeout: QUERY_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      env,
    });
  }
  return execFileAsync('psql', args, {
    timeout: QUERY_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    env,
  });
}

async function query(sql) {
  const mode = await resolveMode();
  try {
    const { stdout } = await runPsql(mode, sql);
    return stdout;
  } catch (err) {
    if (mode === 'local' && err && err.code === 'ENOENT') {
      cachedMode = 'docker';
      const { stdout } = await runPsql('docker', sql);
      return stdout;
    }
    throw err;
  }
}

async function queryJson(sql) {
  const out = await query(`SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (${sql}) t;`);
  const line = out.split('\n').find((l) => l.trim().startsWith('['));
  return line ? JSON.parse(line) : [];
}

function validateReadQuery(rawSql) {
  const sql = String(rawSql || '').trim().replace(/;\s*$/, '').trim();
  if (!sql) return 'query is required.';
  if (sql.includes(';')) return 'Only a single statement is allowed.';
  if (sql.includes('--') || sql.includes('/*')) return 'SQL comments are not allowed.';
  const first = sql.match(/^([A-Za-z]+)\b/)?.[1]?.toUpperCase();
  if (first !== 'SELECT' && first !== 'WITH') {
    return 'Only SELECT queries are allowed (queries also run in a READ ONLY transaction).';
  }
  if (/\b(insert|update|delete|merge|drop|alter|create|replace|truncate|vacuum|attach|detach|grant|revoke|copy|call|do|lock|reindex|cluster|refresh|analyze)\b/i.test(sql)) {
    return 'Write/DDL keywords are not allowed in postgres_read_query.';
  }
  if (/\bpg_sleep\s*\(/i.test(sql) || /\bpg_read_file\s*\(/i.test(sql)) {
    return 'Dangerous functions are not allowed in postgres_read_query.';
  }
  return null;
}

function parseTupleOutput(out) {
  return out
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => l.split('\t'));
}

export const TOOLS = [
  {
    name: 'postgres_health',
    description: 'Check Postgres connector status: transport (local psql / docker exec), version, database, table count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'postgres_list_tables',
    description: 'List tables and views in the public schema (excluding system schemas).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'postgres_describe_table',
    description: 'Describe a table or view: columns, types, constraints, indexes, and estimated row count.',
    inputSchema: {
      type: 'object',
      properties: { table: { type: 'string' }, schema: { type: 'string' } },
      required: ['table'],
    },
  },
  {
    name: 'postgres_read_query',
    description:
      'Run a single read-only SELECT (or WITH ... SELECT) query. Writes, DDL, comments and multiple statements are rejected, and the query runs in a READ ONLY transaction. Results are capped at max_rows (default 100, hard max 1000).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        max_rows: { type: 'number' },
      },
      required: ['query'],
    },
  },
  {
    name: 'postgres_table_stats',
    description: 'Per-table row counts and approximate sizes (pg_stat_user_tables + pg_total_relation_size) for the public schema.',
    inputSchema: { type: 'object', properties: {} },
  },
];

export async function executeTool(name, args = {}) {
  try {
    switch (name) {
      case 'postgres_health': {
        const mode = await resolveMode();
        const rows = await queryJson('SELECT version() AS version, current_database() AS db, current_user AS "user"');
        const countRows = await queryJson(
          "SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'"
        );
        return {
          ok: true,
          service: 'mcp-postgres-connector',
          transport: mode === 'docker' ? `docker exec ${CONTAINER}` : 'local psql',
          readOnly: true,
          version: rows[0]?.version ?? null,
          database: rows[0]?.db ?? null,
          user: rows[0]?.user ?? null,
          tables: countRows[0]?.c ?? 0,
        };
      }
      case 'postgres_list_tables': {
        const items = await queryJson(
          "SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_type, table_name"
        );
        return {
          ok: true,
          count: items.length,
          tables: items.filter((i) => i.type === 'BASE TABLE').map((i) => i.name),
          views: items.filter((i) => i.type !== 'BASE TABLE').map((i) => i.name),
        };
      }
      case 'postgres_describe_table': {
        const table = String(args.table || '').trim();
        if (!table) return { ok: false, error: 'table is required.' };
        const schema = String(args.schema || 'public').replace(/[^A-Za-z0-9_]/g, '');
        const columns = await queryJson(
          `SELECT column_name AS name, data_type AS type, is_nullable AS nullable, column_default AS "default", ordinal_position AS position
           FROM information_schema.columns
           WHERE table_schema = '${schema}' AND table_name = '${table.replace(/'/g, "''")}'
           ORDER BY ordinal_position`
        );
        if (!columns.length) return { ok: false, error: `Table or view not found: ${schema}.${table}` };
        const meta = await queryJson(
          `SELECT c.relname AS name, c.reltuples::bigint AS estimated_rows, pg_total_relation_size(c.oid) AS total_bytes,
                  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_pretty
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = '${schema}' AND c.relname = '${table.replace(/'/g, "''")}'`
        );
        const indexes = await queryJson(
          `SELECT indexname AS name, indexdef AS definition FROM pg_indexes
           WHERE schemaname = '${schema}' AND tablename = '${table.replace(/'/g, "''")}' ORDER BY indexname`
        );
        return {
          ok: true,
          table,
          schema,
          columns,
          indexes,
          estimatedRows: meta[0]?.estimated_rows ?? null,
          totalSize: meta[0]?.total_pretty ?? null,
          totalBytes: meta[0]?.total_bytes != null ? String(meta[0].total_bytes) : null,
        };
      }
      case 'postgres_read_query': {
        const raw = String(args.query || '').trim().replace(/;\s*$/, '');
        const validationError = validateReadQuery(raw);
        if (validationError) return { ok: false, error: validationError };
        const requested = Number(args.max_rows ?? args.maxRows ?? args.limit ?? 100);
        const maxRows = Number.isFinite(requested)
          ? Math.min(HARD_MAX_ROWS, Math.max(1, Math.floor(requested)))
          : 100;
        const sql = `BEGIN TRANSACTION READ ONLY; SELECT * FROM (${raw}) AS _q LIMIT ${maxRows + 1};`;
        const out = await query(sql);
        const rowsRaw = parseTupleOutput(out).filter((r) => r[0] !== 'BEGIN');
        const truncated = rowsRaw.length > maxRows;
        const rows = truncated ? rowsRaw.slice(0, maxRows) : rowsRaw;
        return {
          ok: true,
          columns: rowsRaw[0]?.length ?? 0,
          rows,
          row_count: rows.length,
          truncated,
          max_rows: maxRows,
        };
      }
      case 'postgres_table_stats': {
        const rows = await queryJson(
          `SELECT relname AS table, n_live_tup::bigint AS live_rows, n_dead_tup::bigint AS dead_rows,
                  pg_total_relation_size(relid) AS total_bytes, pg_size_pretty(pg_total_relation_size(relid)) AS total_pretty,
                  last_analyze AS last_analyze
           FROM pg_stat_user_tables ORDER BY total_bytes DESC`
        );
        return {
          ok: true,
          count: rows.length,
          tables: rows.map((r) => ({ ...r, total_bytes: r.total_bytes != null ? String(r.total_bytes) : null })),
        };
      }
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    const detail = ((err?.stderr || '').toString() || err.message || String(err))
      .split('\n')
      .filter(Boolean)
      .slice(-3)
      .join(' ');
    return { ok: false, error: detail.slice(0, 400) };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-postgres-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-postgres-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4106,
    portEnv: 'MCP_POSTGRES_PORT',
    tokenEnv: 'MCP_POSTGRES_TOKEN',
  });
}
