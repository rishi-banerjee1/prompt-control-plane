# Audit closure: 5.4.6

Status: closed for the identified audit findings and requested release workflows. Version 5.4.6 is published and verified. npm is excluded; the GitHub MCP catalog listing is live at 5.4.6 and verified against source metadata.

Scope: the findings in the Antigravity PCP audit, the later coverage review, the engine repository, the separate website repository, and public distribution. npm publication is explicitly excluded by the maintainer.

## What changed after 5.4.4

The additional regression tests disproved the earlier claim that 5.4.4 had complete coverage. They reproduced missing persisted refinement answers, incomplete custom BLOCKING-rule enforcement in MCP handlers, corrupt hook-settings overwrite, and compression warnings lost by the public API. These are corrected in 5.4.5 and included in 5.4.6.

Published-bundle verification also exposed inconsistent PCP_DATA_DIR handling. Storage, session history, audit logging, and custom rules now use the same override. Real stdio and default-instance tests enforce that behavior. The initial 5.4.4 verification changed the local verification host's target and threshold; those were restored to the standard claude/60 settings and the identified synthetic session was removed. Subsequent checks use isolated temporary data.

The previously disputed context_override finding was valid: simple_factual selected the small tier before reaching the override. The dead branch is removed; a regression asserts direct small-tier selection.

The cross-spawn lockfile dependency was updated from 7.0.6 to 7.1.2 after a critical advisory appeared during verification. No npm package is published by this work.

The 5.4.5 release attempt exposed packaging nondeterminism: local Wrangler cache files and host-timezone ZIP timestamps affected the precomputed checksum. No differing first-party runtime files were found. Version 5.4.6 supersedes that attempt without rewriting its immutable tag or registry version. Packaging excludes caches, forces UTC, and validates the built checksum against committed metadata before publication. A regression checks archive contents and timestamps from a non-UTC parent process.

## Evidence and interpretation

- A passing suite is evidence for its assertions, not proof that every possible input is correct.
- Handler regressions parse the registered Zod schemas before invoking real handlers with disk storage.
- Cross-process logging tests use four independent Node processes and verify all 48 entries in one chain.
- Action tests execute the actual composite shell with a controlled local installer fixture. They cover local checkout, main, version and full SHA refs, hostile inputs, separate stdout/stderr and unpredictable delimiters. They do not contact GitHub to install each ref; release/source checks and GitHub Action self-tests cover distribution separately.
- The published MCP verifier downloads the registered bundle, verifies its SHA-256 against committed verification metadata and every first-party JavaScript file against the immutable release tag, then performs a real stdio connection and tool calls with a temporary data directory.
- Website automated tests exercise the shipped script against a controlled DOM fixture. Live browser checks are recorded separately from those automated tests.

## Finding map

IDs are closure-report labels, not IDs assigned by the source audit. Test paths are relative to the engine repository unless prefixed with website.

