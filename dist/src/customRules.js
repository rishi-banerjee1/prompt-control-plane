// customRules.ts — Custom rule management for v3.2.1 + save support (v4.1)
// File-based loading, saving, validation, deterministic hashing, rule evaluation
import * as fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import * as path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { platform, homedir } from 'node:os';
import { log } from './logger.js';
// ─── Constants ─────────────────────────────────────────────────────────────
const DEFAULT_DATA_DIR = process.env.PCP_DATA_DIR
    ? path.resolve(process.env.PCP_DATA_DIR)
    : path.join(homedir(), '.prompt-control-plane');
const MAX_RULES = 25;
const MAX_PATTERN_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_ID_LENGTH = 64;
const ID_REGEX = /^[a-z][a-z0-9_]{0,63}$/;
const VALID_APPLIES_TO = ['code', 'prose', 'all'];
const VALID_SEVERITY = ['BLOCKING', 'NON-BLOCKING'];
const VALID_RISK_DIMENSIONS = ['hallucination', 'constraint', 'underspec', 'scope'];
// ─── ReDoS Protection ─────────────────────────────────────────────────────
/**
 * Basic ReDoS protection: reject patterns with common catastrophic backtracking indicators.
 * Checks for nested quantifiers, overlapping alternations, and excessive backtracking patterns.
 * This is a heuristic — not 100% but catches the most common attack vectors.
 */
function isSafeRegex(pattern) {
    // Reject nested quantifiers: (a+)+ , (a*)* , (a+)* , etc.
    if (/(\(.*[+*].*\))[+*{]/.test(pattern)) {
        return { safe: false, reason: 'Nested quantifiers detected (potential ReDoS)' };
    }
    // Reject overlapping alternations with quantifiers: (a|a)+
    if (/\(([^)]*\|[^)]*)\)[+*{]/.test(pattern)) {
        const inner = pattern.match(/\(([^)]*\|[^)]*)\)[+*{]/);
        if (inner) {
            const alternatives = inner[1].split('|');
            // Check if any alternatives could match the same input
            if (alternatives.length > 5) {
                return { safe: false, reason: 'Too many alternations with quantifier (potential ReDoS)' };
            }
        }
    }
    // Reject excessive backtracking: .* followed by .* or .+ followed by .+
    const starCount = (pattern.match(/\.\*/g) || []).length;
    const plusCount = (pattern.match(/\.\+/g) || []).length;
    if (starCount + plusCount > 3) {
        return { safe: false, reason: 'Excessive wildcards with quantifiers (potential ReDoS)' };
    }
    // Reject very long patterns that may hide complexity
    if (pattern.length > 200) {
        return { safe: false, reason: 'Pattern too complex (>200 chars for safety)' };
    }
    return { safe: true };
}
/**
 * Execute a regex test with a time limit to prevent ReDoS at runtime.
 * Falls back to false (no match) on timeout.
 */
