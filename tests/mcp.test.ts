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
      version: "3.0.0",
    });

    client.notify("notifications/initialized");

    const listResp = await client.request("tools/list", {});
    expect(listResp.error).toBeUndefined();
    const tools = (listResp.result?.tools as Array<{ name: string }>) ?? [];
    const schemaBytes = Buffer.byteLength(JSON.stringify(tools), "utf8");
    expect(schemaBytes).toBeLessThanOrEqual(6200);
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
        minImprovementDelta: 0.5,
        tieBreakMetric: "runtime_ms",
        tieBreakDirection: "min",
        tieBreakMinDelta: 5,
        trackedFiles: ["policy.mjs"],
        autoDefect: true,
      },
    });
    expect(callInit.error).toBeUndefined();
    const initContent = callInit.result?.content as Array<{ type: string; text: string }>;
    const initPayload = JSON.parse(initContent[0]?.text ?? "{}") as {
      created: boolean;
      config: {
        template: string;
        name: string;
        minImprovementDelta: number;
        tieBreakMetric: string;
        tieBreakDirection: string;
        tieBreakMinDelta: number;
        trackedFiles: string[];
        autoCaptureDefects: boolean;
      };
    };
    expect(initPayload.created).toBe(true);
    expect(initPayload.config.template).toBe("sprites");
    expect(initPayload.config.name).toBe("mcp-sprites-demo");
    expect(initPayload.config.minImprovementDelta).toBe(0.5);
    expect(initPayload.config.tieBreakMetric).toBe("runtime_ms");
    expect(initPayload.config.tieBreakDirection).toBe("min");
    expect(initPayload.config.tieBreakMinDelta).toBe(5);
    expect(initPayload.config.trackedFiles).toEqual(["policy.mjs"]);
    expect(initPayload.config.autoCaptureDefects).toBe(true);

    // Verify rsi_defect_capture + rsi_defect_advance(verifyAll: true).
    const capRes = await client.request("tools/call", {
      name: "rsi_defect_capture",
      arguments: {
        dir: tmpDir,
        title: "MCP verifyAll defect",
        severity: "high",
      },
    });
    expect(capRes.error).toBeUndefined();
    const capPayload = JSON.parse(
      ((capRes.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { id: string };
    const verRes = await client.request("tools/call", {
      name: "rsi_defect_advance",
      arguments: {
        dir: tmpDir,
        id: capPayload.id,
        verifyAll: true,
        gateName: "mcp_gate",
        evidence: "green",
      },
    });
    expect(verRes.error).toBeUndefined();
    const verPayload = JSON.parse(
      ((verRes.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { stage: string; alreadyVerified: boolean; gateName: string };
    expect(verPayload.stage).toBe("verified");
    expect(verPayload.alreadyVerified).toBe(false);
    expect(verPayload.gateName).toBe("mcp_gate");

    // Verify rsi_defect_advance fast-forwards when stage="verified" (default verifyAll omitted),
    // and still rejects skipping when verifyAll: false.
    const capRes2 = await client.request("tools/call", {
      name: "rsi_defect_capture",
      arguments: {
        dir: tmpDir,
        title: "MCP stage verified fast-forward defect",
        severity: "medium",
        forbiddenPatterns: ["drop\\s+shadow"],
      },
    });
    const capPayload2 = JSON.parse(
      ((capRes2.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { id: string };
    const strictSkipRes = await client.request("tools/call", {
      name: "rsi_defect_advance",
      arguments: {
        dir: tmpDir,
        id: capPayload2.id,
        stage: "verified",
        verifyAll: false,
      },
    });
    expect(strictSkipRes.result?.isError).toBe(true);
    expect(
      ((strictSkipRes.result?.content as Array<{ text: string }>)[0]?.text) ?? "",
    ).toMatch(/next legal stage is/i);

    const ffRes = await client.request("tools/call", {
      name: "rsi_defect_advance",
      arguments: {
        dir: tmpDir,
        id: capPayload2.id,
        stage: "verified",
        evidence: "fast-forwarded",
      },
    });
    expect(ffRes.result?.isError).toBeUndefined();
    const ffPayload = JSON.parse(
      ((ffRes.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { stage: string; alreadyVerified: boolean };
    expect(ffPayload.stage).toBe("verified");
    expect(ffPayload.alreadyVerified).toBe(false);

    // Verify rsi_guard_check tri-state + advisory option over MCP.
    const guardStrict = await client.request("tools/call", {
      name: "rsi_guard_check",
      arguments: {
        dir: tmpDir,
        prompt: 'Bad example: "drop shadow".',
      },
    });
    const guardStrictPayload = JSON.parse(
      ((guardStrict.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { passed: boolean; verdict: string };
    expect(guardStrictPayload.verdict).toBe("needs_semantic_review");
    expect(guardStrictPayload.passed).toBe(false);

    const guardAdv = await client.request("tools/call", {
      name: "rsi_guard_check",
      arguments: {
        dir: tmpDir,
        prompt: 'Bad example: "drop shadow".',
        advisory: true,
      },
    });
    const guardAdvPayload = JSON.parse(
      ((guardAdv.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as { passed: boolean; verdict: string };
    expect(guardAdvPayload.verdict).toBe("needs_semantic_review");
    expect(guardAdvPayload.passed).toBe(true);

    // Verify rsi_run_iteration with v2.2 params + checkoutBeforeRun + rsi_status includeFrontier.
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const v = 1;\n", "utf8");
    const evalScript = path.join(tmpDir, "eval-mcp.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const score = cfg.params.score ?? 10;
const rt = cfg.params.rt ?? 100;
console.log(JSON.stringify({ compositeScore: score, metrics: { runtime_ms: rt }, guardrails: [{ name: "ok", passed: true }], bottlenecks: [] }));`,
      "utf8",
    );
    const run1 = await client.request("tools/call", {
      name: "rsi_run_iteration",
      arguments: {
        dir: tmpDir,
        exec: `node "${evalScript}"`,
        isBaseline: true,
        paramPatch: { score: 10, rt: 100 },
      },
    });
    expect(run1.result?.isError).toBeUndefined();
    const run2 = await client.request("tools/call", {
      name: "rsi_run_iteration",
      arguments: {
        dir: tmpDir,
        exec: `node "${evalScript}"`,
        parentIteration: 1,
        minImprovementDelta: 0.1,
        tieBreak: { metric: "runtime_ms", direction: "min", minDelta: 1 },
        checkoutBeforeRun: "best",
        paramPatch: { score: 10, rt: 80 },
      },
    });
    expect(run2.result?.isError).toBeUndefined();
    const run2Payload = JSON.parse(
      ((run2.result?.content as Array<{ text: string }>)[0]?.text) ?? "{}",
    ) as {
      entry: { parentIteration: number; decision: string };
      checkedOut: { source: string };
      reopenedDefects: string[];
    };
    expect(run2Payload.entry.parentIteration).toBe(1);
    expect(run2Payload.entry.decision).toBe("KEEP");
    expect(run2Payload.checkedOut.source).toBe(".rsi/snapshots/best");
    expect(run2Payload.reopenedDefects).toEqual([]);

    const callStatus = await client.request("tools/call", {
      name: "rsi_status",
      arguments: {
        dir: tmpDir,
        includeFrontier: true,
        frontierX: "runtime_ms",
        frontierY: "compositeScore",
      },
    });
    expect(callStatus.error).toBeUndefined();
    const statusContent = callStatus.result?.content as Array<{ type: string; text: string }>;
    const statusPayload = JSON.parse(statusContent[0]?.text ?? "{}") as {
      initialized: boolean;
      iterations: number;
      bestRepair: unknown;
      config: { template: string };
      frontier: { paretoFront: Array<{ iteration: number }> };
    };
    expect(statusPayload.initialized).toBe(true);
    expect(statusPayload.iterations).toBe(2);
    expect(statusPayload.bestRepair).toBeNull();
    expect(statusPayload.config.template).toBe("sprites");
    expect(statusPayload.frontier.paretoFront.map((e) => e.iteration)).toEqual([2]);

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
