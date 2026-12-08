# Portable Docker MCP Connector (`mcp-docker-connector`)

A zero-dependency Node.js (`>=20`) **Model Context Protocol (MCP)** server designed to run directly on your **host server / VPS**, allowing the AI Virtual Company (whether running locally or inside Docker) to build, deploy, monitor, and stop client project containers portably without mounting `/var/run/docker.sock` inside the main web container.

## Exposed MCP Tools

- `docker_health`: Checks Docker Engine status & version.
- `docker_list_containers`: Lists all client containers (`avc-*`).
- `docker_deploy_project`: Syncs generated project files to `MCP_DOCKER_WORKSPACE/<slug>`, runs `docker build`, and starts `avc-<slug>` on the requested `hostPort`.
- `docker_stop_container`: Stops and removes an `avc-*` container.
- `docker_container_logs`: Tails recent logs from a deployed client container.

## 1. Run on Host Server (HTTP Bridge for AI Virtual Company)

```bash
cd mcp-docker-connector
MCP_DOCKER_PORT=4099 MCP_DOCKER_TOKEN=change-me-secret node server.mjs --http
```

Then configure AI Virtual Company `.env`:

```env
MCP_DOCKER_URL=http://host.docker.internal:4099
MCP_DOCKER_TOKEN=change-me-secret
DOCKER_PUBLIC_HOST=localhost
```

## 2. Run as Standard MCP Stdio Server (Claude Desktop / Antigravity / Cursor)

```json
{
  "mcpServers": {
    "docker-deployer": {
      "command": "node",
      "args": ["/path/to/mcp-docker-connector/server.mjs", "--stdio"],
      "env": {
        "MCP_DOCKER_WORKSPACE": "/path/to/deployed_projects"
      }
    }
  }
}
```
