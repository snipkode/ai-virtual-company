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
| `postgres` (`mcp-servers/postgres/`) | 🆕 custom read-only | stdio / HTTP :4106 | `postgres_health`, `postgres_list_tables`, `postgres_describe_table`, `postgres_read_query`, `postgres_table_stats` |
| `flow` (`mcp-servers/flow/`) | 🆕 custom read-only (+actions opt-in) | stdio / HTTP :4107 | `flow_health`, `flow_list_projects`, `flow_project_status`, `flow_stage_timeline`, `flow_verify_project`, `flow_deploy_project` |
| `code-server` (`mcp-servers/code-server/`) | 🆕 custom | stdio / HTTP :4108 | `code_server_health`, `code_server_open_project`, `code_server_run_preview`, `code_server_stop_project`, `code_server_agent_activity` |
| `penpot` | ℹ️ environment | plugin Code Mode | sudah tersedia di environment ini, bukan stdio server |

## Run

Stdio (OpenCode / Claude Desktop / Cursor — sudah terdaftar di `opencode.json` & `.mcp.json`):

```bash
node mcp-servers/memory/server.mjs --stdio
node mcp-servers/gaming/server.mjs --stdio
node mcp-servers/sqlite/server.mjs --stdio
node mcp-servers/git/server.mjs --stdio
node mcp-servers/time/server.mjs --stdio
node mcp-servers/postgres/server.mjs --stdio
node mcp-servers/flow/server.mjs --stdio
node mcp-servers/code-server/server.mjs --stdio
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
- `postgres` read-only via `psql` lokal bila ada, fallback `docker exec $MCP_PG_CONTAINER psql` (default `penpot-penpot-postgres-1`). Semua query berjalan dalam `BEGIN TRANSACTION READ ONLY`; write/DDL/komentar/multi-statement ditolak validator. Konfigurasi koneksi lewat `MCP_PG_*` (container/database/user/password/host/port) — password tidak pernah dikembalikan ke hasil tool. **Reusable per project**: semua tool menerima argumen opsional `slug` (atau env `MCP_PG_PROJECT_SLUG`) untuk mengarahkan analisis ke DB project yang sedang dikerjakan — container `avc-<slug>-db` dengan kredensial dari spec compose project (`MCP_PG_PROJECT_DATABASE/USER/PASSWORD`, default `app`/`avc`/`avc_dev_password`). Bila container project belum berjalan, tool menjawab `running:false` dengan instruksi deploy; tanpa slug tetap memakai DB default.
- `flow` mengikuti alur pengembangan existing: membaca `GET /api/state` + `/api/agent/tasks` dari app server (`MCP_FLOW_BASE_URL`, default `http://127.0.0.1:4000`) dan memetakan per project — stage SDLC berurutan (board_approval → architecture → planning → implementation → code_review → qa_security → deployment), keputusan tiap gate, task Agent Code terikat slug, gate build/QA/security, git, dan status deployment. Tool aksi `flow_verify_project`/`flow_deploy_project` hanya aktif bila `MCP_FLOW_ALLOW_ACTIONS=true` (dan `MCP_FLOW_TOKEN` terisi untuk endpoint board).

Verify config:

```bash
opencode mcp list
```