| ID | Finding | Source | Fix | Verification |
|---|---|---|---|---|
| H1 | Stateful regex detection | [analyzer.ts](../src/analyzer.ts) | Stateless/repeatable analysis | [api.test.ts](../test/api.test.ts) repeatability; SAST regex-state guard |
| H2 | Lock replacement and verifier leak | [admin.ts](../src/tools/admin.ts) | Reject active-lock replacement; omit verifier | [admin.test.ts](../test/admin.test.ts) real handlers |
| H3 | Split session storage paths | [localFs.ts](../src/storage/localFs.ts), [sessionHistory.ts](../src/sessionHistory.ts) | Unified filenames and sessions directory | [storage.test.ts](../test/storage.test.ts) roundtrip; session lifecycle/history suites |
| H4 | Refinement loses answers and edits | [core.ts](../src/tools/core.ts) | Persist answers and accumulated edits | [audit-closure.test.ts](../test/audit-closure.test.ts) repeated refinement and disk reload; [mcp-transport.test.ts](../test/mcp-transport.test.ts) |
| H5 | Hook schema and exit handling | [lint-cli.ts](../src/lint-cli.ts) | Parse results[0], warn-only and explicit threshold | Execute generated hook on passing and failing prompts in [audit-closure.test.ts](../test/audit-closure.test.ts) |
| H6 | Action injection, output capture and refs | [action.yml](../action.yml), [action-selftest.yml](../.github/workflows/action-selftest.yml) | Environment inputs, stderr separation, random delimiter, supported refs | Executed Action-shell matrix in [audit-closure.test.ts](../test/audit-closure.test.ts); Action self-test and SAST across composite and workflow run blocks |
| H7 | Concurrent audit writes and fail-open verify | [auditLog.ts](../src/auditLog.ts) | Lock, reread chain head, serialize append, reject malformed chains | [auditLog.test.ts](../test/auditLog.test.ts); four-process/48-entry test in [audit-closure.test.ts](../test/audit-closure.test.ts) |
| H8 | ReDoS, inconsistent limits, duplicate IDs | [customRules.ts](../src/customRules.ts), [customRegexWorker.ts](../src/customRegexWorker.ts) | Worker timeout, 200-character limit, duplicate rejection | [customRules.test.ts](../test/customRules.test.ts) timeout; [audit-closure.test.ts](../test/audit-closure.test.ts) exact 200/201 boundaries and duplicate IDs |
| M1 | Missing built-in risk weights | [rules.ts](../src/rules.ts) | Weights for all 14 rules | [reproducibility.test.ts](../test/reproducibility.test.ts) and [risk-score.test.ts](../test/risk-score.test.ts) |
| M2 | Regex definitions absent from fingerprint | [rules.ts](../src/rules.ts) | Hash actual RegExp representations | [audit-closure.test.ts](../test/audit-closure.test.ts) changes a regex in an isolated module copy and asserts fingerprint changes |
| M3 | Policy task/custom-rule/risk errors | [core.ts](../src/tools/core.ts), [analysis.ts](../src/tools/analysis.ts), [policy.ts](../src/policy.ts) | Enforce custom matches and thresholds with detected task type | Handler matrix: advisory/enforce, task scope, blocking/nonblocking, 39/40/41 risk scores; optimize/approve/pre-flight tests |
| M4 | Schema defaults mask configured target | [core.ts](../src/tools/core.ts), [analysis.ts](../src/tools/analysis.ts) | Optional schema values; resolve stored defaults | Handler and stdio tests; explicit override; cost/routing target tests |
| M5 | Profile defaults masked | [types.ts](../src/types.ts), [analysis.ts](../src/tools/analysis.ts) | Resolve optional sensitivities through profile | All five profiles with omitted/low/high budget sensitivities compared with routing engine |
| M6 | Strictness, threshold zero | [core.ts](../src/tools/core.ts), [lint-cli.ts](../src/lint-cli.ts) | Nullish-aware threshold resolution | Handler threshold 0 and strict-default cases; CLI config threshold tests; policy boundary tests |
| M7 | OpenAI checklist misses sections | [scorer.ts](../src/scorer.ts) | Recognize OpenAI labels | [scorer.test.ts](../test/scorer.test.ts) OpenAI regression |
| M8 | Compression index drift | [compiler.ts](../src/compiler.ts) | Recompute protection at each stage | Combined pipeline fixture, preserved middle line/code/comment; zone and invariance suites |
| M9 | H4 stub-collapse default inverted | [compiler.ts](../src/compiler.ts) | Explicit opt-in | [compiler.test.ts](../test/compiler.test.ts) disabled/enabled comparison |
| M10 | H5 zones and marker placement | [compiler.ts](../src/compiler.ts) | Keep zones; mark first omitted section | Combined aggressive fixture asserts protected content and marker before preserved middle |
| M11 | Unicode marker/warning loss | [preservePatterns.ts](../src/preservePatterns.ts), [compiler.ts](../src/compiler.ts) | Preserve ellipsis markers; expose pipeline warnings | [audit-closure.test.ts](../test/audit-closure.test.ts) Unicode marker and oversized-pattern warning propagation |
| M12 | Decomposition hint wrong signal | [analysis.ts](../src/tools/analysis.ts) | Use emitted multi_part_count | Handler test checks emitted count against hint |
| M13 | Double-counted context and wrong savings | [api.ts](../src/api.ts), [core.ts](../src/tools/core.ts) | Estimate compiled text once; monetary catalog delta | Direct API cost equivalence and persisted statistics delta test |
| M14 | Division by zero | [deltas.ts](../src/deltas.ts) | Guard denominator | [deltas.test.ts](../test/deltas.test.ts) zero-token formatting |
| M15 | License signature TypeError | [license.ts](../src/license.ts) | Validate type before decoding | [license.test.ts](../test/license.test.ts) malformed-signature regression |
| L1 | Enterprise omitted from storage tier logic | [localFs.ts](../src/storage/localFs.ts) | Correct compatibility classification | [audit-closure.test.ts](../test/audit-closure.test.ts) enterprise eligibility |
| L2 | Infinity serialization | [admin.ts](../src/tools/admin.ts), [localFs.ts](../src/storage/localFs.ts) | Serialize unlimited limits as null | Handler JSON tests; session export suite |
| L3 | Null license semantics | [localFs.ts](../src/storage/localFs.ts) | Correct empty-license behavior | Real license_status handler and stdio tests |
| L4 | Shared ephemeral map | [localFs.ts](../src/storage/localFs.ts) | Instance-owned sessions | Two-storage-instance isolation assertion |
| L5 | Config writes without mutex | [localFs.ts](../src/storage/localFs.ts) | Lock writes; do not mutate on contention | Hold config lock and compare file bytes after attempted update |
| L6 | Predictable temp files | [localFs.ts](../src/storage/localFs.ts), [sessionHistory.ts](../src/sessionHistory.ts) | Exclusive random temp files and restrictive permissions | Symlink victim remains unchanged; lifecycle/custom-rule permission and atomic-write tests |
| L7 | Empty sanitized session ID | [sessionHistory.ts](../src/sessionHistory.ts) | Reject empty ID | [security.test.ts](../test/security.test.ts) |
| L8 | Zero-day purge ignored | [sessionHistory.ts](../src/sessionHistory.ts) | Distinguish zero from absence | Zero-day dry-run assertions and lifecycle suite |
| L9 | Export misses context/complexity/custom risk | [sessionHistory.ts](../src/sessionHistory.ts) | Recompute metadata with stored context/task/custom rules | Export regression asserts context, complexity, applied rule and computed risk |
| L10 | Corrupt hook settings overwritten | [lint-cli.ts](../src/lint-cli.ts) | Only ENOENT permits a new settings object | Generated-hook test preserves malformed settings byte-for-byte |
| L11 | Literal newline output | [lint-cli.ts](../src/lint-cli.ts) | Emit actual newline | Hook uninstall output assertion |
| L12 | CLI threshold/enforcement ignored | [lint-cli.ts](../src/lint-cli.ts) | Apply config and policy before checks | CLI threshold-zero and custom BLOCKING enforcement tests |
| L13 | Custom-rule data directory ignored | [customRules.ts](../src/customRules.ts) | Honor PCP_DATA_DIR | CLI reads rules from isolated directory; default-instance isolation regression |
| L14 | CLI target ignores config | [lint-cli.ts](../src/lint-cli.ts) | Resolve configured target | CLI optimize returns configured OpenAI target |
| L15 | Whitespace/minified token estimates | [tokenizer.ts](../src/tokenizer.ts) | Empty handling and character floor | Whitespace-zero and dense 4,000-character fixture |
| L16 | Stable serialization escaping/cycles | [constants.ts](../src/constants.ts) | Valid escaping; reject cycles | [constants.test.ts](../test/constants.test.ts) dedicated assertions |
| L17 | Pruner regex injection/boundaries | [pruner.ts](../src/pruner.ts) | Escape keywords | Hostile bracket, wildcard, literal-dot and word-boundary fixtures |
| L18 | Invalid policy risk dimension | [policy.ts](../src/policy.ts) | Remove incorrect label | Policy metadata property assertion |
| L19 | Unreachable routing override | [estimator.ts](../src/estimator.ts) | Remove dead branch | Direct small-tier selection assertion; routing suite |
| L20 | Inaccurate security claims | [SECURITY.md](../SECURITY.md) | Scope SECURITY.md to actual behavior | Source review and security-claim regression; website copy updated |
| L21 | Duplicate SAST traversal | [security-sast.mjs](../scripts/security-sast.mjs) | Scan root once | Nested synthetic-secret fixture produces exactly one finding |

