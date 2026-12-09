#!/usr/bin/env node
// MCP SQLite Connector — read-only local SQLite inspector.
// Zero dependencies: uses the built-in node:sqlite module (Node >= 22.5).
// The database is opened read-only at the engine level; sqlite_read_query
// additionally accepts a single SELECT / WITH ... SELECT statement only.
// Env: MCP_SQLITE_DB (default ./data/virtual-company.db), MCP_SQLITE_PORT=4104,
//      MCP_SQLITE_TOKEN (optional Bearer token for the HTTP bridge)
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

// node:sqlite may print an ExperimentalWarning to stderr; keep stdout/stderr
// clean for the stdio transport by silencing warnings only during the import.
const _emitWarning = process.emitWarning;
process.emitWarning = () => {};
let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch (err) {
  process.emitWarning = _emitWarning;
  throw new Error(
    `node:sqlite is unavailable (${err instanceof Error ? err.message : String(err)}). ` +
      'This connector requires Node >= 22.5.'
  );
}
process.emitWarning = _emitWarning;

const DB_FILE = resolve(process.env.MCP_SQLITE_DB || './data/virtual-company.db');
const DEFAULT_MAX_ROWS = 100;
const HARD_MAX_ROWS = 1000;

let dbHandle = null;

function getDb() {
  if (dbHandle) return dbHandle;
  if (!existsSync(DB_FILE)) {
    throw new Error(`Database not found: ${DB_FILE} (set MCP_SQLITE_DB to an existing file)`);
  }
  // readOnly is camelCase in node:sqlite — a misspelled option is silently
  // ignored and would open the database read-write. Verified on Node 26.
  dbHandle = new DatabaseSync(DB_FILE, { readOnly: true, timeout: 5000 });
  try {
    dbHandle.exec('PRAGMA query_only = ON');
  } catch { /* defense in depth only; readOnly open already blocks writes */ }
  return dbHandle;
}

function serializeValue(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) {
    return { __blob_base64: Buffer.from(value).toString('base64') };
  }
  return value ?? null;
}

function serializeRow(row) {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, serializeValue(v)])
  );
}

function quoteIdentifier(name) {
  return `"${String(name).replaceAll('"', '""')}"`;
}

// Returns an error string, or null when the query is a single read-only SELECT.
function validateReadQuery(rawSql) {
  const sql = String(rawSql || '').trim().replace(/;\s*$/, '').trim();
  if (!sql) return 'query is required.';
  if (sql.includes(';')) return 'Only a single statement is allowed.';
  if (sql.includes('--') || sql.includes('/*')) return 'SQL comments are not allowed.';
  const first = sql.match(/^([A-Za-z]+)\b/)?.[1]?.toUpperCase();
  if (first !== 'SELECT' && first !== 'WITH') {
    return 'Only SELECT queries are allowed (the database is also opened read-only).';
  }
  if (/\b(insert|update|delete|drop|alter|create|replace|vacuum|attach|detach|pragma|reindex|analyze)\b/i.test(sql)) {
    return 'Write/DDL keywords are not allowed in sqlite_read_query.';
  }
  if (/\bload_extension\s*\(/i.test(sql)) return 'load_extension() is not allowed.';
  return null;
}

export const TOOLS = [
  {
    name: 'sqlite_health',
    description: 'Check SQLite connector status: database reachable, read-only mode, table count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sqlite_list_tables',
    description: 'List tables and views in the configured SQLite database (excluding sqlite_* internal tables).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sqlite_describe_table',
    description: 'Describe a table or view: columns (name, type, notnull, default, pk) and row count.',
    inputSchema: {
      type: 'object',
      properties: { table: { type: 'string' } },
      required: ['table'],
    },
  },
  {
    name: 'sqlite_read_query',
    description:
      'Run a single read-only SELECT (or WITH ... SELECT) query with optional bound params array. ' +
      'Writes, DDL, comments and multiple statements are rejected; the database is opened read-only. ' +
      'Results are capped at max_rows (default 100, hard max 1000).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        params: { type: 'array', items: {} },
        max_rows: { type: 'number' },
      },
      required: ['query'],
    },
  },
];

function listTables(db) {
  return db
    .prepare(
      "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') " +
        "AND name NOT LIKE 'sqlite_%' ORDER BY type, name"
    )
    .all()
    .map((r) => ({ name: String(r.name), type: String(r.type) }));
}

