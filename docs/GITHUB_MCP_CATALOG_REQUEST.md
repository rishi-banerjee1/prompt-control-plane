# GitHub MCP catalog inclusion request: PCP 5.4.6

Status: GitHub approved PCP 5.4.6 for catalog inclusion. Approval was received on 2026-12-08 (India time), after the README review and follow-up. GitHub asks for 5 to 7 business days for publication and says no further action or reply is needed. Public catalog searches for `pcp` and `Prompt Control Plane` still returned no results on 2026-12-08. Approval is verified; a live GitHub catalog listing and its version remain unverified. The separate official MCP Registry entry is active and still points to the 5.4.6 MCPB and matching checksum. npm publication is excluded.

## Where and how to submit

The request below was sent to **partnerships@github.com** from the maintainer’s email account. [GitHub’s published instructions](https://github.blog/ai-and-ml/generative-ai/how-to-find-install-and-manage-mcp-servers-with-the-github-mcp-registry/#h-how-to-publish-your-own-mcp-server) direct maintainers to publish to the official MCP Registry, then email that address to request inclusion. The guide does not prescribe a mandatory email template or attachment checklist. The details below support technical review.

The earlier [onboarding discussion](https://github.com/github/github-mcp-server/discussions/3934) was closed as the wrong forum. Do not reopen it or file a product bug as an inclusion request. Official Registry publication, GitHub approval, and public catalog availability are separate steps. Approval is complete; publication is pending within GitHub’s stated window.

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

Mailbox verification confirmed submission, acknowledgment, the README review, and the approval received on 2026-12-08. The approval email was sent on December 7, 2026 at 11:33 PST and arrived on December 8 in India. GitHub says publication may take 5 to 7 business days; no reply is needed. Public search still returns zero results, so there is no verified listing URL or GitHub-catalog package version yet. Keep approval and availability separate in public copy. The official Registry version, exact MCPB URL and SHA-256 were rechecked against committed server.json and remain 5.4.6. Future releases must reverify their own metadata; this packet remains pinned to 5.4.6.

## GitHub review follow-up

Verified 2026-12-05: GitHub requested the changes below. The original email body above is preserved as submitted. The maintainer confirmed sending the edited follow-up reply on 2026-12-05; the detailed verification paragraph was removed from the email at the maintainer’s request.

| GitHub request | Documentation change | Verification |
| --- | --- | --- |
| List every MCP tool with a short description | README includes a 20-row MCP tools table | Real stdio tool discovery is compared with the README table in the transport regression |
| Add client config, required environment, and usage example | README includes command/args for both mcpServers clients and VS Code, optional PCP_DATA_DIR, and pre_flight arguments | JSON configuration is parsed; a real stdio client runs a checksum/source-verified local copy of the documented tarball and example in isolated storage with a minimal environment |
| Clarify the package/version installed by the Registry | README explicitly identifies MCPB 5.4.6, exact bundle link, manual GitHub tarball, and historical npm 5.3.3 exclusion | Live Registry metadata and release-surface checks |
| Optionally provide Documentation Link and move publication notes | README usage section is self-contained; publication notes moved to Distribution status and this packet | The follow-up provides https://getpcp.site/docs.html and the README link; no public issue URL was identified to edit |

Catalog checks: [short-name search](https://github.com/mcp?search=pcp), [full-name search](https://github.com/mcp?search=Prompt+Control+Plane). Both returned no matching MCPs on 2026-12-08. Approval is confirmed by the later email, while a live listing remains pending. See [distribution status](DISTRIBUTION_STATUS.json).