function safeRegexTest(pattern, input, timeoutMs = 100) {
    return new Promise((resolve) => {
        const worker = new Worker(new URL('./customRegexWorker.js', import.meta.url), {
            workerData: { pattern, input },
        });
        let settled = false;
        const finish = (matched) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            void worker.terminate();
            resolve(matched);
        };
        const timer = setTimeout(() => {
            log.warn('customRules', `Regex exceeded ${timeoutMs}ms and was terminated: ${pattern.slice(0, 50)}`);
            finish(false);
        }, timeoutMs);
        worker.once('message', (matched) => finish(matched === true));
        worker.once('error', () => finish(false));
        worker.once('exit', (code) => { if (code !== 0)
            finish(false); });
    });
}
// ─── Custom Rules Manager ──────────────────────────────────────────────────
export class CustomRulesManager {
    dataDir;
    constructor(dataDir) {
        this.dataDir = dataDir || DEFAULT_DATA_DIR;
    }
    /**
     * Load custom rules from disk and validate.
     * Returns sorted by ID, filtered (max 25), with invalid rules skipped.
     */
    async loadRules() {
        try {
            await fs.mkdir(this.dataDir, { recursive: true });
            const filePath = path.join(this.dataDir, 'custom-rules.json');
            const data = await fs.readFile(filePath, 'utf8');
            const config = JSON.parse(data);
            if (!Array.isArray(config.rules)) {
                log.warn('customRules', 'Invalid config: rules is not an array');
                return [];
            }
            // Validate and filter
            const validRules = [];
            for (const rule of config.rules) {
                const validation = this.validateRule(rule);
                if (validation.valid) {
                    validRules.push(rule);
                }
                else {
                    log.warn('customRules', `Skipping invalid rule (${rule.id}):`, validation.errors.join('; '));
                }
            }
            // Apply hard cap
            if (validRules.length > MAX_RULES) {
                log.warn('customRules', `Loaded ${validRules.length} rules, capping at ${MAX_RULES}`);
                validRules.length = MAX_RULES;
            }
            // Sort by ID for determinism
            validRules.sort((a, b) => a.id.localeCompare(b.id));
            log.debug('customRules', `Loaded ${validRules.length} rules from ${filePath}`);
            return validRules;
        }
        catch (err) {
            if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
                // File doesn't exist — normal case
                log.debug('customRules', 'No custom-rules.json found (not an error)');
                return [];
            }
            log.error('customRules', 'loadRules failed:', err instanceof Error ? err.message : String(err));
            return [];
        }
    }
    /**
     * Validate a single rule object.
     * Returns { valid: bool, errors: string[] }
     */
    validateRule(rule) {
        const errors = [];
        // ID validation
        if (!rule.id || typeof rule.id !== 'string') {
            errors.push('ID is required and must be a string');
        }
        else if (rule.id.length > MAX_ID_LENGTH) {
            errors.push(`ID max ${MAX_ID_LENGTH} chars`);
        }
        else if (!ID_REGEX.test(rule.id)) {
            errors.push(`ID must match regex ^[a-z][a-z0-9_]{0,63}$ (got: ${rule.id})`);
        }
        // Description validation
        if (!rule.description || typeof rule.description !== 'string') {
            errors.push('Description is required and must be a string');
        }
        else if (rule.description.length > MAX_DESCRIPTION_LENGTH) {
            errors.push(`Description max ${MAX_DESCRIPTION_LENGTH} chars`);
        }
        // Pattern validation
        if (!rule.pattern || typeof rule.pattern !== 'string') {
            errors.push('Pattern is required and must be a string');
        }
        else if (rule.pattern.length > MAX_PATTERN_LENGTH) {
            errors.push(`pattern max ${MAX_PATTERN_LENGTH} chars`);
        }
        else {
            try {
                new RegExp(rule.pattern);
            }
            catch {
                errors.push(`Pattern is not a valid regex: ${rule.pattern}`);
            }
            // ReDoS safety check
            const safetyCheck = isSafeRegex(rule.pattern);
            if (!safetyCheck.safe) {
                errors.push(`Pattern rejected: ${safetyCheck.reason}`);
            }
        }
        // Negative pattern validation (optional)
        if (rule.negative_pattern) {
            if (typeof rule.negative_pattern !== 'string') {
                errors.push('Negative pattern must be a string');
            }
            else if (rule.negative_pattern.length > MAX_PATTERN_LENGTH) {
                errors.push(`Negative pattern max ${MAX_PATTERN_LENGTH} chars`);
            }
            else {
                try {
                    new RegExp(rule.negative_pattern);
                }
                catch {
                    errors.push(`Negative pattern is not a valid regex: ${rule.negative_pattern}`);
                }
                // ReDoS safety check
                const negSafetyCheck = isSafeRegex(rule.negative_pattern);
                if (!negSafetyCheck.safe) {
                    errors.push(`Negative pattern rejected: ${negSafetyCheck.reason}`);
                }
            }
        }
        // applies_to validation
        if (!VALID_APPLIES_TO.includes(rule.applies_to)) {
            errors.push(`applies_to must be one of: ${VALID_APPLIES_TO.join(', ')}`);
        }
        // severity validation
        if (!VALID_SEVERITY.includes(rule.severity)) {
            errors.push(`severity must be one of: ${VALID_SEVERITY.join(', ')}`);
        }
        // risk_dimension validation
        if (!VALID_RISK_DIMENSIONS.includes(rule.risk_dimension)) {
            errors.push(`risk_dimension must be one of: ${VALID_RISK_DIMENSIONS.join(', ')}`);
        }
        // risk_weight validation
        if (typeof rule.risk_weight !== 'number' || !Number.isInteger(rule.risk_weight)) {
            errors.push('risk_weight must be an integer');
        }
        else if (rule.risk_weight < 1 || rule.risk_weight > 25) {
            errors.push(`risk_weight must be 1-25 (got: ${rule.risk_weight})`);
        }
        return {
            valid: errors.length === 0,
            errors,
        };
    }
    /**
     * Evaluate a rule against a prompt.
     * Returns RuleMatch or null if rule doesn't apply to task type or doesn't match.
     */
    async evaluateRule(rule, prompt, taskType) {
        try {
            // Check applies_to scope
            if (!this.ruleAppliesToTaskType(rule, taskType)) {
                return null;
            }
            // Compile regexes (try/catch for safety)
            let patternRegex;
            try {
                patternRegex = new RegExp(rule.pattern);
            }
            catch (err) {
                return {
                    rule_id: `custom_${rule.id}`,
                    matched: false,
                    description: rule.description,
                    severity: rule.severity,
                    error: `Pattern compilation failed: ${err instanceof Error ? err.message : String(err)}`,
                };
            }
            // Check if pattern matches (with ReDoS-safe execution)
            const patternMatches = await safeRegexTest(patternRegex.source, prompt);
            if (!patternMatches) {
                return null; // Pattern didn't match, rule doesn't apply
            }
            // Check negative pattern (if present)
            if (rule.negative_pattern) {
                let negRegex;
                try {
                    negRegex = new RegExp(rule.negative_pattern);
                }
                catch (err) {
                    return {
                        rule_id: `custom_${rule.id}`,
                        matched: false,
                        description: rule.description,
                        severity: rule.severity,
                        error: `Negative pattern compilation failed: ${err instanceof Error ? err.message : String(err)}`,
                    };
                }
                // Negative pattern match means rule does NOT apply (with ReDoS-safe execution)
                if (await safeRegexTest(negRegex.source, prompt)) {
                    return null;
                }
            }
            // Rule matched!
            return {
                rule_id: `custom_${rule.id}`,
                matched: true,
                description: rule.description,
                severity: rule.severity,
                custom_weight: rule.risk_weight,
                risk_dimension: rule.risk_dimension,
            };
        }
        catch (err) {
            log.error('customRules', `evaluateRule failed (${rule.id}):`, err instanceof Error ? err.message : String(err));
            return null;
        }
    }
    /**
     * Get rules applicable to a task type, sorted by ID.
     */
    async getRulesForTask(taskType) {
        const allRules = await this.loadRules();
        return allRules.filter(r => this.ruleAppliesToTaskType(r, taskType));
    }
    /**
     * Calculate deterministic rule-set hash.
     * Format: sorted by ID, then for each rule: id\npattern\nneg_pattern\napplies_to\nseverity\nrisk_dimension\nweight
     * Joined with \n, SHA-256 UTF-8 hex lowercase.
     */
    calculateRuleSetHash(rules) {
        if (rules.length === 0) {
            return '';
        }
        const sorted = [...rules].sort((a, b) => a.id.localeCompare(b.id));
        const hashInput = sorted
            .map(r => `${r.id}\n${r.pattern}\n${r.negative_pattern || ''}\n${r.applies_to}\n${r.severity}\n${r.risk_dimension}\n${r.risk_weight}`)
            .join('\n');
        return createHash('sha256').update(hashInput, 'utf8').digest('hex');
    }
    /**
     * Save custom rules to disk after full validation.
     * Validates every rule, sorts by ID, writes JSON, sets chmod 600 on POSIX.
     * Throws on validation failure or write error — callers should catch.
     */
    async saveRules(rules) {
        // 1. Enforce hard cap
        if (rules.length > MAX_RULES) {
            throw new Error(`Maximum ${MAX_RULES} rules allowed, received ${rules.length}`);
        }
        // 2. Validate every rule — reject batch if any invalid
        const errors = [];
        const ids = new Set();
        for (const rule of rules) {
            if (ids.has(rule.id))
                errors.push(`${rule.id}: duplicate rule ID`);
            ids.add(rule.id);
            const result = this.validateRule(rule);
            if (!result.valid) {
                errors.push(`${rule.id || '(no id)'}: ${result.errors.join(', ')}`);
            }
        }
        if (errors.length > 0) {
            throw new Error(`Invalid rules:\n${errors.join('\n')}`);
        }
        // 3. Sort by ID for deterministic ordering (matches loadRules behavior)
        const sorted = [...rules].sort((a, b) => a.id.localeCompare(b.id));
        // 4. Build config envelope
        const createdAt = Date.now();
        const config = {
            schema_version: 1,
            created_at: createdAt,
            rules: sorted,
        };
        // 5. Atomic write via fs.open with O_CREAT|O_EXCL|O_WRONLY (CodeQL js/insecure-temporary-file)
        // Using explicit file handle prevents symlink attacks on predictable paths
        await fs.mkdir(this.dataDir, { recursive: true });
        const filePath = path.join(this.dataDir, 'custom-rules.json');
        const tmpPath = filePath + `.tmp-${randomBytes(8).toString('hex')}`;
        const fileMode = platform() !== 'win32' ? 0o600 : 0o666;
        const fh = await fs.open(tmpPath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, fileMode);
        try {
            await fh.writeFile(JSON.stringify(config, null, 2), 'utf-8');
        }
        finally {
            await fh.close();
        }
        await fs.rename(tmpPath, filePath);
        // 7. Return confirmation with hash
        const hash = this.calculateRuleSetHash(sorted);
        log.info('customRules', `Saved ${sorted.length} rules to ${filePath}`);
        return {
            saved_count: sorted.length,
            rule_ids: sorted.map(r => r.id),
            rule_set_hash: hash,
            file_path: filePath,
            created_at: new Date(createdAt).toISOString(),
        };
    }
    /**
     * Helper: Check if rule applies to task type.
     */
    ruleAppliesToTaskType(rule, taskType) {
        if (rule.applies_to === 'all') {
            return true;
        }
        const isCodeTask = ['code_change', 'debug', 'create', 'refactor'].includes(taskType);
        const isProseTask = ['writing', 'communication', 'planning'].includes(taskType);
        return ((rule.applies_to === 'code' && isCodeTask) ||
            (rule.applies_to === 'prose' && isProseTask));
    }
}
// ─── Singleton Export ──────────────────────────────────────────────────────
export const customRules = new CustomRulesManager();
//# sourceMappingURL=customRules.js.map