# MCP Servers — AI Virtual Company

Custom zero-dependency MCP connectors (Node ≥20, stdio + HTTP bridge),
plus registered public MCPs in [`../opencode.json`](../opencode.json).

## Inventory

| Server | Status | Transport | Tools |
|---|---|---|---|
| `docker` (`mcp-servers/docker/`) | ✅ existing (dipindah dari `mcp-docker-connector/`) | stdio / HTTP :4099 | `docker_health`, `docker_list_containers`, `docker_deploy_project`, `docker_stop_container`, `docker_container_logs` |
| `memory` (`mcp-servers/memory/`) | 🆕 baru | stdio / HTTP :4100 | `memory_remember`, `memory_recall`, `memory_forget`, `memory_health` |
| `gaming` (`mcp-servers/gaming/`) | 🆕 baru | stdio / HTTP :4101 | `gaming_award_xp`, `gaming_get_player`, `gaming_leaderboard`, `gaming_complete_quest`, `gaming_list_achievements` |
| `browser` (`mcp-servers/browser/`) | 🆕 baru | stdio / HTTP :4102 | `browser_fetch`, `browser_health` |
| `git` (`mcp-servers/git/`) | 🆕 baru | stdio / HTTP :4103 | `git_status`, `git_log`, `git_diff_stat`, `git_info`, `git_health`, `gh_auth_status`, `gh_repo_view`, `gh_pr_list`, `gh_issue_list` |
| `context7` | 🆕 remote | `https://mcp.context7.com/mcp` | docs lookup (React/Three/Express) |
| `sequential-thinking` | 🆕 npx | stdio | structured reasoning for planning agents |
| `filesystem` | 🆕 npx (scoped) | stdio | read/write only `workspace_outputs/`, `client/src/`, `server/src/` |
| `sqlite` (`mcp-servers/sqlite/`) | 🆕 custom read-only | stdio / HTTP :4104 | `sqlite_health`, `sqlite_list_tables`, `sqlite_describe_table`, `sqlite_read_query` |
| `time` (`mcp-servers/time/`) | 🆕 custom lokal | stdio / HTTP :4105 | `time_health`, `time_now`, `time_convert` |
| `penpot` | ℹ️ environment | plugin Code Mode | sudah tersedia di environment ini, bukan stdio server |

## Run

Stdio (OpenCode / Claude Desktop / Cursor — sudah terdaftar di `opencode.json` & `.mcp.json`):

```bash
node mcp-servers/memory/server.mjs --stdio
node mcp-servers/gaming/server.mjs --stdio
node mcp-servers/sqlite/server.mjs --stdio
node mcp-servers/git/server.mjs --stdio
node mcp-servers/time/server.mjs --stdio
```

HTTP bridge (seperti docker connector). Token opsional via env:

```bash
MCP_MEMORY_PORT=4100 MCP_MEMORY_TOKEN=secret node mcp-servers/memory/server.mjs --http
MCP_GAMING_PORT=4101  MCP_GAMING_TOKEN=secret  node mcp-servers/gaming/server.mjs --http
MCP_BROWSER_PORT=4102 MCP_BROWSER_TOKEN=secret node mcp-servers/browser/server.mjs --http
MCP_GIT_PORT=4103     MCP_GIT_TOKEN=secret     node mcp-servers/git/server.mjs --http
```

- `memory` stores JSONL at `MCP_MEMORY_FILE` (default `./data/mcp-memory.jsonl`).
- `gaming` stores state at `MCP_GAMING_FILE` (default `./data/mcp-gaming.json`).
  Level curve: XP to reach level L = `100*(L-1)^2`.
- `browser` blocks private/link-local/localhost hosts (SSRF guard, best-effort —
  jangan expose tanpa token di host publik).
- `git` is read-only and scoped to `MCP_GIT_WORKSPACE` (default `.` = repo root), menjalankan binary `git`/`gh` lokal yang sedang login (credential helper + keyring gh user) — token tidak pernah dikembalikan ke tool result. Slug opsional memilih subdir di dalam workspace.
- `time` membaca timezone sistem lokal via `Intl` (override lewat env `TZ` bila perlu) — zero dependencies, tanpa network/npx.
- `sqlite` membuka `MCP_SQLITE_DB` (default `./data/virtual-company.db`) **read-only** pakai `node:sqlite` bawaan Node ≥22.5 (zero dependencies, tanpa npx/third-party). Query write/DDL, komentar SQL, dan multi-statement ditolak; hasil dibatasi `max_rows` (default 100, maks 1000).

Verify config:

```bash
opencode mcp list
```
