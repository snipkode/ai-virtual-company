#!/usr/bin/env node
// MCP Browser Connector — lightweight web fetch + readable-text extraction.
// Zero-dependency (global fetch). SSRF guard blocks private/link-local hosts.
// NOTE: hostname checks happen before fetch; DNS-rebinding protection is
// best-effort. Do not expose this connector unauthenticated on public hosts.
// Env: MCP_BROWSER_PORT=4102
import { createMcpHandler, isMainEntry, serveMcpServer } from '../_shared.mjs';

export function isBlockedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal') return true;
  if (h === '::1' || h === '[::1]') return true;
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

export function htmlToText(html, maxChars = 8000) {
  const noScript = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const title = (noScript.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const text = noScript
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return {
    title: title.replace(/\s+/g, ' ').trim().slice(0, 300),
    text: text.slice(0, Math.max(500, Math.min(50000, maxChars))),
    truncated: text.length > maxChars,
  };
}

export const TOOLS = [
  {
    name: 'browser_fetch',
    description: 'Fetch a public http(s) URL and return title + readable text (scripts/styles stripped). Private/local hosts are blocked.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        maxChars: { type: 'number' },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_health',
    description: 'Check browser connector status.',
    inputSchema: { type: 'object', properties: {} },
  },
];

export async function executeTool(name, args = {}) {
  switch (name) {
    case 'browser_health':
      return { ok: true, service: 'mcp-browser-connector', ssrfGuard: true };
    case 'browser_fetch': {
      let url;
      try {
        url = new URL(String(args.url || ''));
      } catch {
        return { ok: false, error: 'Invalid url.' };
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { ok: false, error: 'Only http(s) URLs are allowed.' };
      }
      if (url.username || url.password) return { ok: false, error: 'URLs with credentials are not allowed.' };
      if (isBlockedHost(url.hostname)) {
        return { ok: false, error: `Blocked host (SSRF guard): ${url.hostname}` };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(url.toString(), {
          signal: controller.signal,
          redirect: 'follow',
          headers: { 'User-Agent': 'ai-virtual-company-mcp-browser/1.0', Accept: 'text/html,application/xhtml+xml,text/plain' },
        });
        const body = await res.text();
        const isHtml = (res.headers.get('content-type') || '').includes('html');
        const parsed = isHtml
          ? htmlToText(body, Number(args.maxChars || 8000))
          : { title: '', text: body.replace(/\s+/g, ' ').slice(0, Number(args.maxChars || 8000)), truncated: body.length > Number(args.maxChars || 8000) };
        return { ok: res.ok, status: res.status, finalUrl: res.url, ...parsed };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      } finally {
        clearTimeout(timer);
      }
    }
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export const { handleJsonRpc } = createMcpHandler({
  name: 'mcp-browser-connector',
  tools: TOOLS,
  executeTool,
});

if (isMainEntry(import.meta.url)) {
  serveMcpServer({
    name: 'mcp-browser-connector',
    tools: TOOLS,
    executeTool,
    defaultPort: 4102,
    portEnv: 'MCP_BROWSER_PORT',
    tokenEnv: 'MCP_BROWSER_TOKEN',
  });
}
