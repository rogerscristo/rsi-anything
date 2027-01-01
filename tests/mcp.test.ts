import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

class StdioJsonRpcClient {
  private buffer = "";
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (value: JsonRpcResponse) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  constructor(private readonly proc: ChildProcessWithoutNullStreams) {
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk: string) => {
      this.buffer += chunk;
      let newlineIdx: number;
      while ((newlineIdx = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, newlineIdx).trim();
        this.buffer = this.buffer.slice(newlineIdx + 1);
        if (!line) {
          continue;
        }
        try {
          const msg = JSON.parse(line) as JsonRpcResponse;
          if (typeof msg.id === "number") {
            const waiter = this.pending.get(msg.id);
            if (waiter) {
              clearTimeout(waiter.timer);
              this.pending.delete(msg.id);
              waiter.resolve(msg);
            }
          }
        } catch {
          // Ignore non-JSON lines on stdout if any.
        }
      }
    });
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for MCP response to ${method}`));
      }, 10_000);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(`${payload}\n`);
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    const payload = JSON.stringify({ jsonrpc: "2.0", method, params });
    this.proc.stdin.write(`${payload}\n`);
  }

  close(): void {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("MCP client closed"));
    }
    this.pending.clear();
  }
}

describe("MCP stdio server (dist/cli.js mcp)", () => {
  let tmpDir: string;
  let proc: ChildProcessWithoutNullStreams;
  let client: StdioJsonRpcClient;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-mcp-test-"));
    const cliPath = path.resolve(process.cwd(), "dist", "cli.js");
    proc = spawn(process.execPath, [cliPath, "mcp"], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd: tmpDir,
    });
    client = new StdioJsonRpcClient(proc);
  });

  afterEach(() => {
    client.close();
    proc.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("exposes exactly 9 tools and handles rsi_init + rsi_status calls", async () => {
    const initResp = await client.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "vitest-mcp-client", version: "0.1.0" },
    });
    expect(initResp.error).toBeUndefined();
    expect(initResp.result?.serverInfo).toMatchObject({
      name: "rsi-anything",
      version: "0.1.0",
    });

    client.notify("notifications/initialized");

    const listResp = await client.request("tools/list", {});
    expect(listResp.error).toBeUndefined();
    const tools = (listResp.result?.tools as Array<{ name: string }>) ?? [];
    const toolNames = tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
      "rsi_defect_advance",
      "rsi_defect_capture",
      "rsi_distill",
      "rsi_guard_check",
      "rsi_guard_compile",
      "rsi_init",
      "rsi_review_submit",
      "rsi_run_iteration",
      "rsi_status",
    ]);
    expect(tools).toHaveLength(9);

    const callInit = await client.request("tools/call", {
      name: "rsi_init",
      arguments: {
        dir: tmpDir,
        template: "sprites",
        name: "mcp-sprites-demo",
      },
    });
    expect(callInit.error).toBeUndefined();
    const initContent = callInit.result?.content as Array<{ type: string; text: string }>;
    const initPayload = JSON.parse(initContent[0]?.text ?? "{}") as {
      created: boolean;
      config: { template: string; name: string };
    };
    expect(initPayload.created).toBe(true);
    expect(initPayload.config.template).toBe("sprites");
    expect(initPayload.config.name).toBe("mcp-sprites-demo");

    const callStatus = await client.request("tools/call", {
      name: "rsi_status",
      arguments: { dir: tmpDir },
    });
    expect(callStatus.error).toBeUndefined();
    const statusContent = callStatus.result?.content as Array<{ type: string; text: string }>;
    const statusPayload = JSON.parse(statusContent[0]?.text ?? "{}") as {
      initialized: boolean;
      iterations: number;
      config: { template: string };
    };
    expect(statusPayload.initialized).toBe(true);
    expect(statusPayload.iterations).toBe(0);
    expect(statusPayload.config.template).toBe("sprites");

    // Verify rsi_review_submit accepts SUPERSEDED verdict over MCP.
    const artifact = path.join(tmpDir, "old-take.txt");
    fs.writeFileSync(artifact, "draft v1\n", "utf8");
    const callReview = await client.request("tools/call", {
      name: "rsi_review_submit",
      arguments: {
        dir: tmpDir,
        unit: "clip_01",
        artifactPath: artifact,
        generator: "gen-a",
        reviewer: "reviewer-b",
        verdict: "SUPERSEDED",
        notes: "Replaced by v2",
      },
    });
    expect(callReview.error).toBeUndefined();
    expect(callReview.result?.isError).toBeUndefined();
    const reviewContent = callReview.result?.content as Array<{ type: string; text: string }>;
    const reviewPayload = JSON.parse(reviewContent[0]?.text ?? "{}") as {
      review: { verdict: string; unit: string };
    };
    expect(reviewPayload.review.verdict).toBe("SUPERSEDED");
    expect(reviewPayload.review.unit).toBe("clip_01");
  });
});
