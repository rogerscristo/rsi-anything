import { HARNESS_NAMES, type HarnessName } from "../types.js";

export interface ConnectSnippet {
  harness: HarnessName;
  format: "json" | "toml" | "yaml";
  configPathHint: string;
  instructions: string;
  snippet: string;
}

export interface ConnectOptions {
  useNpx?: boolean;
}

function buildCommand(options: ConnectOptions): { command: string; args: string[] } {
  if (options.useNpx !== false) {
    return { command: "npx", args: ["-y", "rsi-anything", "mcp"] };
  }
  return { command: "rsi", args: ["mcp"] };
}

function standardMcpServersJson(command: string, args: string[]): string {
  return JSON.stringify(
    {
      mcpServers: {
        "rsi-anything": {
          command,
          args,
        },
      },
    },
    null,
    2,
  );
}

export function getConnectSnippet(
  harnessInput: string,
  options: ConnectOptions = {},
): ConnectSnippet {
  const normalized = harnessInput.trim().toLowerCase() as HarnessName;
  if (!HARNESS_NAMES.includes(normalized)) {
    throw new Error(
      `Unknown harness "${harnessInput}". Expected one of: ${HARNESS_NAMES.join(", ")}.`,
    );
  }

  const { command, args } = buildCommand(options);

  switch (normalized) {
    case "claude-code":
      return {
        harness: normalized,
        format: "json",
        configPathHint: `.mcp.json (or run: claude mcp add rsi-anything -- ${command} ${args.join(" ")})`,
        instructions:
          "Add to your project .mcp.json file, or register directly with the Claude Code CLI.",
        snippet: standardMcpServersJson(command, args),
      };
    case "claude-desktop":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "claude_desktop_config.json",
        instructions:
          "Merge into mcpServers in Claude Desktop's configuration file and restart the app.",
        snippet: standardMcpServersJson(command, args),
      };
    case "cursor":
      return {
        harness: normalized,
        format: "json",
        configPathHint: ".cursor/mcp.json",
        instructions: "Add to .cursor/mcp.json at the workspace root or user config directory.",
        snippet: standardMcpServersJson(command, args),
      };
    case "windsurf":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "mcp_config.json (Windsurf MCP settings)",
        instructions: "Merge into mcpServers in Windsurf's MCP configuration file.",
        snippet: standardMcpServersJson(command, args),
      };
    case "vscode":
      return {
        harness: normalized,
        format: "json",
        configPathHint: ".vscode/mcp.json",
        instructions: "Add to .vscode/mcp.json in your workspace.",
        snippet: JSON.stringify(
          {
            servers: {
              "rsi-anything": {
                type: "stdio",
                command,
                args,
              },
            },
          },
          null,
          2,
        ),
      };
    case "codex":
      return {
        harness: normalized,
        format: "toml",
        configPathHint: ".codex/config.toml",
        instructions: "Append this MCP server table to your Codex config.toml.",
        snippet: [
          "[mcp_servers.rsi-anything]",
          `command = "${command}"`,
          `args = [${args.map((a) => `"${a}"`).join(", ")}]`,
        ].join("\n"),
      };
    case "opencode":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "opencode.json",
        instructions: "Merge into the mcp section of opencode.json.",
        snippet: JSON.stringify(
          {
            mcp: {
              "rsi-anything": {
                type: "local",
                command: [command, ...args],
                enabled: true,
              },
            },
          },
          null,
          2,
        ),
      };
    case "antigravity":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "mcp_config.json (Antigravity MCP settings)",
        instructions: "Merge into mcpServers in Antigravity's MCP configuration file.",
        snippet: standardMcpServersJson(command, args),
      };
    case "t3-code":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "T3 Code MCP server settings",
        instructions: "Register rsi-anything as a stdio MCP server in T3 Code.",
        snippet: JSON.stringify(
          {
            name: "rsi-anything",
            transport: "stdio",
            command,
            args,
          },
          null,
          2,
        ),
      };
    case "zed":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "Zed settings.json",
        instructions: "Merge into context_servers in Zed's settings.json.",
        snippet: JSON.stringify(
          {
            context_servers: {
              "rsi-anything": {
                command: {
                  path: command,
                  args,
                },
              },
            },
          },
          null,
          2,
        ),
      };
    case "cline":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "cline_mcp_settings.json",
        instructions: "Merge into mcpServers in Cline's MCP settings file.",
        snippet: standardMcpServersJson(command, args),
      };
    case "roo-code":
      return {
        harness: normalized,
        format: "json",
        configPathHint: ".roo/mcp.json",
        instructions: "Merge into mcpServers in .roo/mcp.json.",
        snippet: standardMcpServersJson(command, args),
      };
    case "goose":
      return {
        harness: normalized,
        format: "yaml",
        configPathHint: "goose config.yaml",
        instructions: "Add under extensions in your Goose config.yaml.",
        snippet: [
          "extensions:",
          "  rsi-anything:",
          "    name: rsi-anything",
          "    type: stdio",
          `    cmd: ${command}`,
          "    args:",
          ...args.map((a) => `      - ${a}`),
          "    enabled: true",
        ].join("\n"),
      };
    case "generic":
      return {
        harness: normalized,
        format: "json",
        configPathHint: "mcp.json (standard stdio MCP client config)",
        instructions:
          "Use this standard stdio MCP server entry with any MCP-compatible agent harness.",
        snippet: standardMcpServersJson(command, args),
      };
  }
}