export async function executeTool(name, args = {}) {
  try {
    switch (name) {
      case 'sqlite_health': {
        const db = getDb();
        return {
          ok: true,
          service: 'mcp-sqlite-connector',
          db: basename(DB_FILE),
          readOnly: true,
          tables: listTables(db).length,
        };
      }
      case 'sqlite_list_tables': {
        const items = listTables(getDb());
        return {
          ok: true,
          count: items.length,
          tables: items.filter((i) => i.type === 'table').map((i) => i.name),
          views: items.filter((i) => i.type === 'view').map((i) => i.name),
        };
      }
      case 'sqlite_describe_table': {
        const table = String(args.table || '').trim();
        if (!table) return { ok: false, error: 'table is required.' };
        const db = getDb();
        const found = db
          .prepare(
            "SELECT name, type FROM sqlite_master WHERE name = ? AND type IN ('table', 'view')"
          )
          .get(table);
        if (!found) return { ok: false, error: `Table or view not found: ${table}` };
        const quoted = quoteIdentifier(table);
        const columns = db
          .prepare(`PRAGMA table_info(${quoted})`)
          .all()
          .map((c) => ({
            name: String(c.name),
            type: c.type ? String(c.type) : null,
            notnull: Boolean(c.notnull),
            default: c.dflt_value === null || c.dflt_value === undefined ? null : String(c.dflt_value),
            pk: Number(c.pk) > 0,
          }));
        let count = null;
        try {
          const row = db.prepare(`SELECT COUNT(*) AS c FROM ${quoted}`).get();
          count = serializeValue(row?.c);
        } catch { /* count is best-effort (e.g. view over missing table) */ }
        return { ok: true, table, type: String(found.type), columns, count };
      }
      case 'sqlite_read_query': {
        const sql = String(args.query || '').trim().replace(/;\s*$/, '').trim();
        const validationError = validateReadQuery(sql);
        if (validationError) return { ok: false, error: validationError };

        let params = [];
        if (args.params !== undefined) {
          if (!Array.isArray(args.params)) return { ok: false, error: 'params must be an array.' };
          for (let i = 0; i < args.params.length; i++) {
            const p = args.params[i];
            if (p === null || typeof p === 'string') params.push(p);
            else if (typeof p === 'boolean') params.push(p ? 1 : 0);
            else if (typeof p === 'number' && Number.isFinite(p)) params.push(p);
            else return { ok: false, error: `params[${i}] has unsupported type (use string, number, boolean or null).` };
          }
        }

        const requested = Number(args.max_rows ?? args.maxRows ?? args.limit ?? DEFAULT_MAX_ROWS);
        const maxRows = Number.isFinite(requested)
          ? Math.min(HARD_MAX_ROWS, Math.max(1, Math.floor(requested)))
          : DEFAULT_MAX_ROWS;

        const runCollect = (readBigInts) => {
          const stmt = getDb().prepare(sql);
          if (readBigInts && typeof stmt.setReadBigInts === 'function') {
            stmt.setReadBigInts(true);
          }
          const collected = [];
          let truncated = false;
          const collect = (row) => {
            if (collected.length >= maxRows) {
              truncated = true;
              return false;
            }
            collected.push(serializeRow(row));
            return true;
          };
          if (typeof stmt.iterate === 'function') {
            for (const row of stmt.iterate(...params)) {
              if (!collect(row)) break;
            }
          } else {
            for (const row of stmt.all(...params)) {
              if (!collect(row)) break;
            }
          }
          return { collected, truncated };
        };

        let result;
        try {
          result = runCollect(false);
        } catch (err) {
          // Integers beyond Number.MAX_SAFE_INTEGER throw by default; retry
          // reading them as BigInt (serializeValue turns them into strings,
          // so normal integers stay numbers in the common case).
          const msg = err instanceof Error ? err.message : '';
          if (!/too large.*JavaScript number/i.test(msg)) throw err;
          result = runCollect(true);
        }
        return {
          ok: true,
          rows: result.collected,
          row_count: result.collected.length,
          truncated: result.truncated,
          max_rows: maxRows,
        };
      }
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-sqlite-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-sqlite-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4104,
    portEnv: 'MCP_SQLITE_PORT',
    tokenEnv: 'MCP_SQLITE_TOKEN',
  });
}
