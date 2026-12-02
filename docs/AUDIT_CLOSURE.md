# Audit closure: 5.4.6

Status: all local regression and security gates passed; public release verification in progress. This file is updated with final evidence after publication.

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

| ID | Finding | Fix | Verification |
|---|---|---|---|
| H1 | Stateful regex detection | Stateless/repeatable analysis | api.test.ts repeatability; SAST regex-state guard |
| H2 | Lock replacement and verifier leak | Reject active-lock replacement; omit verifier | admin.test.ts real handlers |
| H3 | Split session storage paths | Unified filenames and sessions directory | storage.test.ts roundtrip; session lifecycle/history suites |
| H4 | Refinement loses answers and edits | Persist answers and accumulated edits | audit-closure.test.ts repeated refinement and disk reload; mcp-transport.test.ts |
| H5 | Hook schema and exit handling | Parse results[0], warn-only and explicit threshold | Execute generated hook on passing and failing prompts in audit-closure.test.ts |
| H6 | Action injection, output capture and refs | Environment inputs, stderr separation, random delimiter, supported refs | Executed Action-shell matrix in audit-closure.test.ts; Action self-test and SAST across composite and workflow run blocks |
| H7 | Concurrent audit writes and fail-open verify | Lock, reread chain head, serialize append, reject malformed chains | auditLog.test.ts; four-process/48-entry test in audit-closure.test.ts |
| H8 | ReDoS, inconsistent limits, duplicate IDs | Worker timeout, 200-character limit, duplicate rejection | customRules.test.ts timeout; audit-closure.test.ts exact 200/201 boundaries and duplicate IDs |
| M1 | Missing built-in risk weights | Weights for all 14 rules | reproducibility.test.ts and risk-score.test.ts |
| M2 | Regex definitions absent from fingerprint | Hash actual RegExp representations | audit-closure.test.ts changes a regex in an isolated module copy and asserts fingerprint changes |
| M3 | Policy task/custom-rule/risk errors | Enforce custom matches and thresholds with detected task type | Handler matrix: advisory/enforce, task scope, blocking/nonblocking, 39/40/41 risk scores; optimize/approve/pre-flight tests |
| M4 | Schema defaults mask configured target | Optional schema values; resolve stored defaults | Handler and stdio tests; explicit override; cost/routing target tests |
| M5 | Profile defaults masked | Resolve optional sensitivities through profile | All five profiles with omitted/low/high budget sensitivities compared with routing engine |
| M6 | Strictness, threshold zero | Nullish-aware threshold resolution | Handler threshold 0 and strict-default cases; CLI config threshold tests; policy boundary tests |
| M7 | OpenAI checklist misses sections | Recognize OpenAI labels | scorer.test.ts OpenAI regression |
| M8 | Compression index drift | Recompute protection at each stage | Combined pipeline fixture, preserved middle line/code/comment; zone and invariance suites |
| M9 | H4 stub-collapse default inverted | Explicit opt-in | compiler.test.ts disabled/enabled comparison |
| M10 | H5 zones and marker placement | Keep zones; mark first omitted section | Combined aggressive fixture asserts protected content and marker before preserved middle |
| M11 | Unicode marker/warning loss | Preserve ellipsis markers; expose pipeline warnings | audit-closure.test.ts Unicode marker and oversized-pattern warning propagation |
| M12 | Decomposition hint wrong signal | Use emitted multi_part_count | Handler test checks emitted count against hint |
| M13 | Double-counted context and wrong savings | Estimate compiled text once; monetary catalog delta | Direct API cost equivalence and persisted statistics delta test |
| M14 | Division by zero | Guard denominator | deltas.test.ts zero-token formatting |
| M15 | License signature TypeError | Validate type before decoding | license.test.ts malformed-signature regression |
| L1 | Enterprise omitted from storage tier logic | Correct compatibility classification | audit-closure.test.ts enterprise eligibility |
| L2 | Infinity serialization | Serialize unlimited limits as null | Handler JSON tests; session export suite |
| L3 | Null license semantics | Correct empty-license behavior | Real license_status handler and stdio tests |
| L4 | Shared ephemeral map | Instance-owned sessions | Two-storage-instance isolation assertion |
| L5 | Config writes without mutex | Lock writes; do not mutate on contention | Hold config lock and compare file bytes after attempted update |
| L6 | Predictable temp files | Exclusive random temp files and restrictive permissions | Symlink victim remains unchanged; lifecycle/custom-rule permission and atomic-write tests |
| L7 | Empty sanitized session ID | Reject empty ID | security.test.ts |
| L8 | Zero-day purge ignored | Distinguish zero from absence | Zero-day dry-run assertions and lifecycle suite |
| L9 | Export misses context/complexity/custom risk | Recompute metadata with stored context/task/custom rules | Export regression asserts context, complexity, applied rule and computed risk |
| L10 | Corrupt hook settings overwritten | Only ENOENT permits a new settings object | Generated-hook test preserves malformed settings byte-for-byte |
| L11 | Literal newline output | Emit actual newline | Hook uninstall output assertion |
| L12 | CLI threshold/enforcement ignored | Apply config and policy before checks | CLI threshold-zero and custom BLOCKING enforcement tests |
| L13 | Custom-rule data directory ignored | Honor PCP_DATA_DIR | CLI reads rules from isolated directory; default-instance isolation regression |
| L14 | CLI target ignores config | Resolve configured target | CLI optimize returns configured OpenAI target |
| L15 | Whitespace/minified token estimates | Empty handling and character floor | Whitespace-zero and dense 4,000-character fixture |
| L16 | Stable serialization escaping/cycles | Valid escaping; reject cycles | constants.test.ts dedicated assertions |
| L17 | Pruner regex injection/boundaries | Escape keywords | Hostile bracket, wildcard, literal-dot and word-boundary fixtures |
| L18 | Invalid policy risk dimension | Remove incorrect label | Policy metadata property assertion |
| L19 | Unreachable routing override | Remove dead branch | Direct small-tier selection assertion; routing suite |
| L20 | Inaccurate security claims | Scope SECURITY.md to actual behavior | Source review and security-claim regression; website copy updated |
| L21 | Duplicate SAST traversal | Scan root once | Nested synthetic-secret fixture produces exactly one finding |

