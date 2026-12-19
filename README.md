# @sekrd/mcp-server

[![sekrdcom/sekrd-mcp-ts MCP server](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts/badges/score.svg)](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts)

Sekrd is an MCP server that runs a security scan on a URL from Cursor, Claude Desktop, Claude Code, and other AI IDEs. It returns a score, a SHIP or BLOCK verdict, findings, and copy-paste fix prompts. The project homepage is [https://sekrd.com](https://sekrd.com). This listing is also on [Glama](https://glama.ai/mcp/servers/sekrdcom/sekrd-mcp-ts).

## Install

```bash
npx -y @sekrd/mcp-server
```

## Environment variables

| Variable | Required | Secret | Description |
| --- | --- | --- | --- |
| `SEKRD_API_KEY` | Yes, for scanning | Yes | Bearer token sent as `Authorization`. Scanning needs this key. With no key, `POST /scan/url` returns `turnstile_required`, and this process cannot complete the Turnstile challenge. Set a key from [sekrd.com/dashboard/settings](https://sekrd.com/dashboard/settings). Keys start with `sk_sekrd_`. The scan uses that account's quota (free signed-in scans: 5 per day, 90 per month). Pre-Launch Audit is $39 one-time; Continuous Pro is $24–$29/mo. See [sekrd.com/docs](https://sekrd.com/docs) and [sekrd.com/pricing](https://sekrd.com/pricing). |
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

## Tools

| Tool | Description |
| --- | --- |
| `scan_url` | Run a URL scan and wait until it finishes. Returns score, verdict (SHIP/BLOCK), findings, and fix prompts. Usually 1–2 minutes; a quick scan is about 45 seconds. Large or slow targets can take longer. Requires `SEKRD_API_KEY`. Starts a URL scan (`POST /scan/url`). Argument: `url` (string, required). |
| `get_scan` | Get results of a previous scan by its ID. Argument: `scan_id` (string, required). |
| `list_findings` | List findings that include copy-paste fix prompts for Cursor, Lovable, and Claude Code. Argument: `scan_id` (string, required). |

`scan_url` posts to `/scan/url`, then polls `GET /scans/{id}` every 3 seconds until the scan is `complete`, `failed`, or `error`.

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
```

`npm run build` compiles `src/index.ts` to `dist/index.js`. Point your MCP client at that file with Node, and pass `SEKRD_API_KEY` the same way as above. Replace `/absolute/path/to/sekrd-mcp-ts` with the directory you cloned.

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