## Open-source cleanup

The engine retains legacy license/tier metadata API shapes for existing clients. These fields do not gate features. Renewal and purchase prompts were removed from live license handlers. All four legacy tier values are tested through real governance/config-lock/custom-rule handlers to ensure access remains available.

The website removes the unused enterprise license gate, key verification and automatic passphrase derivation, session-auth bar, paid feature badges, license-status quick command, quota command and unused gate styles. Optional implementation/support services remain clearly separate from the Apache-2.0 software. Historical commercial implementation notes are labeled historical.

New website regressions cover initial load with damaged local storage, optimizer/policy/lock/session command generation, pattern boundaries, duplicate IDs, persistence/export/removal, valid/tampered audit chains and malformed-line rejection. They are required by the website GitHub workflow.

## Release and live verification

Local engine suite: 878 tests passed across 168 suites. Focused additions: 25 audit-closure tests and one real stdio MCP test. Website checks: eight passed (four governance workflows and four HTML security regressions). Dependency audit: zero vulnerabilities. SAST: zero warnings. Obsolete simulated paid-tier tests were replaced by real handler tests; total suite counts reflect that replacement.

Verified release source: `f6644e16441b4c0dba0baffdb5a3f46d20705af8` (`v5.4.6`). Website source for the runtime/browser verification below: `36952a6665e391b9fe15f2fb2d281cc265ecd193` (before the documentation follow-up).

