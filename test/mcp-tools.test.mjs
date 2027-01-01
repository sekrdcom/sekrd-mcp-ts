import { describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";

const SCAN_RECORD = {
  scan_id: "scan_abc",
  url: "https://myapp.vercel.app",
  status: "complete",
  score: 72,
  verdict: "SHIP",
  summary: "1 issue found",
  findings: [
    {
      id: "f1",
      severity: "high",
      title: "Known CVE in lodash@4.17.20",
      fix_prompts: { cursor: "Upgrade lodash", claude_code: "Upgrade lodash" },
    },
    {
      id: "f2",
      severity: "info",
      title: "Missing security header",
    },
    {
      id: "f3",
      severity: "low",
      title: "Empty fix prompts",
      fix_prompts: {},
    },
  ],
};

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function withMockApi(handler, fn) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });
      handler(req, res, body);
    });
  });
  const base = await listen(server);
  try {
    return await fn({ base, requests });
  } finally {
    await closeServer(server);
  }
}

async function withClient(base, fn, extraEnv = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: {
      ...getDefaultEnvironment(),
      SEKRD_API_BASE: `${base}/api/v1`,
      SEKRD_API_KEY: "sk_sekrd_test",
      ...extraEnv,
    },
    stderr: "pipe",
  });
  const client = new Client({ name: "sekrd-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

function parseToolText(result) {
  const text = result.content?.find((block) => block.type === "text")?.text;
  assert.equal(typeof text, "string");
  return JSON.parse(text);
}

function json(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

describe("MCP tool definitions", () => {
  test("lists four tools with disambiguating descriptions", async () => {
    await withMockApi(
      (_req, res) => json(res, 500, { error: "unused" }),
      async ({ base }) => {
        await withClient(base, async (client) => {
          const { tools } = await client.listTools();
          const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
          assert.deepEqual(
            tools.map((tool) => tool.name).sort(),
            ["get_scan", "list_findings", "list_scans", "scan_url"]
          );

          const scanUrl = byName.scan_url.description;
          assert.match(scanUrl, /wait/i);
          assert.match(scanUrl, /SEKRD_API_KEY/);
          assert.match(scanUrl, /get_scan/);
          assert.match(scanUrl, /list_scans/);

          const getScan = byName.get_scan.description;
          assert.match(getScan, /full scan/i);
          assert.match(getScan, /score/);
          assert.match(getScan, /verdict/);
          assert.match(getScan, /status/);
          assert.match(getScan, /all findings/i);
          assert.match(getScan, /list_findings/);
          assert.match(getScan, /list_scans/);
          assert.match(getScan, /still running|in progress|scanning/i);
          assert.match(getScan, /SEKRD_API_KEY/);

          const listFindings = byName.list_findings.description;
          assert.match(listFindings, /one scan/i);
          assert.match(listFindings, /fix prompt/i);
          assert.match(listFindings, /get_scan/);
          assert.match(listFindings, /list_scans/);
          assert.match(listFindings, /still running|in progress|scanning/i);
          assert.match(listFindings, /SEKRD_API_KEY/);

          const listScans = byName.list_scans.description;
          assert.match(listScans, /recover a scan_id/i);
          assert.match(listScans, /recent scans/i);
          assert.match(listScans, /SEKRD_API_KEY/);
          assert.match(listScans, /get_scan/);

          assert.match(
            byName.get_scan.inputSchema.properties.scan_id.description,
            /scan_url|list_scans/
          );
          assert.match(
            byName.list_findings.inputSchema.properties.scan_id.description,
            /scan_url|list_scans/
          );
          assert.equal(byName.list_scans.inputSchema.properties.limit.type, "integer");
          assert.match(
            byName.list_scans.inputSchema.properties.limit.description,
            /10/
          );
          assert.match(
            byName.list_scans.inputSchema.properties.url.description,
            /substring/i
          );
        });
      }
    );
  });
});

describe("existing tool behaviour", () => {
  test("get_scan returns the full scan record from GET /scans/{id}", async () => {
    await withMockApi(
      (req, res) => {
        if (req.method === "GET" && req.url === "/api/v1/scans/scan_abc") {
          json(res, 200, SCAN_RECORD);
          return;
        }
        json(res, 404, { error: "not found" });
      },
      async ({ base, requests }) => {
        await withClient(base, async (client) => {
          const result = parseToolText(
            await client.callTool({ name: "get_scan", arguments: { scan_id: "scan_abc" } })
          );
          assert.deepEqual(result, SCAN_RECORD);
        });
        assert.equal(requests.length, 1);
        assert.equal(requests[0].headers.authorization, "Bearer sk_sekrd_test");
      }
    );
  });

  test("list_findings returns only findings of one scan that have fix prompts", async () => {
    await withMockApi(
      (req, res) => {
        if (req.method === "GET" && req.url === "/api/v1/scans/scan_abc") {
          json(res, 200, SCAN_RECORD);
          return;
        }
        json(res, 404, { error: "not found" });
      },
      async ({ base }) => {
        await withClient(base, async (client) => {
          const result = parseToolText(
            await client.callTool({
              name: "list_findings",
              arguments: { scan_id: "scan_abc" },
            })
          );
          assert.deepEqual(result, [SCAN_RECORD.findings[0]]);
        });
      }
    );
  });

  test("scan_url posts the URL, polls until complete, and returns the scan", async () => {
    let polls = 0;
    await withMockApi(
      (req, res) => {
        if (req.method === "POST" && req.url === "/api/v1/scan/url") {
          json(res, 200, { scan_id: "scan_abc", status: "queued" });
          return;
        }
        if (req.method === "GET" && req.url === "/api/v1/scans/scan_abc") {
          polls += 1;
          if (polls === 1) {
            json(res, 200, { scan_id: "scan_abc", status: "scanning" });
            return;
          }
          json(res, 200, SCAN_RECORD);
          return;
        }
        json(res, 404, { error: "not found" });
      },
      async ({ base, requests }) => {
        await withClient(base, async (client) => {
          const result = parseToolText(
            await client.callTool({
              name: "scan_url",
              arguments: { url: "https://myapp.vercel.app" },
            })
          );
          assert.deepEqual(result, SCAN_RECORD);
        });
        assert.equal(requests[0].method, "POST");
        assert.equal(JSON.parse(requests[0].body).url, "https://myapp.vercel.app");
        assert.ok(polls >= 2);
      }
    );
  });
});

describe("list_scans", () => {
  const accountScans = [
    {
      scan_id: "scan_1",
      user_id: "user_secret",
      url: "https://alpha.example",
      scan_type: "url",
      score: 80,
      grade: "B",
      launch_verdict: "SHIP",
      status: "complete",
      summary: "ok",
      duration_ms: 1000,
      started_at: "2026-12-01T00:00:00Z",
      completed_at: "2026-12-01T00:01:00Z",
    },
    {
      scan_id: "scan_2",
      user_id: "user_secret",
      url: "https://beta.example",
      scan_type: "url",
      score: 20,
      grade: "F",
      launch_verdict: "BLOCK",
      status: "complete",
      summary: "bad",
      duration_ms: 2000,
      started_at: "2026-12-02T00:00:00Z",
      completed_at: "2026-12-02T00:01:00Z",
    },
    {
      scan_id: "scan_3",
      user_id: "user_secret",
      url: "https://alpha.example/app",
      scan_type: "url",
      score: 50,
      grade: "C",
      launch_verdict: "BLOCK",
      status: "scanning",
      summary: "",
      duration_ms: 0,
      started_at: "2026-12-03T00:00:00Z",
      completed_at: null,
    },
  ];

  test("calls GET /scans with Bearer auth and default limit, strips user_id", async () => {
    await withMockApi(
      (req, res) => {
        if (req.method === "GET" && req.url.startsWith("/api/v1/scans")) {
          json(res, 200, accountScans);
          return;
        }
        json(res, 404, { error: "not found" });
      },
      async ({ base, requests }) => {
        await withClient(base, async (client) => {
          const result = parseToolText(
            await client.callTool({ name: "list_scans", arguments: {} })
          );
          assert.equal(result.length, 3);
          for (const scan of result) {
            assert.equal("user_id" in scan, false);
            assert.equal(typeof scan.scan_id, "string");
          }
          assert.equal(result[0].scan_id, "scan_1");
        });
        assert.equal(requests.length, 1);
        assert.equal(requests[0].method, "GET");
        assert.equal(requests[0].url, "/api/v1/scans?limit=10");
        assert.equal(requests[0].headers.authorization, "Bearer sk_sekrd_test");
      }
    );
  });

  test("passes limit as a query param, clamps to 1..50, and slices client-side", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      scan_id: `scan_${i}`,
      user_id: "user_secret",
      url: `https://app-${i}.example`,
      status: "complete",
    }));

    await withMockApi(
      (req, res) => {
        json(res, 200, many);
      },
      async ({ base, requests }) => {
        await withClient(base, async (client) => {
          const limited = parseToolText(
            await client.callTool({ name: "list_scans", arguments: { limit: 2 } })
          );
          assert.equal(limited.length, 2);
          assert.deepEqual(
            limited.map((scan) => scan.scan_id),
            ["scan_0", "scan_1"]
          );

          const clampedHigh = parseToolText(
            await client.callTool({ name: "list_scans", arguments: { limit: 99 } })
          );
          assert.equal(clampedHigh.length, 12);

          const clampedLow = parseToolText(
            await client.callTool({ name: "list_scans", arguments: { limit: 0 } })
          );
          assert.equal(clampedLow.length, 1);
        });
        assert.equal(requests[0].url, "/api/v1/scans?limit=2");
        assert.equal(requests[1].url, "/api/v1/scans?limit=50");
        assert.equal(requests[2].url, "/api/v1/scans?limit=1");
      }
    );
  });

  test("filters by url substring client-side, then applies limit", async () => {
    await withMockApi(
      (_req, res) => json(res, 200, accountScans),
      async ({ base }) => {
        await withClient(base, async (client) => {
          const result = parseToolText(
            await client.callTool({
              name: "list_scans",
              arguments: { url: "alpha.example", limit: 1 },
            })
          );
          assert.equal(result.length, 1);
          assert.equal(result[0].scan_id, "scan_1");
          assert.equal(result[0].url, "https://alpha.example");
          assert.equal("user_id" in result[0], false);
        });
      }
    );
  });

  test("returns the API error when GET /scans is unauthorized", async () => {
    await withMockApi(
      (_req, res) => json(res, 401, { error: "unauthorized" }),
      async ({ base }) => {
        await withClient(
          base,
          async (client) => {
            const result = parseToolText(
              await client.callTool({ name: "list_scans", arguments: {} })
            );
            assert.equal(result.error, "unauthorized");
          },
          { SEKRD_API_KEY: "" }
        );
      }
    );
  });
});
