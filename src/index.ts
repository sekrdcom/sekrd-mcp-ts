#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const DEFAULT_API_BASE = "https://api.sekrd.com/api/v1";
const POLL_INTERVAL = 3000;
const MAX_POLLS = 40;

function apiBase(): string {
  const configured = process.env.SEKRD_API_BASE?.trim();
  if (!configured) return DEFAULT_API_BASE;
  return configured.replace(/\/+$/, "");
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const key = process.env.SEKRD_API_KEY;
  if (key) h["Authorization"] = `Bearer ${key}`;
  return h;
}

async function scanUrl(url: string): Promise<object> {
  const res = await fetch(`${apiBase()}/scan/url`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    return { error: err.error || `HTTP ${res.status}` };
  }
  const data = await res.json();
  const scanId = data.scan_id;

  for (let i = 0; i < MAX_POLLS; i++) {
    const poll = await fetch(`${apiBase()}/scans/${scanId}`, { headers: headers() });
    if (!poll.ok) return { error: `Poll failed: HTTP ${poll.status}` };
    const scan = await poll.json();
    if (["complete", "failed", "error"].includes(scan.status)) return scan;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL));
  }
  return { error: "Scan timed out", scan_id: scanId };
}

async function getScan(scanId: string): Promise<object> {
  const res = await fetch(`${apiBase()}/scans/${scanId}`, { headers: headers() });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  return res.json();
}

async function listFindings(scanId: string): Promise<object> {
  const res = await fetch(`${apiBase()}/scans/${scanId}`, { headers: headers() });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const scan = await res.json();
  const findings = (scan.findings || []).filter(
    (f: { fix_prompts?: object }) => f.fix_prompts && Object.keys(f.fix_prompts).length > 0
  );
  return findings;
}

const server = new Server(
  { name: "sekrd", version: "0.1.3" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "scan_url",
      description:
        "Run a URL scan and wait until it finishes. Returns score, verdict (SHIP/BLOCK), findings, and fix prompts. Usually 1–2 minutes. Requires SEKRD_API_KEY.",
      inputSchema: {
        type: "object" as const,
        properties: {
          url: { type: "string", description: "URL to scan (e.g. https://myapp.vercel.app)" },
        },
        required: ["url"],
      },
    },
    {
      name: "get_scan",
      description: "Get results of a previous scan by its ID.",
      inputSchema: {
        type: "object" as const,
        properties: {
          scan_id: { type: "string", description: "Scan ID returned by scan_url" },
        },
        required: ["scan_id"],
      },
    },
    {
      name: "list_findings",
      description:
        "List findings with copy-paste fix prompts for Cursor, Lovable, and Claude Code.",
      inputSchema: {
        type: "object" as const,
        properties: {
          scan_id: { type: "string", description: "Scan ID" },
        },
        required: ["scan_id"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: object;

    switch (name) {
      case "scan_url":
        result = await scanUrl((args as { url: string }).url);
        break;
      case "get_scan":
        result = await getScan((args as { scan_id: string }).scan_id);
        break;
      case "list_findings":
        result = await listFindings((args as { scan_id: string }).scan_id);
        break;
      default:
        return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
    }

    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
