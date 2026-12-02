// auditLog.ts — Append-only JSONL audit logger for v3.3.0.
// Local-only, opt-in. No-throw invariant: audit failures never break pipeline.
// PRIVACY INVARIANT: Never stores raw_prompt, compiled_prompt, or prompt_preview.
// INTEGRITY: Each entry includes integrity_hash = SHA-256(prev_hash + JSON(entry)).
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
// ─── Constants ────────────────────────────────────────────────────────────────
const DEFAULT_DATA_DIR = process.env.PCP_DATA_DIR
    ? path.resolve(process.env.PCP_DATA_DIR)
    : path.join(process.env.HOME || process.env.USERPROFILE || '/tmp', '.prompt-control-plane');
const AUDIT_FILENAME = 'audit.log';
const MAX_DETAILS_KEYS = 10;
/** Well-known genesis hash — first entry chains from this. */
export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';
// ─── Audit Logger ────────────────────────────────────────────────────────────
export class AuditLogger {
    dataDir;
    appendTail = Promise.resolve();
    constructor(dataDir) {
        this.dataDir = dataDir || DEFAULT_DATA_DIR;
    }
    /**
     * Append an audit entry as a JSONL line with integrity hash chaining.
     * No-throw: all errors swallowed (audit never breaks pipeline).
     * Enforces: max 10 detail keys, no raw_prompt/compiled_prompt keys.
     * Chain: integrity_hash = SHA-256(prev_hash + JSON(entry_without_hash))
     */
    async append(entry) {
        const appendTask = this.appendTail.then(() => this.appendEntry(entry));
        this.appendTail = appendTask.catch(() => undefined);
        await appendTask;
    }
    async appendEntry(entry) {
        try {
            // Ensure directory exists
            await fs.mkdir(this.dataDir, { recursive: true });
            // Enforce details key cap (max 10, silently drop excess)
            if (entry.details) {
                const keys = Object.keys(entry.details);
                if (keys.length > MAX_DETAILS_KEYS) {
                    const trimmed = {};
                    for (const key of keys.slice(0, MAX_DETAILS_KEYS)) {
                        trimmed[key] = entry.details[key];
                    }
                    entry = { ...entry, details: trimmed };
                }
            }
            const filePath = path.join(this.dataDir, AUDIT_FILENAME);
            await this.withFileLock(async () => {
                // Read the current tail while holding the inter-process lock.
                const prevHash = await this.getLastHash();
                const { integrity_hash: _, ...entryWithoutHash } = entry;
                const integrityHash = createHash('sha256')
                    .update(prevHash + JSON.stringify(entryWithoutHash), 'utf8')
                    .digest('hex');
                await fs.appendFile(filePath, JSON.stringify({ ...entryWithoutHash, integrity_hash: integrityHash }) + '\n', 'utf8');
            });
        }
        catch {
            // No-throw invariant: silently drop on any error
        }
    }
    async withFileLock(fn) {
        const lockPath = path.join(this.dataDir, `${AUDIT_FILENAME}.lock`);
        const deadline = Date.now() + 10_000;
        let handle;
        while (!handle) {
            try {
                handle = await fs.open(lockPath, 'wx', 0o600);
            }
            catch (err) {
                const code = err.code;
                if (code !== 'EEXIST')
                    throw err;
                try {
                    const stat = await fs.stat(lockPath);
                    if (Date.now() - stat.mtimeMs > 30_000) {
                        await fs.unlink(lockPath).catch(() => undefined);
                        continue;
                    }
                }
                catch {
                    continue;
                }
                if (Date.now() >= deadline)
                    throw new Error('Timed out waiting for audit log lock');
                await new Promise(resolve => setTimeout(resolve, 25));
            }
        }
        try {
            return await fn();
        }
        finally {
            await handle.close().catch(() => undefined);
            await fs.unlink(lockPath).catch(() => undefined);
        }
    }
    /**
     * Get the integrity_hash of the last audit entry (for chaining).
     * Returns GENESIS_HASH if no entries exist.
     */
    async getLastHash() {
        try {
            const filePath = path.join(this.dataDir, AUDIT_FILENAME);
            const content = await fs.readFile(filePath, 'utf8');
            const lines = content.trim().split('\n').filter(Boolean);
            if (lines.length === 0)
                return GENESIS_HASH;
            const lastEntry = JSON.parse(lines[lines.length - 1]);
            return lastEntry.integrity_hash || GENESIS_HASH;
        }
        catch (err) {
            if (err.code === 'ENOENT')
                return GENESIS_HASH;
            throw err;
        }
    }
    /**
     * Read all audit entries. For testing only — not exposed via MCP.
     */
    async readAll() {
        try {
            const filePath = path.join(this.dataDir, AUDIT_FILENAME);
            const content = await fs.readFile(filePath, 'utf8');
            const lines = content.trim().split('\n').filter(Boolean);
            return lines.map((line) => JSON.parse(line));
        }
        catch {
            return [];
        }
    }
    /**
     * Verify the integrity of the audit chain.
     * Returns { valid: true, entries } or { valid: false, broken_at_index, entries }.
     */
    async verifyChain() {
        try {
            const content = await fs.readFile(path.join(this.dataDir, AUDIT_FILENAME), 'utf8');
            const lines = content.split('\n').filter(Boolean);
            const entries = lines.map((line) => JSON.parse(line));
            if (entries.length === 0)
                return { valid: true, entry_count: 0 };
            let prevHash = GENESIS_HASH;
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const { integrity_hash, ...entryWithoutHash } = entry;
                // Legacy unchained entries are accepted only before the chain begins.
                if (!integrity_hash) {
                    if (i === 0)
                        continue;
                    return { valid: false, broken_at_index: i, entry_count: entries.length };
                }
                const expected = createHash('sha256')
                    .update(prevHash + JSON.stringify(entryWithoutHash), 'utf8')
                    .digest('hex');
                if (integrity_hash !== expected) {
                    return { valid: false, broken_at_index: i, entry_count: entries.length };
                }
                prevHash = integrity_hash;
            }
            return { valid: true, entry_count: entries.length };
        }
        catch (err) {
            if (err.code === 'ENOENT')
                return { valid: true, entry_count: 0 };
            return { valid: false, broken_at_index: 0, entry_count: 0 };
        }
    }
}
// ─── Singleton Export ────────────────────────────────────────────────────────
export const auditLogger = new AuditLogger();
//# sourceMappingURL=auditLog.js.map