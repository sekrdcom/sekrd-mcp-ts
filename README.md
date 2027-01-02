# @sekrd/mcp-server

[![sekrdcom/sekrd-mcp-ts MCP server](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts/badges/score.svg)](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts)

Sekrd is an MCP server that runs a security scan on a URL from Cursor, Claude Desktop, Claude Code, and other AI IDEs. It returns a score, a SHIP or BLOCK verdict, findings, and copy-paste fix prompts. Run it locally with `npx @sekrd/mcp-server`, or connect by URL to the remote Streamable HTTP endpoint at `https://api.sekrd.com/mcp`. The project homepage is [https://sekrd.com](https://sekrd.com). This listing is also on [Glama](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts).

## Install

```bash
npx -y @sekrd/mcp-server
```

## Environment variables

| Variable | Required | Secret | Description |
| --- | --- | --- | --- |
| `SEKRD_API_KEY` | Yes, for scanning and listing scans | Yes | Bearer token sent as `Authorization`. Scanning needs this key. With no key, `POST /scan/url` returns `turnstile_required`, and this process cannot complete the Turnstile challenge. `GET /scans` (`list_scans`) returns 401 without a key. Set a key from [sekrd.com/dashboard/settings](https://sekrd.com/dashboard/settings). Keys start with `sk_sekrd_`. The scan uses that account's quota (free signed-in scans: 5 per day, 90 per month). Pre-Launch Audit is $39 one-time; Continuous Pro is $24–$29/mo. See [sekrd.com/docs](https://sekrd.com/docs) and [sekrd.com/pricing](https://sekrd.com/pricing). |
| `SEKRD_API_BASE` | No | No | API base URL. Defaults to `https://api.sekrd.com/api/v1`. Set this only to point the server at another Sekrd API. |

```bash
SEKRD_API_KEY=your_key npx -y @sekrd/mcp-server
```

## Setup

### Cursor

Add to `.cursor/mcp.json` (or use the repo-root [`.mcp.json`](.mcp.json)):

```json
{
  "mcpServers": {
    "sekrd": {
      "command": "npx",
      "args": ["-y", "@sekrd/mcp-server"],
      "env": {
        "SEKRD_API_KEY": "your_key_here"
      }
    }
  }
}
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "sekrd": {
      "command": "npx",
      "args": ["-y", "@sekrd/mcp-server"],
      "env": {
        "SEKRD_API_KEY": "your_key_here"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add sekrd -e SEKRD_API_KEY=your_key -- npx -y @sekrd/mcp-server
```

## Connect by URL (Remote MCP)

Connect to Sekrd's hosted Streamable HTTP MCP server at `https://api.sekrd.com/mcp`. Send your API key as `Authorization: Bearer <your-sekrd-api-key>`. Get a key at [sekrd.com/dashboard/settings](https://sekrd.com/dashboard/settings).

### Claude (claude.ai / Desktop / mobile)

Settings → Connectors → Add custom connector → URL `https://api.sekrd.com/mcp`, header `Authorization: Bearer <your-sekrd-api-key>`.

### Cursor / Claude Code

```json
{
  "mcpServers": {
    "sekrd": {
      "type": "http",
      "url": "https://api.sekrd.com/mcp",
      "headers": {
        "Authorization": "Bearer <your-sekrd-api-key>"
      }
    }
  }
}
```

Cursor reads this from `.cursor/mcp.json`. Claude Code reads it from `.mcp.json` and needs `"type": "http"` on a URL entry.

## Tools

| Tool | Description |
| --- | --- |
| `scan_url` | Start a URL security scan and wait until status is `complete`, `failed`, or `error`, then return the full scan record (`scan_id`, url, status, score, verdict SHIP or BLOCK, summary, and all findings). Use this to scan a deployed app now. To re-read an existing scan, use `get_scan`; for findings with fix prompts, use `list_findings`; if you lost the `scan_id`, use `list_scans`. Polls every 3 seconds while the scan is still running. Usually 1–2 minutes; a quick scan is about 45 seconds. Large or slow targets can take longer. Requires `SEKRD_API_KEY`. Starts a URL scan (`POST /scan/url`), not a deep scan. Argument: `url` (string, required). |
| `get_scan` | Fetch the full scan record for one `scan_id`, including status, score, verdict, summary, and all findings (with or without fix prompts). Use this when you already have a `scan_id`. Does not start a scan (`scan_url`) and does not list only fix-prompt findings (`list_findings`). If you lost the ID, use `list_scans`. Does not wait: if the scan is still running, returns the current record (for example status `queued` or `scanning`). Sends `SEKRD_API_KEY` when set; the owner key is needed for the API to include findings. Argument: `scan_id` (string, required) — from `scan_url` or `list_scans`. |
| `list_findings` | List findings from **one** scan that include copy-paste fix prompts for Cursor, Lovable, and Claude Code. Scope is a single `scan_id`, not every scan on the account. For score, verdict, status, and findings without fix prompts, use `get_scan`. If you lost the ID, use `list_scans`. Does not wait: if the scan is still running, findings may be missing and the result may be an empty array. Sends `SEKRD_API_KEY` when set. Argument: `scan_id` (string, required) — from `scan_url` or `list_scans`. |
| `list_scans` | List recent scans for the authenticated account. Use this to recover a `scan_id` when you lost it, or to see recent scans of the account's apps. Returns scan summaries (`scan_id`, `url`, `scan_type`, `score`, `grade`, `launch_verdict`, `status`, `summary`, `duration_ms`, `started_at`, `completed_at`) and omits `user_id`. Does not return findings. Calls `GET /scans`. Requires `SEKRD_API_KEY` (`GET /scans` returns 401 without it). Optional arguments: `limit` (integer, default 10, clamped to 1–50) and `url` (substring filter, applied client-side). |

`scan_url` posts to `/scan/url`, then polls `GET /scans/{id}` every 3 seconds until the scan is `complete`, `failed`, or `error`. If it does not finish in time, it returns `{ "error": "Scan timed out", "scan_id": "..." }`. `get_scan` and `list_findings` read `GET /scans/{id}` once and do not poll. `list_scans` reads `GET /scans`.

## Example

```
You: Scan https://my-app.vercel.app for security issues

Sekrd: Score 34/100 — BLOCK
3 critical, 5 high, 2 medium findings

1. [CRITICAL] Stripe live secret key exposed in client bundle
   Fix: Move 'sk_live_...' to .env file and use NEXT_PUBLIC_ prefix only for public keys

2. [HIGH] Known CVE in lodash@4.17.20
   Fix: Upgrade lodash to a patched release
```

A URL-only scan cannot see RLS policy SQL such as `USING (true)`. Connecting Supabase or Firebase is a deep-scan feature. `scan_url` starts a URL scan.

## Install from source

Use this when you want to run a local checkout instead of the published package.

```bash
git clone https://github.com/sekrdcom/sekrd-mcp-ts.git
cd sekrd-mcp-ts
npm install
npm run build
npm test
```

`npm run build` compiles `src/index.ts` to `dist/index.js`. `npm test` builds, then runs the MCP tool tests against a local mock API. Point your MCP client at that file with Node, and pass `SEKRD_API_KEY` the same way as above. Replace `/absolute/path/to/sekrd-mcp-ts` with the directory you cloned.

```bash
claude mcp add sekrd -e SEKRD_API_KEY=your_key -- node /absolute/path/to/sekrd-mcp-ts/dist/index.js
```

```json
{
  "mcpServers": {
    "sekrd": {
      "command": "node",
      "args": ["/absolute/path/to/sekrd-mcp-ts/dist/index.js"],
      "env": {
        "SEKRD_API_KEY": "your_key_here"
      }
    }
  }
}
```

## License

MIT. See [LICENSE](LICENSE).
