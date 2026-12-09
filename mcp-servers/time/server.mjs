#!/usr/bin/env node
// MCP Time Connector — local time/timezone conversion (zero dependencies).
// Reads the host system timezone via Intl; no network, no third-party server.
// Env: MCP_TIME_PORT=4105, MCP_TIME_TOKEN (optional Bearer token for HTTP bridge),
//      TZ override is honored by Intl when set in the process environment.
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

export function localTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function assertValidTimeZone(timeZone) {
  // Throws RangeError for an unknown IANA zone.
  Intl.DateTimeFormat('en-US', { timeZone });
}

function partsInZone(instantMs, timeZone) {
  const parts = Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instantMs));
  const out = {};
  for (const p of parts) out[p.type] = p.value;
  return out;
}

// Offset (minutes, east of UTC) of `timeZone` at the given instant.
function offsetMinutesAt(instantMs, timeZone) {
  const p = partsInZone(instantMs, timeZone);
  const wallAsUtc = Date.UTC(
    Number(p.year), Number(p.month) - 1, Number(p.day),
    Number(p.hour), Number(p.minute), Number(p.second)
  );
  const truncatedInstant = Math.floor(instantMs / 1000) * 1000;
  return Math.round((wallAsUtc - truncatedInstant) / 60000);
}

function zoneAbbreviation(instantMs, timeZone) {
  try {
    const parts = Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short',
    }).formatToParts(new Date(instantMs));
    return parts.find((p) => p.type === 'timeZoneName')?.value || timeZone;
  } catch {
    return timeZone;
  }
}

function formatWallTime(instantMs, timeZone) {
  const p = partsInZone(instantMs, timeZone);
  return {
    dateTime: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`,
    abbreviation: zoneAbbreviation(instantMs, timeZone),
    offsetMinutes: offsetMinutesAt(instantMs, timeZone),
  };
}

function describeInstant(instantMs, timeZone) {
  const wall = formatWallTime(instantMs, timeZone);
  return {
    timeZone,
    dateTime: wall.dateTime,
    abbreviation: wall.abbreviation,
    utcOffsetMinutes: wall.offsetMinutes,
    iso: new Date(instantMs).toISOString(),
  };
}

const NAIVE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/;
const EXPLICIT_OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

// Interpret a naive "YYYY-MM-DD[ HH:mm[:ss]]" wall time in `timeZone`.
// Iterates twice so DST transitions resolve to the post-transition offset.
function wallTimeToInstantMs(wall, timeZone) {
  const guessUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, wall.ms);
  let instant = guessUtc - offsetMinutesAt(guessUtc, timeZone) * 60000;
  instant = guessUtc - offsetMinutesAt(instant, timeZone) * 60000;
  return instant;
}

function parseNaiveDateTime(value) {
  const m = NAIVE_RE.exec(String(value).trim());
  if (!m) return null;
  const wall = {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4] || 0),
    minute: Number(m[5] || 0),
    second: Number(m[6] || 0),
    ms: Number((m[7] || '0').padEnd(3, '0')),
  };
  // Reject overflowed components (e.g. month 13, Feb 30) instead of rolling over.
  const check = new Date(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, wall.ms));
  if (
    check.getUTCFullYear() !== wall.year || check.getUTCMonth() !== wall.month - 1 ||
    check.getUTCDate() !== wall.day || check.getUTCHours() !== wall.hour ||
    check.getUTCMinutes() !== wall.minute || check.getUTCSeconds() !== wall.second
  ) {
    return null;
  }
  return wall;
}

export const TOOLS = [
  {
    name: 'time_health',
    description: 'Check local time connector status: system timezone and current time.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'time_now',
    description:
      'Current date/time on this machine, optionally in another IANA timezone ' +
      '(defaults to the system local timezone). Returns wall time, abbreviation and UTC offset.',
    inputSchema: {
      type: 'object',
      properties: { timezone: { type: 'string' } },
    },
  },
  {
    name: 'time_convert',
    description:
      'Convert a date/time between timezones. `datetime` may be ISO with offset/Z (instant is fixed), ' +
      'or naive "YYYY-MM-DD HH:mm:ss" interpreted in `from_timezone` (default: system local). ' +
      '`to_timezone` defaults to the system local timezone. IANA names, e.g. "Asia/Jakarta", "America/New_York".',
    inputSchema: {
      type: 'object',
      properties: {
        datetime: { type: 'string' },
        from_timezone: { type: 'string' },
        to_timezone: { type: 'string' },
      },
      required: ['datetime'],
    },
  },
];

export async function executeTool(name, args = {}) {
  try {
    const local = localTimeZone();
    switch (name) {
      case 'time_health': {
        const now = Date.now();
        return {
          ok: true,
          service: 'mcp-time-connector',
          localTimezone: local,
          now: new Date(now).toISOString(),
          unixSeconds: Math.floor(now / 1000),
        };
      }
      case 'time_now': {
        const timeZone = String(args.timezone || local);
        assertValidTimeZone(timeZone);
        const now = Date.now();
        return {
          ok: true,
          unixSeconds: Math.floor(now / 1000),
          ...describeInstant(now, timeZone),
        };
      }
      case 'time_convert': {
        const raw = String(args.datetime || '').trim();
        if (!raw) return { ok: false, error: 'datetime is required.' };
        const fromTimeZone = String(args.from_timezone || local);
        const toTimeZone = String(args.to_timezone || local);
        assertValidTimeZone(fromTimeZone);
        assertValidTimeZone(toTimeZone);

        let instantMs;
        if (EXPLICIT_OFFSET_RE.test(raw)) {
          instantMs = Date.parse(raw);
          if (Number.isNaN(instantMs)) return { ok: false, error: `Invalid datetime: ${raw}` };
        } else {
          const wall = parseNaiveDateTime(raw);
          if (!wall) {
            return {
              ok: false,
              error: `Invalid naive datetime "${raw}". Use "YYYY-MM-DD HH:mm:ss" or ISO 8601 with offset/Z.`,
            };
          }
          instantMs = wallTimeToInstantMs(wall, fromTimeZone);
        }
        return {
          ok: true,
          from: describeInstant(instantMs, fromTimeZone),
          to: describeInstant(instantMs, toTimeZone),
          unixSeconds: Math.floor(instantMs / 1000),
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
  name: 'mcp-time-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-time-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4105,
    portEnv: 'MCP_TIME_PORT',
    tokenEnv: 'MCP_TIME_TOKEN',
  });
}
