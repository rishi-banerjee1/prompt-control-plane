# GitHub MCP catalog inclusion request: PCP 5.4.6

Status: sent by the maintainer, confirmed in chat on 2026-12-02. Delivery and receipt have not been independently verified. GitHub catalog inclusion is unconfirmed. The official MCP Registry already lists 5.4.6 as active. npm publication is excluded from this request.

## Where and how to submit

Send the email below to **partnerships@github.com** from a maintainer-controlled email account. [GitHub’s published instructions](https://github.blog/ai-and-ml/generative-ai/how-to-find-install-and-manage-mcp-servers-with-the-github-mcp-registry/#h-how-to-publish-your-own-mcp-server) direct maintainers to publish to the official MCP Registry, then email that address to request inclusion. The guide does not prescribe a mandatory email template or attachment checklist. The details below support technical review.

The earlier [onboarding discussion](https://github.com/github/github-mcp-server/discussions/3934) was closed as the wrong forum. Do not reopen it or file a product bug as an inclusion request. Official Registry publication and GitHub catalog approval are separate steps; there is no confirmed approval or turnaround date.

## Submitted request text

**To:** partnerships@github.com  
**Subject:** MCP Registry inclusion request: Prompt Control Plane 5.4.6 (io.github.rishi-banerjee1/pcp-engine)

Hello GitHub Partnerships,

Please include Prompt Control Plane in the GitHub MCP Registry catalog. I maintain the public repository under @rishi-banerjee1. Version 5.4.6 is published and active in the official MCP Registry.

PCP provides deterministic prompt analysis, scoring, configured policy checks, compilation, routing estimates, and local session/audit tools before inference. Its 20 MCP tools make no LLM calls and do not execute prompts or evaluate model outputs. All features are available under Apache-2.0, without an account, license key, or monthly quota.

Server and installation details:

- Registry name: `io.github.rishi-banerjee1/pcp-engine`
- Display name: Prompt Control Plane
- Version: `5.4.6`
- Description: Deterministic prompt governance and optimization before inference.
- Repository: https://github.com/rishi-banerjee1/prompt-control-plane
- Official Registry version: https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/5.4.6
- Tagged server metadata: https://github.com/rishi-banerjee1/prompt-control-plane/blob/v5.4.6/server.json
- Package type: `mcpb`; transport: local `stdio`; no hosted HTTP endpoint
- Download: https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-v5.4.6.mcpb
- MCPB SHA-256: `4babc18ec4afc997586d3331495e704494cac5e48dfdfbb457fce99c3b36b4e5`
- Runtime: Node.js 20 or later. Manifest declares macOS, Windows, and Linux compatibility. CI covers Linux Node 20/22; every desktop client/OS combination has not been independently tested.
- Rate limiting: a shared 60-requests-per-minute safety throttle; no monthly or lifetime quotas.
- Authentication: no service credentials or API keys required. Registry publication uses GitHub namespace ownership through the publisher workflow.
- License: https://github.com/rishi-banerjee1/prompt-control-plane/blob/v5.4.6/LICENSE
- Website and setup: https://getpcp.site/docs.html#distribution
- Security policy: https://github.com/rishi-banerjee1/prompt-control-plane/blob/main/SECURITY.md

Data handling: PCP stores config, custom rules, session content, and optional audit metadata locally. Sessions can contain raw prompts and refinement context. `PCP_DATA_DIR` selects an isolated data directory; the default is `~/.prompt-control-plane`. Audit entries omit prompt text. Users control MCP tool calls and their client permissions; host models and clients have their own data policies. The hash chain requires an external trusted checkpoint to detect deletion of a trailing suffix.

Verification evidence:

- Release and both downloadable artifacts: https://github.com/rishi-banerjee1/prompt-control-plane/releases/tag/v5.4.6
- Published bundle verification and Registry publication: https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904790604
- Release-source CI, Linux Node 20/22 and tarball installation: https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372401
- Action self-test: https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372475
- CodeQL: https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372765
- Finding-by-finding audit closure, test mapping, and scoped alert dispositions: https://github.com/rishi-banerjee1/prompt-control-plane/blob/main/docs/AUDIT_CLOSURE.md

The published verifier checked the downloaded MCPB checksum and 37 runtime JavaScript files against the release tag, completed a real MCP stdio initialization, discovered 20 tools, and exercised configured-target optimization, persisted multi-turn refinement, a threshold-zero check, and session listing/export in an isolated temporary data directory.

This request uses the published MCPB package. npm remains a separate historical release channel at 5.3.3 and is excluded; no npm 5.4.6 package or license parity is claimed.

Please let me know if any further metadata or installation validation is needed for catalog review.

Thank you,  
Maintainer, @rishi-banerjee1

## Maintainer verification and follow-up

Before sending, open the Registry version, release, tagged metadata, license, and workflow links above. The Registry version, package identifier, and checksum must match `server.json` at `v5.4.6`. To independently download and check the bundle without executing it:

```sh
curl --fail --location --output pcp-engine-v5.4.6.mcpb \
  https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v5.4.6/pcp-engine-v5.4.6.mcpb
shasum -a 256 pcp-engine-v5.4.6.mcpb
# Expected: 4babc18ec4afc997586d3331495e704494cac5e48dfdfbb457fce99c3b36b4e5
```

For a compatible MCPB host, install the verified bundle using that host’s extension installer. For other stdio hosts, use the version-pinned GitHub tarball configuration in the [developer reference](https://getpcp.site/docs.html#getting-started). Restart the host, confirm the server initializes and exposes 20 tools, then call `pre_flight` with a synthetic prompt. Installing a server alone does not enforce checks on every host prompt; configure the desired tool, hook, application, or CI workflow explicitly.

Submission was confirmed by the maintainer in chat. Record any GitHub reply and verified catalog URL in the project checkpoint. Keep public status as inclusion unconfirmed until a GitHub listing URL is verified. Approval, catalog availability, and downstream refresh timing are external to this repository. Future requests must reverify their own version and checksums; this packet is intentionally pinned to 5.4.6.