## Open-source cleanup

The engine retains legacy license/tier metadata API shapes for existing clients. These fields do not gate features. Renewal and purchase prompts were removed from live license handlers. All four legacy tier values are tested through real governance/config-lock/custom-rule handlers to ensure access remains available.

The website removes the unused enterprise license gate, key verification and automatic passphrase derivation, session-auth bar, paid feature badges, license-status quick command, quota command and unused gate styles. Optional implementation/support services remain clearly separate from the Apache-2.0 software. Historical commercial implementation notes are labeled historical.

New website regressions cover initial load with damaged local storage, optimizer/policy/lock/session command generation, pattern boundaries, duplicate IDs, persistence/export/removal, valid/tampered audit chains and malformed-line rejection. They are required by the website GitHub workflow.

## Release and live verification

Local engine suite: 878 tests passed across 168 suites. Focused additions: 25 audit-closure tests and one real stdio MCP test. Website checks: eight passed (four governance workflows and four HTML security regressions). Dependency audit: zero vulnerabilities. SAST: zero warnings. Obsolete simulated paid-tier tests were replaced by real handler tests; total suite counts reflect that replacement.

Public release and live-browser results are recorded here after publication.

## External exclusions and limits

- npm remains 5.3.3, explicitly excluded. Publishing requires the unavailable package-owning account; no claim of npm version parity is made.
- The earlier GitHub MCP Registry onboarding discussion was closed as the wrong submission forum. GitHub publication instructions require a separate inclusion request; no third-party message was sent. Catalog inclusion is unconfirmed. The official MCP Registry is a separate verified distribution channel.
- CodeQL alert 36 was corrected by requiring an explicit validated version and constant URL construction. Alert 37 records a scoped mitigation for the intentional download to an exclusive private temporary file, after checksum verification against immutable release metadata. No production rule is disabled.
- CodeQL alert 35 is an intentional catastrophic-regex timeout fixture, dismissed as used in tests; production scanning remains enabled.
- Hash chaining cannot prove that a trailing suffix was deleted without a separately trusted checkpoint. Documentation states this limitation.
- Cross-platform CI runs Linux on Node 20/22. The release is not claimed to have been interactively tested in every MCP desktop client or operating system.
