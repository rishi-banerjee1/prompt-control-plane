// constants.ts — Frozen configuration values for compression, pruning, and rules.
// These values are locked and must not change without explicit version bump + communication.
// ─── Compression Heuristics ────────────────────────────────────────────────────
/** Maximum line number to scan for license/header blocks (H2). */
export const LICENSE_SCAN_LINES = 40;
/** Strong legal tokens that must be present to trigger license removal. */
export const STRONG_LEGAL_TOKENS = /copyright|licensed under|spdx|apache|mit|gpl/i;
/** Maximum character length for JSON whole-input detection. */
export const JSON_MAX_CHARS = 200_000;
// ─── Tool Pruning ─────────────────────────────────────────────────────────────
/** Default threshold for pruning tools (0-100 relevance score). */
export const PRUNE_THRESHOLD = 15;
/** Maximum number of signals to consider in pruner scoring (cap to avoid explosion). */
export const SIGNALS_CAP = 10;
/** Task type keywords for pruner relevance matching (common tool/task overlaps). */
export const TASK_TOOL_KEYWORDS = {
    code_change: ['refactor', 'optimize', 'improve', 'performance'],
    debug: ['bug', 'error', 'crash', 'broken', 'failing', 'issue'],
    create: ['build', 'write', 'implement', 'add', 'new'],
    refactor: ['clean', 'reorganize', 'modernize', 'restructure'],
    review: ['check', 'audit', 'assess', 'examine', 'analyze'],
    writing: ['blog', 'article', 'email', 'slack', 'post', 'document'],
    research: ['investigate', 'explore', 'understand', 'survey'],
};
/** Tools that should always be considered relevant (never pruned). */
export const ALWAYS_RELEVANT_TOOLS = new Set(['search', 'read', 'write', 'edit', 'bash']);
/** Task-type-specific tools that are high-confidence matches. */
export const TASK_REQUIRED_TOOLS = {
    code_change: ['read', 'edit', 'bash'],
    debug: ['bash', 'read'],
    create: ['write', 'edit'],
    review: ['read'],
    writing: ['write'],
};
/** Negative signals: tools to deprioritize for specific task types. */
export const TASK_NEGATIVE_TOOLS = {
    writing: ['bash', 'debugger'],
    research: ['edit', 'bash'],
};
// ─── Risk Rules ───────────────────────────────────────────────────────────────
/** Token budget threshold for "mismatch" detection (per tier). */
export const TIER_TOKEN_BUDGETS = {
    small: 16_000,
    medium: 32_000,
    large: 64_000,
    default: 20_000,
};
/** Stopwords to exclude from intent overlap scoring (prevent inflated signals). */
export const STOPWORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'is', 'are', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'must', 'can', 'this', 'that', 'these', 'those',
]);
// ─── Deterministic Serialization ──────────────────────────────────────────────
/**
 * Stable stringify for tool definitions: sorted keys, no whitespace, deterministic.
 * Used by pruner for consistent tokens_saved estimation.
 * Must produce identical output across runs for the same object.
 *
 * @param obj Object to stringify
 * @returns Deterministic JSON string (no whitespace)
 */
export function stableStringify(obj) {
    const ancestors = new Set();
    const visit = (value, inArray = false) => {
        if (value === null)
            return 'null';
        if (typeof value !== 'object') {
            const encoded = JSON.stringify(value);
            return encoded === undefined ? (inArray ? 'null' : undefined) : encoded;
        }
        if (ancestors.has(value))
            throw new TypeError('Cannot stable-stringify a circular structure');
        ancestors.add(value);
        let result;
        if (Array.isArray(value)) {
            result = `[${value.map((item) => visit(item, true) ?? 'null').join(',')}]`;
        }
        else {
            const record = value;
            const pairs = Object.keys(record).sort().flatMap((key) => {
                const encoded = visit(record[key]);
                return encoded === undefined ? [] : [`${JSON.stringify(key)}:${encoded}`];
            });
            result = `{${pairs.join(',')}}`;
        }
        ancestors.delete(value);
        return result;
    };
    return visit(obj) ?? '';
}
//# sourceMappingURL=constants.js.map