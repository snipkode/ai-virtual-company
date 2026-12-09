# AI Virtual Company — Full Autopilot & 3D CCTV Surveillance System

A production-ready full-stack autonomous AI company simulation with a **3D Offline Office CCTV POV** built on **React 19, Three.js, TypeScript, Tailwind CSS, Express, WebSockets, and Node.js built-in SQLite (`node:sqlite`)**.

## Key Capabilities

- **3D CCTV Office Surveillance POV**
  - **4-Story HQ Tower**: Ground-floor operations plus furnished 2F (R&D Lab, Motion Studio, GPU Annex), 3F (Briefing Theater, War Room, Broadcast Studio) and 4F (VIP Penthouse, Wellness/Billiards, Sky Bistro), connected by a stacked switchback staircase and a panoramic glass elevator.
  - **5 Switchable CCTV Feeds**: Main Floor Overview (`CAM-01`), Executive Suite & Boardroom (`CAM-02`), Engineering Bullpen (`CAM-03`), Business/Marketing/Lounge (`CAM-04`), Data Center & Boardroom (`CAM-05`).
  - **Quad 2x2 Matrix View**: Monitor 4 security camera feeds simultaneously in real time; click any quadrant to maximize.
  - **PTZ Pan / Tilt / Zoom & Employee Auto-Track**: Orbit freely above ceiling mounts or lock onto any walking AI employee to follow them across departments.
  - **Vision Filters**: Standard RGB, IR Night Vision, High-Contrast Thermal, and toggleable CRT scanlines + `REC` telemetry HUD.
- **22 Interconnected AI Employees**
  - **Executive Management (7)**: AI CEO, AI COO, AI CTO, AI CFO, AI CMO, AI CHRO, AI CPO.
  - **Software Engineering (10)**: Software Architect, Frontend, Backend, Fullstack, UI/UX Designer, Database Engineer, DevOps Engineer, QA Engineer, Security Engineer, Code Reviewer.
  - **Business, Marketing & Support (5)**: Business Analyst, Project Manager, Digital Marketer, Customer Support, Financial & BI Analyst.
- **Autonomous Multi-Department Pipelines**
  - Board Directives automatically decompose into Product, Architecture, UX, Database, Backend, Frontend, Marketing, and Finance tasks.
  - Engineering deliverables progress through **Implementation → Code Review → QA & Security Audit → Board/Executive Approval Gate → DevOps Server Room Deployment**.
  - Agents physically walk along A* pathfinding routes between desks, the Glass Boardroom, the Data Center Server Room, and the Coffee Lounge.
- **Hybrid AI Brain (Local Ollama Q4 + Anthropic Claude API + OpenCode Zen + OpenAI + Offline Fallback)**
  - **Ollama Q4**: Local `http://localhost:11434/v1` (default `qwen2.5-coder:3b` Q4_K_M, auto-detects installed models via `/api/settings/llm/models`).
  - **Anthropic Claude API**: Native `/v1/messages` integration (`x-api-key` + `anthropic-version: 2023-06-01`). Set `CLAUDE_API_KEY=sk-ant-...` in `.env` or switch to **Claude API** in the UI modal.
  - **OpenCode Zen (OpenCode AI)**: OpenAI-compatible endpoint at `https://opencode.ai/zen/v1` (default `big-pickle`). Set `OPENCODE_API_KEY` in `.env` or pick **OpenCode AI** in the UI modal; also supports `qwen3-coder`, `glm-4.6`, `kimi-k2.5`, and more.
  - **OpenAI / OpenAI-compatible**: Set `LLM_API_KEY` plus any `LLM_BASE_URL` / `LLM_MODEL`.
  - **Docker CLI & Portable Host MCP Docker Connector** ([`mcp-servers/docker/`](mcp-servers/docker/README.md))
  - **MCP Suite** ([`opencode.json`](opencode.json) · [`mcp-servers/`](mcp-servers/README.md)): custom zero-dependency connectors — `memory` (persistent agent knowledge), `gaming` (XP/levels/achievements/quests), `browser` (SSRF-guarded web fetch), `git` (read-only project inspection) — plus `context7` (remote docs), `sequential-thinking`, scoped `filesystem`; `github`/`sqlite`/`time` registered but disabled.
  - **Cyberpunk Neon RPG HUD**: semi-gaming **RPG tab** in the right sidebar (level + XP bar, rank S/A/B, streak, active quests, achievement grid, agent leaderboard) derived live from simulation state (`client/src/gaming.ts`), with a compact `Lv` chip in the top bar and unlock toasts docked top-right — no floating overlay, so the CCTV camera dock and ghost controls never collide on tablet/small screens.
  - Every generated client project includes its own `Dockerfile`, `docker-compose.yml`, and `.dockerignore`.
  - Deploy client projects directly via host `docker` CLI or through the standalone `mcp-servers/docker` connector running on the host server (`MCP_DOCKER_URL`).

## Quick Start (Development)

```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend Dev UI: `http://localhost:5173`
- Backend API & WebSocket: `http://localhost:4000`

## Production Build & Run

```bash
npm run build
npm start
```

Or with Docker:

```bash
docker compose up --build -d
```

## Verification Commands

```bash
npm run typecheck
npm test
npm run build
```
