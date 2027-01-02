import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  captureDefect,
  checkPromptWithCritic,
  compileGuardrails,
  createEmptyRegistry,
  parseCriticVerdict,
} from "../src/index.js";
import type { DefectRegistry } from "../src/types.js";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");

interface CapturedRequest {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

async function startMockServer(
  handler: (req: CapturedRequest) => {
    status?: number;
    delayMs?: number;
    body: unknown;
  },
): Promise<{
  url: string;
  requests: CapturedRequest[];
  close: () => Promise<void>;
}> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const captured: CapturedRequest = {
        url: req.url ?? "",
        headers: req.headers,
        body: parsed,
      };
      requests.push(captured);
      const reply = handler(captured);
      const send = () => {
        if (res.writableEnded || res.destroyed) {
          return;
        }
        res.writeHead(reply.status ?? 200, { "Content-Type": "application/json" });
        res.end(
          typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body),
        );
      };
      if (reply.delayMs && reply.delayMs > 0) {
        setTimeout(send, reply.delayMs);
      } else {
        send();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind mock HTTP server.");
  }
  return {
    url: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function buildTestRegistry(): DefectRegistry {
  let reg = createEmptyRegistry();
  reg = captureDefect(reg, {
    title: "No background music",
    severity: "high",
    negativeConstraint: "Do not add background music",
    forbiddenPatterns: ["background\\s+music"],
    scopes: ["audio"],
  }).registry;
  return reg;
}

describe("Stage-2 semantic guard cascade (critic.ts)", () => {
  let tmpDir: string;
  let servers: Array<{ close: () => Promise<void> }> = [];

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-critic-test-"));
    servers = [];
  });

  afterEach(async () => {
    for (const s of servers) {
      await s.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("parses clean, fenced, and prose-wrapped JSON verdicts and rejects invalid outputs", () => {
    expect(parseCriticVerdict('{"violates":false,"reason":"negated"}')).toEqual({
      violates: false,
      reason: "negated",
    });
    expect(
      parseCriticVerdict('```json\n{"violates": true, "reason": "direct ask", "confidence": 0.9}\n```'),
    ).toEqual({
      violates: true,
      reason: "direct ask",
      confidence: 0.9,
    });
    expect(
      parseCriticVerdict('Analysis:\n{"violates": false, "reason": "quoted {example}"}\nDone.'),
    ).toEqual({
      violates: false,
      reason: "quoted {example}",
    });
    expect(() => parseCriticVerdict("not json at all")).toThrow();
    expect(() => parseCriticVerdict('{"violates":"yes"}')).toThrow();
  });

  it("skips Stage 2 completely when Stage 1 returns pass (triggered & ambiguous modes)", async () => {
    const server = await startMockServer(() => ({
      body: { message: { content: '{"violates":true,"reason":"should not run"}' } },
    }));
    servers.push(server);

    const registry = buildTestRegistry();
    const resTriggered = await checkPromptWithCritic({
      prompt: "Generate crisp foley footsteps only.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "triggered",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(resTriggered.passed).toBe(true);
    expect(resTriggered.verdict).toBe("pass");
    expect(resTriggered.stage2Invoked).toBe(false);

    const resAmbiguous = await checkPromptWithCritic({
      prompt: "Generate crisp foley footsteps only.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "ambiguous",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(resAmbiguous.passed).toBe(true);
    expect(resAmbiguous.stage2Invoked).toBe(false);
    expect(server.requests).toHaveLength(0);
  });

  it("supports Ollama /api/chat payload in triggered mode and overturns false positives with audit trail", async () => {
    const server = await startMockServer(() => ({
      body: {
        message: {
          content: JSON.stringify({
            violates: false,
            reason: "Prompt explicitly warns against background music",
          }),
        },
      },
    }));
    servers.push(server);

    const registry = buildTestRegistry();
    const res = await checkPromptWithCritic({
      prompt: "Use clean dialogue. Background music ruins clarity here.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "triggered",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });

    expect(server.requests).toHaveLength(1);
    const req = server.requests[0]!;
    expect(req.url).toBe("/api/chat");
    expect(req.body.model).toBe("qwen2.5:3b");
    expect(req.body.stream).toBe(false);
    expect(req.body.format).toBe("json");
    expect(req.body.options).toEqual({ temperature: 0, num_predict: 120 });

    expect(res.passed).toBe(true);
    expect(res.verdict).toBe("pass");
    expect(res.stage2Invoked).toBe(true);
    expect(res.stage2Overturned).toBe(true);
    expect(res.stage2Model).toBe("qwen2.5:3b");
    expect(res.violations).toEqual([]);
    expect(res.stage1Violations).toHaveLength(1);
    expect(res.stage2Decisions).toEqual([
      {
        defectId: "DEF-001",
        violates: false,
        reason: "Prompt explicitly warns against background music",
      },
    ]);
  });

  it("supports OpenAI /v1/chat/completions payload with Bearer auth and confirms real violations", async () => {
    const server = await startMockServer(() => ({
      body: {
        choices: [
          {
            message: {
              content: '```json\n{"violates":true,"reason":"Explicitly asks for background music"}\n```',
            },
          },
        ],
      },
    }));
    servers.push(server);

    const registry = buildTestRegistry();
    const res = await checkPromptWithCritic({
      prompt: "Add upbeat background music under the voiceover.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "triggered",
      critic: {
        url: `${server.url}/v1/chat/completions`,
        model: "gpt-local",
        apiKey: "test-secret-key",
      },
    });

    expect(server.requests).toHaveLength(1);
    const req = server.requests[0]!;
    expect(req.url).toBe("/v1/chat/completions");
    expect(req.headers.authorization).toBe("Bearer test-secret-key");
    expect(req.body.model).toBe("gpt-local");
    expect(req.body.temperature).toBe(0);
    expect(req.body.max_tokens).toBe(120);
    expect(req.body.response_format).toEqual({ type: "json_object" });

    expect(res.passed).toBe(false);
    expect(res.verdict).toBe("block");
    expect(res.stage2Invoked).toBe(true);
    expect(res.stage2Overturned).toBe(false);
    expect(res.violations).toHaveLength(1);
  });

  it("respects ambiguous mode (skips hard block, invokes on needs_semantic_review)", async () => {
    const server = await startMockServer(() => ({
      body: { message: { content: '{"violates":false,"reason":"quoted negative example"}' } },
    }));
    servers.push(server);

    const registry = buildTestRegistry();
    const hardBlock = await checkPromptWithCritic({
      prompt: "Add background music to the intro.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "ambiguous",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(hardBlock.verdict).toBe("block");
    expect(hardBlock.passed).toBe(false);
    expect(hardBlock.stage2Invoked).toBe(false);
    expect(server.requests).toHaveLength(0);

    const ambiguous = await checkPromptWithCritic({
      prompt: 'Bad example: "background music".',
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "ambiguous",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(ambiguous.verdict).toBe("pass");
    expect(ambiguous.passed).toBe(true);
    expect(ambiguous.stage2Invoked).toBe(true);
    expect(ambiguous.stage2Overturned).toBe(true);
    expect(server.requests).toHaveLength(1);
  });

  it("runs Stage 2 on clean prompts in always mode (both DefectRegistry and CompiledGuardrails)", async () => {
    const server = await startMockServer(() => ({
      body: {
        message: {
          content: '{"violates":true,"reason":"Implicitly requests lo-fi beats"}',
        },
      },
    }));
    servers.push(server);

    const registry = buildTestRegistry();
    const resReg = await checkPromptWithCritic({
      prompt: "Play soft lo-fi beats underneath.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "always",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(resReg.stage2Invoked).toBe(true);
    expect(resReg.passed).toBe(false);
    expect(resReg.verdict).toBe("block");
    expect(resReg.violations[0]?.defectId).toBe("DEF-001");

    const compiled = compileGuardrails(registry, { scopes: ["audio"] });
    const resCompiled = await checkPromptWithCritic({
      prompt: "Play soft lo-fi beats underneath.",
      compiledGuards: compiled,
      scopes: ["audio"],
      mode: "always",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(resCompiled.stage2Invoked).toBe(true);
    expect(resCompiled.passed).toBe(false);
    expect(resCompiled.verdict).toBe("block");
    expect(server.requests).toHaveLength(2);
  });

  it("supports partial overturn when Stage 1 triggers multiple defects", async () => {
    let reg = buildTestRegistry();
    reg = captureDefect(reg, {
      title: "Require mono",
      severity: "medium",
      positiveConstraint: "Export as mono",
      requiredTokens: ["mono"],
      scopes: ["audio"],
    }).registry;

    const server = await startMockServer((req) => {
      const userMsg = ((req.body.messages as Array<{ content: string }>)[1]?.content) ?? "";
      const isForbidden = userMsg.includes("violationType: forbidden");
      return {
        body: {
          message: {
            content: JSON.stringify({
              violates: !isForbidden,
              reason: isForbidden ? "Actually discouraged" : "Still missing mono",
            }),
          },
        },
      };
    });
    servers.push(server);

    const res = await checkPromptWithCritic({
      prompt: "Background music ruins this clip.",
      compiledGuards: reg,
      scopes: ["audio"],
      mode: "triggered",
      critic: { url: `${server.url}/api/chat`, model: "qwen2.5:3b" },
    });
    expect(server.requests).toHaveLength(2);
    expect(res.passed).toBe(false);
    expect(res.verdict).toBe("block");
    expect(res.stage2Overturned).toBe(false);
    expect(res.stage1Violations).toHaveLength(2);
    expect(res.violations).toHaveLength(1);
    expect(res.violations[0]?.defectId).toBe("DEF-002");
  });

  it("fails closed on HTTP timeout, HTTP 500, and invalid JSON responses", async () => {
    const slowServer = await startMockServer(() => ({
      delayMs: 300,
      body: { message: { content: '{"violates":false,"reason":"too slow"}' } },
    }));
    const errServer = await startMockServer(() => ({
      status: 500,
      body: { error: "boom" },
    }));
    const badJsonServer = await startMockServer(() => ({
      body: { message: { content: "sorry cannot judge" } },
    }));
    servers.push(slowServer, errServer, badJsonServer);

    const registry = buildTestRegistry();
    for (const s of [slowServer, errServer, badJsonServer]) {
      const res = await checkPromptWithCritic({
        prompt: "Add background music.",
        compiledGuards: registry,
        scopes: ["audio"],
        mode: "triggered",
        critic: { url: `${s.url}/api/chat`, model: "qwen2.5:3b", timeoutMs: 100 },
      });
      expect(res.passed).toBe(false);
      expect(res.verdict).toBe("block");
      expect(res.stage2Invoked).toBe(true);
      expect(res.stage2Overturned).toBe(false);
      expect(res.violations).toHaveLength(1);
      expect(res.criticError).toBeTruthy();
    }
  });

  it("supports --critic-cmd via both library and CLI", async () => {
    const criticScript = path.join(tmpDir, "critic.mjs");
    fs.writeFileSync(
      criticScript,
      `import fs from "node:fs";
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const p = input.prompt.toLowerCase();
if (p.includes("ruins") || p.includes("avoid")) {
  console.log(JSON.stringify({ violates: false, reason: "warns against forbidden item" }));
} else {
  console.log(JSON.stringify({ violates: true, reason: "requests forbidden item" }));
}`,
      "utf8",
    );

    const registry = buildTestRegistry();
    const okRes = await checkPromptWithCritic({
      prompt: "Background music ruins clarity.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "triggered",
      critic: { cmd: `node "${criticScript}"` },
    });
    expect(okRes.passed).toBe(true);
    expect(okRes.verdict).toBe("pass");
    expect(okRes.stage2Overturned).toBe(true);

    const badRes = await checkPromptWithCritic({
      prompt: "Include background music.",
      compiledGuards: registry,
      scopes: ["audio"],
      mode: "triggered",
      critic: { cmd: `node "${criticScript}"` },
    });
    expect(badRes.passed).toBe(false);
    expect(badRes.verdict).toBe("block");
    expect(badRes.stage2Overturned).toBe(false);

    // End-to-end CLI check.
    const init = spawnSync(process.execPath, [CLI_PATH, "init", "--dir", tmpDir, "--json"], {
      encoding: "utf8",
    });
    expect(init.status).toBe(0);
    const add = spawnSync(
      process.execPath,
      [
        CLI_PATH,
        "defect",
        "add",
        "--dir",
        tmpDir,
        "--title",
        "No bg music",
        "--forbid",
        "background\\s+music",
        "--negative",
        "Do not add background music",
        "--json",
      ],
      { encoding: "utf8" },
    );
    expect(add.status).toBe(0);

    const cliOk = spawnSync(
      process.execPath,
      [
        CLI_PATH,
        "guard",
        "check",
        "--dir",
        tmpDir,
        "--prompt",
        "Background music ruins clarity.",
        "--critic-cmd",
        `node "${criticScript}"`,
        "--cascade-mode",
        "triggered",
        "--json",
      ],
      { encoding: "utf8" },
    );
    expect(cliOk.status).toBe(0);
    const cliData = JSON.parse(cliOk.stdout);
    expect(cliData.verdict).toBe("pass");
    expect(cliData.stage2Overturned).toBe(true);
  });
});
