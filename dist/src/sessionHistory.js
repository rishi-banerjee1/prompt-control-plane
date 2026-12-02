// sessionHistory.ts — Session persistence, retrieval, and hashing for v3.2.1.
// Reads the same <id>.json files used by LocalFsStorage in ~/.prompt-control-plane/sessions/.
// No auto-purge (manual deletion only).
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { log } from './logger.js';
import { classifyComplexity } from './analyzer.js';
import { customRules } from './customRules.js';
import { runRules, computeRiskScoreWithCustomRules, calculateBuiltInRuleSetHash, RULES_VERSION } from './rules.js';
// ─── Constants ────────────────────────────────────────────────────────────────
const DEFAULT_DATA_DIR = path.join(process.env.PCP_DATA_DIR ? path.resolve(process.env.PCP_DATA_DIR) : path.join(homedir(), '.prompt-control-plane'), 'sessions');
// ─── Helpers ──────────────────────────────────────────────────────────────────
function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}
function sanitizeSessionId(id) {
    return id.replace(/[^a-zA-Z0-9-]/g, '');
}
// ─── Session History Manager ──────────────────────────────────────────────────
export class SessionHistoryManager {
    dataDir;
    constructor(dataDir) {
        this.dataDir = dataDir || DEFAULT_DATA_DIR;
    }
    /**
     * Save session to disk in the shared LocalFsStorage sessions directory.
     * No throwing — returns success status.
     */
    async saveSession(session) {
        try {
            // Ensure directory exists
            await fs.mkdir(this.dataDir, { recursive: true });
            const sessionId = sanitizeSessionId(session.id);
            if (!sessionId)
                return false;
            const sessionPath = path.join(this.dataDir, `${sessionId}.json`);
            // Atomic write: exclusive-create temp file + rename (CodeQL js/insecure-temporary-file)
            // 'wx' flag = O_CREAT | O_EXCL | O_WRONLY — fails if file already exists, preventing symlink attacks
            const tmpPath = sessionPath + `.tmp-${randomBytes(8).toString('hex')}`;
            const data = JSON.stringify(session, null, 2);
            await fs.writeFile(tmpPath, data, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
            await fs.rename(tmpPath, sessionPath);
            log.debug('sessionHistory', `Saved session ${sessionId}`);
            return true;
        }
        catch (err) {
            log.error('sessionHistory', 'saveSession failed:', err instanceof Error ? err.message : String(err));
            return false;
        }
    }
    /**
     * Load session by ID from the shared LocalFsStorage sessions directory.
     */
    async loadSession(sessionId) {
        try {
            const sanitized = sanitizeSessionId(sessionId);
            if (!sanitized)
                return null;
            const sessionPath = path.join(this.dataDir, `${sanitized}.json`);
            const data = await fs.readFile(sessionPath, 'utf8');
            const session = JSON.parse(data);
            log.debug('sessionHistory', `Loaded session ${sanitized}`);
            return session;
        }
        catch (err) {
            if (err instanceof Error && 'code' in err && err.code !== 'ENOENT') {
                log.error('sessionHistory', 'loadSession failed:', err.message);
            }
            return null;
        }
    }
    /**
     * List all sessions (metadata only, no raw prompts).
     * Sorted newest-first.
     * Limited to max 100.
     */
    async listSessions(filter) {
        try {
            await fs.mkdir(this.dataDir, { recursive: true });
            const files = await fs.readdir(this.dataDir);
            const sessionFiles = files.filter((f) => /^[a-zA-Z0-9-]+\.json$/.test(f));
            const records = [];
            for (const file of sessionFiles) {
                try {
                    const data = await fs.readFile(path.join(this.dataDir, file), 'utf8');
                    const session = JSON.parse(data);
                    if (session.id !== file.replace(/\.json$/, '') || !Number.isFinite(session.created_at))
                        continue;
                    // Filtering
                    if (filter?.createdAfter && session.created_at < filter.createdAfter)
                        continue;
                    if (filter?.createdBefore && session.created_at > filter.createdBefore)
                        continue;
                    // Create metadata-only record (no raw prompt)
                    const record = {
                        schema_version: 1,
                        session_id: session.id,
                        created_at: session.created_at,
                        state: session.state,
                        task_type: session.intent_spec.task_type,
                        quality_before: session.quality_before.total,
                        confidence: session.quality_before.confidence,
                        prompt_hash: sha256(session.raw_prompt),
                        prompt_length: session.raw_prompt.length,
                        target: session.target,
                    };
                    records.push(record);
                }
                catch (err) {
                    log.warn('sessionHistory', `Failed to read ${file}:`, err instanceof Error ? err.message : String(err));
                    continue;
                }
            }
            // Sort newest-first
            records.sort((a, b) => b.created_at - a.created_at);
            // Apply limit (max 100)
            const limit = Math.min(filter?.limit || 100, 100);
            const limited = records.slice(0, limit);
            return {
                schema_version: 1,
                sessions: limited,
                total_sessions: records.length,
                storage_path: this.dataDir,
            };
        }
        catch (err) {
            log.error('sessionHistory', 'listSessions failed:', err instanceof Error ? err.message : String(err));
            return {
                schema_version: 1,
                sessions: [],
                total_sessions: 0,
                storage_path: this.dataDir,
            };
        }
    }
    /**
     * Export full session details (including raw prompt).
     * Returns null if not found.
     */
    async exportSession(sessionId, options) {
        try {
            const session = await this.loadSession(sessionId);
            if (!session)
                return null;
            // Infer complexity from available data (simplified)
            const complexity = classifyComplexity(session.raw_prompt, session.context).complexity;
            // Load custom rules and determine which applied to this prompt
            const customRulesList = await customRules.getRulesForTask(session.intent_spec.task_type);
            const customRulesApplied = [];
            for (const rule of customRulesList) {
                const match = await customRules.evaluateRule(rule, session.raw_prompt, session.intent_spec.task_type);
                if (match?.matched) {
                    customRulesApplied.push(rule.id); // Store bare ID, not namespaced
                }
            }
            // Calculate custom rule-set hash (deterministic format)
            const customRuleSetHash = customRules.calculateRuleSetHash(customRulesList);
            // Auto-calculate built-in rule-set hash and version
            const ruleSetHash = calculateBuiltInRuleSetHash();
            const ruleSetVersion = RULES_VERSION;
            // Compute risk score using stored taskType from the session (not re-derived)
            const ruleResults = runRules(session.raw_prompt, session.context, session.intent_spec.task_type);
            const { riskScore } = await computeRiskScoreWithCustomRules(ruleResults, session.raw_prompt, session.intent_spec.task_type);
            return {
                schema_version: 1,
                session_id: session.id,
                created_at: session.created_at,
                state: session.state,
                raw_prompt: session.raw_prompt,
                ...(session.context !== undefined && { context: session.context }),
                compiled_prompt: session.compiled_prompt,
                quality_before: session.quality_before.total,
                confidence: session.quality_before.confidence,
                rule_set_hash: ruleSetHash,
                rule_set_version: ruleSetVersion,
                metadata: {
                    target: session.target,
                    task_type: session.intent_spec.task_type,
                    complexity,
                    risk_score: riskScore.score,
                    custom_rules_applied: customRulesApplied,
                    custom_rule_set_hash: customRuleSetHash,
                    // v3.3.0: Enterprise metadata
                    ...(options?.engine_version && { engine_version: options.engine_version }),
                    ...(options?.policy_mode && { policy_mode: options.policy_mode }),
                    ...(options?.policy_hash && { policy_hash: options.policy_hash }),
                },
            };
        }
        catch (err) {
            log.error('sessionHistory', 'exportSession failed:', err instanceof Error ? err.message : String(err));
            return null;
        }
    }
    /**
     * Purge sessions by policy. Two-step safe: mode must be explicit.
     * Only deletes session JSON files from the dedicated sessions directory.
     * deleted_session_ids capped at 100, always sorted lexicographic.
     */
    async purgeByPolicy(options) {
        const emptyResult = {
            deleted_count: 0, retained_count: 0, scanned_count: 0,
            deleted_session_ids: [], truncated: false,
            dry_run: options.dry_run ?? false, no_op: false,
        };
        try {
            await fs.mkdir(this.dataDir, { recursive: true });
            const files = await fs.readdir(this.dataDir);
            const sessionFiles = files.filter((f) => /^[a-zA-Z0-9-]+\.json$/.test(f));
            if (sessionFiles.length === 0) {
                return { ...emptyResult, no_op: true };
            }
            const entries = [];
            for (const file of sessionFiles) {
                try {
                    const data = await fs.readFile(path.join(this.dataDir, file), 'utf8');
                    const session = JSON.parse(data);
                    const id = file.replace(/\.json$/, '');
                    if (session.id !== id || !Number.isFinite(session.created_at))
                        continue;
                    entries.push({ file, id, created_at: session.created_at });
                }
                catch {
                    // Skip corrupt files
                    continue;
                }
            }
            // Sort newest-first for keep_last protection
            entries.sort((a, b) => b.created_at - a.created_at);
            // Determine which sessions to delete
            let toDelete;
            if (options.mode === 'all') {
                toDelete = [...entries];
            }
            else {
                // mode === 'by_policy' — filter by age
                if (options.older_than_days === undefined || !Number.isFinite(options.older_than_days) || options.older_than_days < 0) {
                    return { ...emptyResult, scanned_count: entries.length, retained_count: entries.length, no_op: true };
                }
                const cutoffMs = Date.now() - (options.older_than_days * 24 * 60 * 60 * 1000);
                const cutoffDate = new Date(cutoffMs).toISOString();
                toDelete = entries.filter((e) => e.created_at < cutoffMs);
                emptyResult.cutoff_date = cutoffDate;
                emptyResult.effective_older_than_days = options.older_than_days;
            }
            // Apply keep_last protection: protect the N newest globally
            if (options.keep_last !== undefined && options.keep_last > 0) {
                const protectedIds = new Set(entries.slice(0, options.keep_last).map((e) => e.id));
                toDelete = toDelete.filter((e) => !protectedIds.has(e.id));
            }
            const retained = entries.length - toDelete.length;
            // Collect IDs (sorted lexicographic, capped at 100)
            const deletedIds = toDelete.map((e) => e.id).sort();
            const truncated = deletedIds.length > 100;
            const cappedIds = deletedIds.slice(0, 100);
            // Execute deletions (unless dry_run)
            if (!options.dry_run) {
                for (const entry of toDelete) {
                    try {
                        await fs.unlink(path.join(this.dataDir, entry.file));
                    }
                    catch {
                        // Best-effort deletion
                    }
                }
            }
            return {
                deleted_count: toDelete.length,
                retained_count: retained,
                scanned_count: entries.length,
                deleted_session_ids: cappedIds,
                truncated,
                dry_run: options.dry_run ?? false,
                no_op: false,
                ...(emptyResult.cutoff_date && { cutoff_date: emptyResult.cutoff_date }),
                ...(emptyResult.effective_older_than_days !== undefined && {
                    effective_older_than_days: emptyResult.effective_older_than_days,
                }),
            };
        }
        catch (err) {
            log.error('sessionHistory', 'purgeByPolicy failed:', err instanceof Error ? err.message : String(err));
            return { ...emptyResult, no_op: false };
        }
    }
    /**
     * Delete a session file.
     * Returns success status.
     */
    async deleteSession(sessionId) {
        try {
            const sanitized = sanitizeSessionId(sessionId);
            if (!sanitized)
                return false;
            const sessionPath = path.join(this.dataDir, `${sanitized}.json`);
            await fs.unlink(sessionPath);
            log.debug('sessionHistory', `Deleted session ${sanitized}`);
            return true;
        }
        catch (err) {
            if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
                return false; // File didn't exist — not an error
            }
            log.error('sessionHistory', 'deleteSession failed:', err instanceof Error ? err.message : String(err));
            return false;
        }
    }
}
// ─── Singleton Export ──────────────────────────────────────────────────────────
export const sessionHistory = new SessionHistoryManager();
//# sourceMappingURL=sessionHistory.js.map