| Surface | Result | Evidence |
|---|---|---|
| Engine CI | Passed on Node 20 and 22, including tarball installation | [CI run](https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372401) |
| Action self-test | Passed | [Run](https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372475) |
| CodeQL | Passed; reviewed alert dispositions listed below | [Run](https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904372765) |
| Release publisher and published MCP workflows | Passed | [Run](https://github.com/rishi-banerjee1/prompt-control-plane/actions/runs/46904790604) |
| GitHub release | 5.4.6 tarball and MCP bundle published | [Release](https://github.com/rishi-banerjee1/prompt-control-plane/releases/tag/v5.4.6) |
| Official MCP Registry | 5.4.6 active; checksum agrees with source and release | [Registry version](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/5.4.6) |
| Marketplace | Release and README references agree with 5.4.6 | Engine and website public-surface scripts passed |
| Website CI | Eight tests, tooling audit and release-surface checks passed | [Run](https://github.com/rishi-banerjee1/pcp-website-docs/actions/runs/46906415821) |
| Website deployment | Production updated | [Deployment](https://96ab2e91.getpcp.pages.dev), [production console](https://getpcp.site/admin) |

Published MCP SHA-256: `4babc18ec4afc997586d3331495e704494cac5e48dfdfbb457fce99c3b36b4e5`.

The published verifier compared 37 runtime JavaScript files with the release tag, initialized a real stdio client, discovered all 20 tools, and passed configured-target, optimize, persisted multi-turn refinement, threshold-zero, list-session and export-session checks. Its data directory was temporary and removed after verification.

Live browser checks on production passed: no paid gate; optimizer and policy command generation; audit toggle; lock/unlock command generation using a synthetic passphrase; zero-day session dry-run command; 200-character rule acceptance; 201-character and duplicate-ID rejection; reload persistence; actual JSON download and validation by the engine schema; rule removal; verification of a real engine-generated audit line; detection of a tampered entry; outcome filtering; and rejection of malformed line 2 with hidden stale results. Browser error logs were empty after these checks. Synthetic rules and downloads were removed.

Native JavaScript validation alerts initially stalled the browser-control transport. They were replaced with accessible inline feedback and the rejection workflows were retested successfully; this is resolved, not an outstanding product blocker.

The original 5.4.5 publication run failed its checksum gate. Its release notes and website history explicitly mark it superseded. The final 5.4.6 run passed the new pre-publication checksum gate and all post-publication checks. No tag or registry version was rewritten.

## External exclusions and limits

- npm remains 5.3.3, explicitly excluded. Publishing requires the unavailable package-owning account; no claim of npm version parity is made.
- The earlier GitHub MCP Registry onboarding discussion was closed as the wrong submission forum. GitHub publication instructions direct maintainers to email partnerships@github.com. The [5.4.6 request and verification packet](GITHUB_MCP_CATALOG_REQUEST.md) was sent by the maintainer, as confirmed in chat. GitHub receipt and its December 4, 2026 README review were verified in the maintainer’s mailbox on 2026-12-05. The requested README changes are addressed; the maintainer confirmed sending the edited follow-up reply on 2026-12-05. GitHub approval was received on 2026-12-08. The earlier publication wait is resolved; see the live catalog verification below. The official MCP Registry is a separate verified distribution channel.
- CodeQL alert 36 was corrected by requiring an explicit validated version and constant URL construction. Alerts 37 and 38 record a scoped mitigation for the intentional download to an exclusive private temporary file, after checksum verification against immutable release metadata. No production rule is disabled.
- CodeQL alert 35 is an intentional catastrophic-regex timeout fixture, dismissed as used in tests; production scanning remains enabled.
- Hash chaining cannot prove that a trailing suffix was deleted without a separately trusted checkpoint. Documentation states this limitation.
- CI runs Linux on Node 20/22. The release is not claimed to have been interactively tested in every MCP desktop client or operating system.

## Documentation follow-up

The 5.4.6 catalog request now includes the official submission route, package identity, runtime/auth/data handling, immutable release metadata, checksum, CI and published-bundle evidence, and explicit npm exclusion. Developer documentation adds MCPB installation, version-pinned stdio setup for VS Code, release verification, distribution status, PCP_DATA_DIR isolation, and corrected storage-health semantics. The follow-up also refreshes stale JSON-LD CSP hashes for the homepage and comparison page, and makes the existing HTML/CSP scanner mandatory in website CI. Local verification passed: eight website tests, HTML/CSP scan with zero warnings, and both repositories’ public release-surface checks. Added gates check the current MCPB URL/checksum and submission packet links. No v5.4.6 artifact or runtime behavior was changed.

## GitHub catalog review follow-up

Verified 2026-12-05: GitHub acknowledged the submitted request and asked for all tool descriptions, client configuration and usage, and explicit package/version details. The README now documents all 20 tools, both client configuration formats, optional local data isolation, a pre_flight example, and MCPB 5.4.6 versus manual tarball and historical npm distribution. Publication-process notes now live outside the MCP usage section. The [review request mapping](GITHUB_MCP_CATALOG_REQUEST.md#github-review-follow-up) records every requested item and its verification. The maintainer confirmed sending the edited follow-up reply on 2026-12-05. Catalog review is now approved; public catalog publication remains an external gate. npm remains excluded.

Follow-up verification: the transport regression passed after comparing the full README tool inventory with real discovery, parsing both configuration examples, and calling the documented pre_flight arguments. A separate smoke test checked the tarball SHA-256, compared all 37 runtime JavaScript files against release source f6644e16441b4c0dba0baffdb5a3f46d20705af8, and initialized the verified local tarball through npx with only PATH and temporary PCP_DATA_DIR supplied. Initialization, discovery of 20 tools, and pre_flight passed. The remote tarball was not executed with an inherited full environment. Website tests and HTML/CSP scan passed. Existing v5.4.6 release artifacts and checksums are unchanged.

## Cloudflare website configuration follow-up

Verified 2026-12-05. The separate website repository corrected an obsolete analytics-property token, restricted its single manual module beacon to production hostnames, and made theme storage failures non-fatal. Privacy documentation now distinguishes the local engine from aggregate website analytics. Every HTML page advertises machine-readable documentation; the homepage uses the documented version-pinned MCP invocation.

Cloudflare now uses Full (strict), minimum TLS 1.2, Always Use HTTPS, and browser caching that respects origin headers. HTTP/2, HTTP/3, TLS 1.3, IPv6, managed security rules and DDoS protection were already active. Search crawler access and existing AI-training restrictions are preserved. No paid AI service, security bypass or new analytics backend was enabled.

Website source c7cd465a5b51ebafdee5a9951b06a5f76a5e80cd passed 11 tests, HTML/CSP scan with zero warnings, dependency audit with zero vulnerabilities, and release-reference checks. [Website CI](https://github.com/rishi-banerjee1/pcp-website-docs/actions/runs/47526837027) passed. [Production deployment](https://45b3e948.getpcp.pages.dev) completed. A stale script cache entry was purged by exact URL; the production shared.js SHA-256 then matched committed source (80d947b0f47db880a22055e10ec4ad06edb8b56f162286d0f3d0b292a0b28777). Production homepage, privacy, docs, llms.txt, robots and sitemap returned 200; HTTP redirected to HTTPS. Browser inspection found exactly one canonical-property beacon and no warnings or errors. Security headers and training content signals remained present.

Limits: the provider dashboard still showed zero canonical-property visits immediately after deployment; ingestion is not yet confirmed. Historical traffic remains in the old property and is sampled. Install/download clicks and completed installations remain unmeasured because Cloudflare Web Analytics has no custom events. Paid Markdown for Agents and usage-billed Search for Agents were intentionally left disabled. npm is excluded, and GitHub catalog approval is verified; public listing publication remains pending. No v5.4.6 artifact was changed.

## Analytics ingestion and conversion follow-up

Verified 2026-12-06: the canonical getpcp.site Cloudflare Web Analytics property reports one visit and one page view in the last 24 hours. This resolves the ingestion uncertainty recorded above. That visit may be verification traffic; no organic-traffic or adoption conclusion is drawn.

The separate website repository has prepared first-party install/download intent collection on branch codex/website-conversion-tracking (source bb74b33). It adds direct release-asset links, successful install-command/configuration copy controls, aggregate reporting, and privacy disclosure. Its primary metric uses collected page views with a download click or successful install copy divided by page views from the same collector. Release-page interest is separate. No visitor IDs, cookies, IP addresses, query strings, raw referrers, clipboard contents or prompt data enter application storage. GPC/DNT, production-host restriction, verification isolation, cross-site rejection, payload bounds and active-collection retention are implemented.

Prepared verification: 20 website tests passed, including actual Cloudflare workerd execution with an isolated D1 binding, real SQLite aggregation and retention, invalid-request rejection, copy success/failure, navigation and reporting. The Function build, HTML/CSP scan, dependency audit and distribution-reference checks passed. Pinning Wrangler 4.171.0 resolves the earlier toolchain's high-severity ws advisory.

Activation is not complete. Automatic approval review rejected creation of the dedicated production D1 resource because it introduces persistent storage and operational effects. The maintainer subsequently rejected D1 on 2026-12-09; that design is abandoned. Workers Free was verified; no paid upgrade is proposed. The database has not been created, and click tracking is not deployed. Production binding, migration, deployment and browser-to-persisted-counter verification remain open. The prepared website analytics operations guide records definitions, privacy, reporting, rollback and this activation gate. Existing v5.4.6 artifacts are unchanged; npm remains excluded and GitHub catalog approval is verified; public listing publication remains pending.


## GitHub approval and public availability

Verified 2026-12-08: the approval email confirms PCP 5.4.6 is approved for inclusion. GitHub asks for 5 to 7 business days for the server to appear and says no reply or further action is needed. The review gate is closed. Public searches for pcp and Prompt Control Plane still return no results, so the public-listing gate remains open; no GitHub listing URL or install version can yet be verified.

The separate official MCP Registry entry remains active at 5.4.6. Its MCPB URL and SHA-256 match committed server.json and the submitted packet. README, website distribution table, homepage status, machine-readable documentation and the submission packet now distinguish approval from publication. The distribution status record and release gates preserve that distinction and flag new search results for listing/version verification. No release artifact, tag or npm package was changed. Conversion tracking remains the separate, undeployed draft awaiting explicit storage approval.


## Native analytics replacement without D1

On 2026-12-09, the maintainer rejected D1. Website PR #14 replaced that draft with Workers Analytics Engine and removed all database code and migrations before merge. The existing Free account’s native analytics feature was enabled without a paid upgrade. The Pages CONVERSIONS binding targets getpcp_conversions; preview has no binding.

The collector stores only allowlisted page/action/source categories, a traffic class, an action count and first-intent flag. It carries no visitor ID, IP address, raw URL/referrer, query string, clipboard content or prompt data. Cloudflare assigns timestamps and expires points after three months. Reports weight sampled points and distinguish install/download intent from completed installations. GPC/DNT, same-origin validation, bounded bodies, preview exclusion, successful-copy semantics and isolated verification traffic remain covered.

Verification: 22 website tests, workerd binding-contract coverage, Function build, HTML/CSP scan, dependency audit and public release-surface checks passed. The native service is remote-only, so local tests are not claimed as ingestion proof. Deployment https://6057d90e.getpcp.pages.dev is live at getpcp.site. Actual copy and MCPB download controls worked with no browser warnings/errors. Production accepts valid verification submissions (204), rejects public reads (405) and cross-site submissions (403); the preview URL rejects collection (404). The deployed binding was checked against the expected dataset. Native recorded-event readback was subsequently verified in the existing signed-in Cloudflare Analytics Engine Studio: the getpcp_conversions dataset returned browser page_view, install_copy (cli) and download_click (mcpb) records. Subsequent native readback also confirmed MCP configuration and curl copies plus the CLI tarball download, covering every exposed format. The exact sampling-weighted report query ran successfully. The first verification batch included one separate synthetic API probe; the production-filtered query returned zero rows at verification, and no customer-adoption conclusion is drawn. The CLI login lacks Analytics SQL Read permission, but dashboard reporting works without a new credential. No token was created or permission expanded automatically.

GitHub catalog searches for pcp and Prompt Control Plane were repeated on 2026-12-09 and still returned zero results. Approval remains verified, publication pending within GitHub’s stated 5 to 7 business days. Official MCP Registry and release artifacts remain 5.4.6; npm is excluded.


## Live GitHub MCP catalog verification

Verified 2026-12-19: [Prompt Control Plane](https://github.com/mcp/rishi-banerjee1/pcp-engine) is publicly listed. Both pcp and Prompt Control Plane searches return io.github.rishi-banerjee1/pcp-engine. The detail page’s raw server metadata is active at 5.4.6 and matches committed server.json for repository, MCPB artifact URL, SHA-256 and local stdio transport. The GitHub Action Marketplace is a separate distribution surface and remains at v5.4.6.

README, distribution status, submission follow-up and the separate website now link the live catalog. Earlier dated pending-publication entries record historical checks and are superseded by this verification. CI now checks exact discovery identity and detail metadata, with regressions rejecting unrelated results and incorrect versions, repositories, artifacts, checksums and transports. No release artifact, tag, runtime, D1 resource or npm package was changed.
