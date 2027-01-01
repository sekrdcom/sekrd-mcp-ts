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
const DEFAULT_LIST_LIMIT = 10;
const MIN_LIST_LIMIT = 1;
const MAX_LIST_LIMIT = 50;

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

function clampLimit(limit: unknown): number {
  const n = typeof limit === "number" ? limit : Number(limit);
  if (!Number.isFinite(n)) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(MIN_LIST_LIMIT, Math.trunc(n)));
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

async function listScans(limit?: unknown, url?: unknown): Promise<object> {
  const clamped = clampLimit(limit === undefined ? DEFAULT_LIST_LIMIT : limit);
  const res = await fetch(`${apiBase()}/scans?limit=${clamped}`, { headers: headers() });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    return { error: err.error || `HTTP ${res.status}` };
  }
  const data = await res.json();
  if (!Array.isArray(data)) return { error: "Unexpected response from GET /scans" };

  const needle = typeof url === "string" ? url : "";
  const filtered = needle
    ? data.filter(
        (scan: { url?: unknown }) => typeof scan?.url === "string" && scan.url.includes(needle)
      )
    : data;

  return filtered.slice(0, clamped).map((scan: Record<string, unknown>) => {
    if (!scan || typeof scan !== "object") return scan;
    const copy = { ...scan };
    delete copy.user_id;
    return copy;
  });
}

const server = new Server(
  { name: "sekrd", version: "0.1.5" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "scan_url",
      description:
        "Start a URL security scan and wait until status is complete, failed, or error, then return the full scan record (scan_id, url, status, score, verdict SHIP or BLOCK, summary, and all findings). Use this to scan a deployed app now. To re-read a scan you already started, use get_scan; to list only findings that include fix prompts, use list_findings; if you lost the scan_id, use list_scans. This tool starts a new URL scan (not a deep scan) and polls every 3 seconds; it keeps waiting while the scan is still running, and returns { error: \"Scan timed out\", scan_id } if it does not finish in time. Usually 1–2 minutes. Requires SEKRD_API_KEY.",
      inputSchema: {
        type: "object" as const,
        properties: {
          url: {
            type: "string",
            description:
              "Public URL of the deployed app to scan (e.g. https://myapp.vercel.app). Starts a new URL scan; this is not a scan_id.",
          },
        },
        required: ["url"],
      },
    },
    {
      name: "get_scan",
      description:
        "Fetch the full scan record for one scan_id, including status, score, verdict, summary, and all findings (with or without fix prompts). Use this when you already have a scan_id and need the complete result. Do not use this to start a scan (scan_url), to list only findings that have fix prompts (list_findings), or to discover scan IDs (list_scans). This tool does not wait: if the scan is still running, it returns the current record (status such as queued or scanning, often without a final score or findings); call again later. Sends Authorization Bearer SEKRD_API_KEY when set; use the key that owns the scan so the API includes findings.",
      inputSchema: {
        type: "object" as const,
        properties: {
          scan_id: {
            type: "string",
            description:
              "Scan ID of one scan. Use the scan_id returned by scan_url, or recover a lost ID with list_scans.",
          },
        },
        required: ["scan_id"],
      },
    },
    {
      name: "list_findings",
      description:
        "List findings from one scan that include copy-paste fix prompts (fix_prompts with at least one entry). Scope is a single scan_id, not every scan on the account. Use this when you have a scan_id and want remediations for Cursor, Lovable, or Claude Code. For the score, verdict, status, and findings without fix prompts, use get_scan. To recover a lost scan_id, use list_scans. This tool does not wait: if the scan is still running, findings may be missing and the result may be an empty array; check status with get_scan, then retry. Sends SEKRD_API_KEY when set.",
      inputSchema: {
        type: "object" as const,
        properties: {
          scan_id: {
            type: "string",
            description:
              "Scan ID of the one scan whose findings to list. Use the scan_id returned by scan_url, or recover a lost ID with list_scans.",
          },
        },
        required: ["scan_id"],
      },
    },
    {
      name: "list_scans",
      description:
        "List recent scans for the authenticated account. Use this to recover a scan_id when you lost it, or to see recent scans of the account's apps. Returns scan summaries with scan_id, url, scan_type, score, grade, launch_verdict, status, summary, duration_ms, started_at, and completed_at (user_id is omitted). Does not return findings: after you have a scan_id, use get_scan for the full record or list_findings for fix prompts. Optional limit (integer, default 10, clamped to 1–50) and optional url substring filter. If a scan is still running, its status shows that; use get_scan later for the finished record. Requires SEKRD_API_KEY; GET /scans returns 401 without it.",
      inputSchema: {
        type: "object" as const,
        properties: {
          limit: {
            type: "integer",
            description:
              "Maximum number of scans to return. Integer, default 10, clamped to 1–50. Sent as the limit query parameter and also applied client-side.",
          },
          url: {
            type: "string",
            description:
              "Optional substring match against each scan URL, applied client-side after the list is fetched. Example: vercel.app.",
          },
        },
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
      case "list_scans": {
        const listArgs = (args || {}) as { limit?: unknown; url?: unknown };
        result = await listScans(listArgs.limit, listArgs.url);
        break;
      }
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
