# Prompt Control Plane

Prompt Control Plane governs prompts before they reach a model. Its deterministic engine analyzes and scores requests, applies configured policy, and can compile a structured prompt for review, without making LLM calls. Apache-2.0.

Core analysis and generic compilation are model-agnostic. Provider-specific compilation targets, routing, and cost estimates depend on supported targets and a maintained catalog. PCP does not evaluate model outputs.

## Five-minute walkthrough

Follow a prompt from its first quality check to a compiled request, then see how to use the same checks in an application.

https://github.com/user-attachments/assets/e2699dbf-284d-4430-ae4f-3aec9842e6f5

[Watch the original with English captions](https://getpcp.site/#video) · [Download the original MP4](https://raw.githubusercontent.com/rishi-banerjee1/prompt-control-plane/main/assets/pcp-styled-v2.mp4)

<details>
<summary>Three moments from the walkthrough</summary>

**1:50 · Inspect a request.** Use `pcp preflight` to review input quality, risk, and the routing recommendation.

![Preflight example showing the CLI command and the checks to review](assets/walkthrough/preflight.jpg)

**2:20 · Refine the prompt.** The authentication example makes the goal, compatibility constraint, and regression test explicit.

![Optimize example showing the goal and constraints for an authentication fix](assets/walkthrough/optimize.jpg)

**4:20 · Apply a check in your app.** Import `validate` to get a pass flag, score, and issues before deciding whether to send the prompt.

![Node.js example importing validate from pcp-engine/validate](assets/walkthrough/api.jpg)

</details>

## Inside the governance console

| Optimizer settings | Policy enforcement | Custom rule editor |
| --- | --- | --- |
| [![Optimizer set to Markdown output with a quality threshold of 70](assets/console/optimizer.png)](assets/console/optimizer.png) | [![Enforcement enabled with the standard risk threshold](assets/console/policy.png)](assets/console/policy.png) | [![Rule editor with a validated pattern for verbose debug output](assets/console/rule-editor.png)](assets/console/rule-editor.png) |
| Choose an output format and quality threshold. | Set when a policy violation blocks approval. | Define a pattern, its severity, and its risk weight. |

Select a screenshot to enlarge it, or [try the governance console](https://getpcp.site/admin).

## Install

Requires Node.js 20 or later.

```sh
npm install -g https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-5.4.6.tgz
pcp optimize "Review the auth module and preserve its public API." --json
```

For a prompt stored in your repository, run `pcp optimize --file prompts/review-auth.md --json`.

The GitHub release is Apache-2.0. GitHub and the official MCP Registry are current at 5.4.6; npm remains at 5.3.3 until its separate package release. Check the [getpcp.site changelog](https://getpcp.site/changelog.html) or [GitHub Releases](https://github.com/rishi-banerjee1/prompt-control-plane/releases) for version updates.

## Use the GitHub Action

```yaml
- uses: rishi-banerjee1/prompt-control-plane@v5.4.6
  with:
    subcommand: optimize
    files: "prompts/review-auth.md"
```

This runs PCP’s full prompt analysis and compilation pipeline, applies configured policy, and returns score, risk, and recommended changes. Use check with a threshold when CI needs a pass/fail gate across prompt files; use preflight for a compact score, risk, and routing summary.

See [`action.yml`](action.yml) for every input and output.

## Use PCP as an MCP server

PCP runs locally over stdio and requires Node.js 20 or later. No account, API key, license key, or environment variable is required. All 20 tools are included under Apache-2.0. A shared 60-requests-per-minute safety throttle applies.

### Package and version

The [official MCP Registry entry for 5.4.6](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/5.4.6) declares **registry type `mcpb`** and installs [pcp-engine-v5.4.6.mcpb](https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-v5.4.6.mcpb). Install that bundle through a compatible host’s extension installer. It contains the 5.4.6 runtime and dependencies; see [server.json](server.json) for its download URL and checksum.

The manual stdio configuration below uses the **GitHub-hosted `pcp-engine-5.4.6.tgz`**, also version 5.4.6. `npx` runs this release tarball. It does not resolve `pcp-engine` from the npm registry. The historical npm package remains at 5.3.3 and is excluded from this release; use the GitHub artifacts for the current Apache-2.0 version.

### MCP client configuration

For a client using `mcpServers` (for example, Claude Desktop’s `claude_desktop_config.json` or Claude Code’s project `.mcp.json`), merge this entry into its settings:

```json
{
  "mcpServers": {
    "prompt-control-plane": {
      "command": "npx",
      "args": ["-y", "--package=https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-5.4.6.tgz", "pcp-engine"]
    }
  }
}
```

Visual Studio Code uses `.vscode/mcp.json` with a `servers` object:

```json
{
  "servers": {
    "prompt-control-plane": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--package=https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-5.4.6.tgz", "pcp-engine"]
    }
  }
}
```

Restart the server and review tool permissions in the host. On Windows, a host that cannot launch `npx` directly may require `command: "cmd"` with `args: ["/c", "npx", "-y", "--package=<the same GitHub tarball URL>", "pcp-engine"]`.

Optional isolation: add `"env": {"PCP_DATA_DIR": "/absolute/path/to/pcp-data"}` alongside `command` and `args`, replacing the path with a directory you control. The default is `~/.prompt-control-plane`. Sessions store prompt text and refinement context locally; protect that directory. PCP makes no LLM calls; your client and provider have their own data policies.

### First tool call

After initialization, your host should discover 20 tools. Ask it to call `pre_flight` with these arguments:

```json
{
  "prompt": "Review src/auth.ts. Preserve its public API. Return a minimal diff and regression tests.",
  "target": "generic"
}
```

Review the returned quality score, risk assessment, policy result, and routing recommendation. To compile a prompt, call `optimize_prompt` with `raw_prompt` containing the same text and `target: "generic"`. Use the returned `session_id` with `refine_prompt` to answer blocking questions, then `approve_prompt` when ready. Approval returns prompt text; PCP does not execute it or call a model. Installing the server alone does not enforce checks on every host prompt; configure your intended tool, hook, application, or CI workflow explicitly.

### MCP tools

| Tool | Purpose |
| --- | --- |
| `optimize_prompt` | Analyze, score, and compile a raw prompt; create a session and return a PreviewPack for review. |
| `refine_prompt` | Answer blocking questions or apply edits to an existing session and rerun analysis. |
| `approve_prompt` | Approve a compiled session and return its final prompt text. |
| `pre_flight` | Return task classification, quality, risk, policy, and routing analysis before inference. |
| `check_prompt` | Check score and configured threshold for a pass/fail result without compilation or a session. |
| `classify_task` | Identify task type, reasoning complexity, risk, and a suggested profile. |
| `route_model` | Recommend a model using task, risk, budget, and latency preferences, with a decision trail. |
| `estimate_cost` | Estimate tokens and costs using the maintained provider/model catalog. |
| `compress_context` | Remove irrelevant context sections and report estimated token savings. |
| `prune_tools` | Rank tool definitions by task relevance and optionally remove low-relevance tools. |
| `prompt_stats` | Return aggregate optimization counts, quality scores, task types, and estimated savings. |
| `configure_optimizer` | Configure optimizer and policy settings, local session limits, and passphrase-protected config locking. |
| `save_custom_rules` | Validate and save local custom governance rules and return the rule-set hash. |
| `get_usage` | Inspect local usage counters and request-throttle diagnostics. |
| `license_status` | Inspect legacy license metadata for client compatibility; no key is needed. |
| `set_license` | Store validated legacy license metadata for compatibility; it does not unlock features. |
| `list_sessions` | List session metadata without raw prompt text. |
| `export_session` | Export complete session details, including prompt content and reproducibility metadata. |
| `delete_session` | Delete one local session by its ID. |
| `purge_sessions` | Preview or delete local sessions by age policy or explicit delete-all parameters. |

## Use the TypeScript API

```ts
import { analyzePrompt, scorePrompt } from "pcp-engine";

const intent = analyzePrompt("Review the auth module and preserve its public API.");
const score = scorePrompt(intent);
console.log(score.total);
```

## Develop

```sh
npm ci
npm run build
npm test
npm audit --audit-level=moderate
```

- [Developer reference](https://getpcp.site/docs) for CLI commands, MCP client setup, GitHub Actions, and the Node.js API.
- Security reports: [Security advisories](https://github.com/rishi-banerjee1/prompt-control-plane/security/advisories)
- License: [Apache-2.0](LICENSE)

The audit closure report and verification evidence are maintained in [docs/AUDIT_CLOSURE.md](docs/AUDIT_CLOSURE.md).

## Distribution status and catalog review

GitHub approved PCP 5.4.6 for MCP catalog inclusion; publication is pending. PCP is not searchable in GitHub’s registry yet. The approval received on December 8, 2026 (India time) asks for 5 to 7 business days for publication. This is an expected window, not a confirmed listing date. The [official MCP Registry entry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/5.4.6) is already active and points to the verified 5.4.6 MCPB bundle.

The [submission packet and review status](docs/GITHUB_MCP_CATALOG_REQUEST.md) record the publication process separately from MCP usage. The earlier [onboarding discussion](https://github.com/github/github-mcp-server/discussions/3934) was closed as the wrong forum. The release workflow publishes new MCPB versions to the official Registry; GitHub catalog publication is a separate step. The [distribution status record](docs/DISTRIBUTION_STATUS.json) distinguishes approval from a live listing.
