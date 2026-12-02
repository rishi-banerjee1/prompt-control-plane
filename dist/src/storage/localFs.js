// storage/localFs.ts — File-based StorageInterface implementation.
// Data dir: ~/.prompt-control-plane/ (or custom via constructor).
// SECURITY INVARIANT: No public method throws. All errors → safe defaults + logged.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { log } from '../logger.js';
import { PLAN_LIMITS } from '../types.js';
import { DEFAULT_CONFIG, DEFAULT_USAGE, DEFAULT_STATS } from './interface.js';
// ─── Constants ────────────────────────────────────────────────────────────────
const DEFAULT_DATA_DIR = process.env.PCP_DATA_DIR
    ? path.resolve(process.env.PCP_DATA_DIR)
    : path.join(process.env.HOME || process.env.USERPROFILE || '/tmp', '.prompt-control-plane');
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_JSON_BYTES = 1_048_576; // 1MB — defensive stringify cap
// ─── Static Helpers ──────────────────────────────────────────────────────────
function sha256(content) {
    return createHash('sha256').update(content).digest('hex');
}
function sanitizeLimits(limits) {
    // Convert Infinity to null for JSON serialization safety (Guardrail: Infinity never serialized)
    return {
        lifetime: limits.lifetime === Infinity ? null : limits.lifetime,
        monthly: limits.monthly === Infinity ? null : limits.monthly,
        rate_per_minute: limits.rate_per_minute,
        always_on: limits.always_on,
    };
}
function sanitizeSessionId(id) {
    return id.replace(/[^a-zA-Z0-9-]/g, '');
}
// ─── LocalFsStorage Implementation ───────────────────────────────────────────
export class LocalFsStorage {
    dataDir;
    sessionsDir;
    usageFile;
    configFile;
    statsFile;
    licenseFile;
    ephemeralSessions = new Map();
    constructor(dataDir) {
        this.dataDir = dataDir || DEFAULT_DATA_DIR;
        this.sessionsDir = path.join(this.dataDir, 'sessions');
        this.usageFile = path.join(this.dataDir, 'usage.json');
        this.configFile = path.join(this.dataDir, 'config.json');
        this.statsFile = path.join(this.dataDir, 'stats.json');
        this.licenseFile = path.join(this.dataDir, 'license.json');
        try {
            this._ensureDataDir();
            // Deterministic cleanup on startup
            this._cleanupSessionsSync();
        }
        catch (err) {
            log.error('storage', 'Init failed:', err instanceof Error ? err.message : String(err));
        }
    }
    // ── Internal Helpers ─────────────────────────────────────────────────────
    _ensureDataDir() {
        fs.mkdirSync(this.dataDir, { recursive: true });
        fs.mkdirSync(this.sessionsDir, { recursive: true });
    }
    _isInsideDataDir(filepath) {
        try {
            const dataReal = fs.realpathSync(this.dataDir);
            // Try realpath of the file itself (works for existing files/symlinks)
            try {
                const real = fs.realpathSync(filepath);
                return real.startsWith(dataReal + path.sep) || real === dataReal;
            }
            catch {
                // File doesn't exist yet — resolve parent dir + basename
                const parentReal = fs.realpathSync(path.dirname(filepath));
                const resolved = path.join(parentReal, path.basename(filepath));
                return resolved.startsWith(dataReal + path.sep) || resolved === dataReal;
            }
        }
        catch {
            return false;
        }
    }
    _readJsonFile(filepath, defaults) {
        try {
            if (!fs.existsSync(filepath))
                return defaults === null ? defaults : { ...defaults };
            if (!this._isInsideDataDir(filepath)) {
                log.warn('storage', `Path outside data dir rejected: ${path.basename(filepath)}`);
                return defaults === null ? defaults : { ...defaults };
            }
            const raw = fs.readFileSync(filepath, 'utf-8');
            const parsed = JSON.parse(raw);
            return parsed;
        }
        catch {
            // Corrupt file: rename, log SHA256, return defaults
            try {
                const raw = fs.readFileSync(filepath, 'utf-8');
                const hash = sha256(raw);
                const corruptPath = filepath.replace('.json', `.corrupt-${Date.now()}.json`);
                if (this._isInsideDataDir(corruptPath)) {
                    fs.renameSync(filepath, corruptPath);
                    log.warn('storage', `Corrupt file renamed: ${path.basename(corruptPath)}, SHA256: ${hash}`);
                }
            }
            catch {
                // If we can't even read the corrupt file, just log and continue
            }
            return defaults === null ? defaults : { ...defaults };
        }
    }
    _safeWriteJson(filepath, data) {
        if (!this._isInsideDataDir(filepath)) {
            log.warn('storage', `Write rejected — path outside data dir: ${path.basename(filepath)}`);
            return;
        }
        const json = JSON.stringify(data, null, 2);
        if (Buffer.byteLength(json) > MAX_JSON_BYTES) {
            log.warn('storage', `JSON write skipped — ${Buffer.byteLength(json)} bytes exceeds ${MAX_JSON_BYTES} cap`);
            return;
        }
        // Atomic write: write to temp file, then rename (POSIX-atomic on same FS).
        // A random exclusive temp file prevents symlink and collision attacks.
        const tmpPath = filepath + `.tmp-${randomBytes(8).toString('hex')}`;
        try {
            const fd = fs.openSync(tmpPath, 'wx', 0o600);
            try {
                fs.writeFileSync(fd, json, 'utf-8');
            }
            finally {
                fs.closeSync(fd);
            }
            fs.renameSync(tmpPath, filepath);
        }
        catch (err) {
            try {
                fs.unlinkSync(tmpPath);
            }
            catch { /* ignore cleanup failure */ }
            throw err;
        }
    }
    /**
     * File lock using O_CREAT|O_EXCL. Callers must not run a read-modify-write
     * operation without it, because doing so can lose concurrent updates.
     */
    _withLock(filepath, fn) {
        const lockPath = filepath + '.lock';
        const maxRetries = 10;
        const retryDelay = 50; // ms
        let acquired = false;
        // Try to acquire lock
        for (let i = 0; i < maxRetries; i++) {
            try {
                // O_CREAT | O_EXCL — fails if file already exists (atomic creation)
                const fd = fs.openSync(lockPath, 'wx');
                fs.writeSync(fd, String(process.pid));
                fs.closeSync(fd);
                acquired = true;
                break;
            }
            catch (err) {
                if (err.code === 'EEXIST') {
                    // Lock exists — check if stale (> 10 seconds old)
                    try {
                        const stat = fs.statSync(lockPath);
                        if (Date.now() - stat.mtimeMs > 10_000) {
                            // Stale lock — remove and retry
                            try {
                                fs.unlinkSync(lockPath);
                            }
                            catch { /* race ok */ }
                            continue;
                        }
                    }
                    catch { /* lock disappeared between checks — retry */ }
                    if (i === maxRetries - 1)
                        throw new Error(`Could not acquire lock on ${path.basename(filepath)}`);
                    // Busy-wait (synchronous context, no async available)
                    const start = Date.now();
                    while (Date.now() - start < retryDelay) { /* spin */ }
                    continue;
                }
                throw err;
            }
        }
        if (!acquired)
            throw new Error(`Could not acquire lock on ${path.basename(filepath)}`);
        try {
            return fn();
        }
        finally {
            if (acquired) {
                try {
                    fs.unlinkSync(lockPath);
                }
                catch { /* ignore */ }
            }
        }
    }
    // ── Health Probe ──────────────────────────────────────────────────────────
    async health() {
        try {
            this._ensureDataDir();
            const probe = path.join(this.dataDir, '.health-probe');
            fs.writeFileSync(probe, 'ok', 'utf-8');
            fs.unlinkSync(probe);
            return 'ok';
        }
        catch {
            return 'degraded';
        }
    }
    // ── Usage ─────────────────────────────────────────────────────────────────
    async getUsage() {
        try {
            const data = this._readJsonFile(this.usageFile, DEFAULT_USAGE);
            // Tier priority: license > env var > stored tier (default free)
            const license = this._readJsonFile(this.licenseFile, null);
            if (license &&
                license.valid &&
                (license.expires_at === 'never' || new Date(license.expires_at) > new Date())) {
                data.tier = license.tier;
            }
            else if (process.env.PROMPT_CONTROL_PLANE_PRO === 'true' || process.env.PROMPT_OPTIMIZER_PRO === 'true') {
                // DEV/TEST ONLY: env var tier override — will be removed in Phase B (API key auth).
                // This bypasses license validation intentionally for local development.
                log.warn('storage', 'Pro tier activated via env var (PROMPT_CONTROL_PLANE_PRO) — dev/test override');
                data.tier = 'pro';
            }
            return data;
        }
        catch (err) {
            log.error('storage', 'getUsage failed:', err instanceof Error ? err.message : String(err));
            return { ...DEFAULT_USAGE };
        }
    }
    async incrementUsage() {
        try {
            return this._withLock(this.usageFile, () => {
                // Read usage inside lock to prevent concurrent read-modify-write races.
                // Inline the tier-resolution logic from getUsage() (sync-only path).
                const usage = this._readJsonFile(this.usageFile, DEFAULT_USAGE);
                const license = this._readJsonFile(this.licenseFile, null);
                if (license &&
                    license.valid &&
                    (license.expires_at === 'never' || new Date(license.expires_at) > new Date())) {
                    usage.tier = license.tier;
                }
                else if (process.env.PROMPT_CONTROL_PLANE_PRO === 'true' || process.env.PROMPT_OPTIMIZER_PRO === 'true') {
                    log.warn('storage', 'Pro tier activated via env var (PROMPT_CONTROL_PLANE_PRO) — dev/test override');
                    usage.tier = 'pro';
                }
                const now = new Date();
                // Anti-tamper: detect backward clock
                if (usage.last_used_at) {
                    const lastUsed = new Date(usage.last_used_at);
                    if (lastUsed > now) {
                        log.warn('storage', 'Clock moved backward — skipping period reset', {
                            last_used: usage.last_used_at,
                            now: now.toISOString(),
                        });
                    }
                }
                usage.total_optimizations += 1;
                usage.last_used_at = now.toISOString();
                if (!usage.first_used_at) {
                    usage.first_used_at = now.toISOString();
                }
                // Increment monthly period counter (resolves/resets if new month)
                this._resolveMonthlyUsage(usage);
                usage.period_optimizations = (usage.period_optimizations ?? 0) + 1;
                this._safeWriteJson(this.usageFile, usage);
                return usage;
            });
        }
        catch (err) {
            log.error('storage', 'incrementUsage failed:', err instanceof Error ? err.message : String(err));
            return { ...DEFAULT_USAGE };
        }
    }
    /**
     * Resolve the current monthly period usage, resetting the counter if the
     * calendar month has changed since the last recorded period start.
     */
    _resolveMonthlyUsage(usage) {
        const now = new Date();
        const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
        const storedStart = usage.current_period_start ?? '';
        const storedMonth = storedStart.slice(0, 7); // "YYYY-MM" from ISO 8601
        if (storedMonth === currentMonth) {
            return { periodOptimizations: usage.period_optimizations ?? 0, periodStart: storedStart };
        }
        // New month — reset
        const periodStart = now.toISOString();
        usage.current_period_start = periodStart;
        usage.period_optimizations = 0;
        this._safeWriteJson(this.usageFile, usage);
        return { periodOptimizations: 0, periodStart };
    }
    async canUseOptimization(ctx) {
        try {
            const usage = await this.getUsage();
            // Use ctx.tier (authoritative — set by tools layer / Phase B API key auth)
            const tier = ctx.tier;
            const tierLimits = PLAN_LIMITS[tier] ?? PLAN_LIMITS.free;
            // Resolve monthly period (resets counter on new calendar month).
            // Lock protects the potential month-boundary write to usage.json.
            const { periodOptimizations } = this._withLock(this.usageFile, () => this._resolveMonthlyUsage(usage));
            // Priority 1: Rate limit (cheapest check)
            const rateResult = ctx.rateLimiter.check(tier);
            if (!rateResult.allowed) {
                return {
                    allowed: false,
                    enforcement: 'rate',
                    usage,
                    limits: sanitizeLimits(tierLimits),
                    remaining: {
                        lifetime: tierLimits.lifetime === Infinity ? null : Math.max(0, tierLimits.lifetime - usage.total_optimizations),
                        monthly: Math.max(0, tierLimits.monthly - periodOptimizations),
                    },
                    retry_after_seconds: rateResult.retry_after_seconds,
                };
            }
            // Priority 2: Lifetime limit (free tier)
            if (usage.total_optimizations >= tierLimits.lifetime) {
                return {
                    allowed: false,
                    enforcement: 'lifetime',
                    usage,
                    limits: sanitizeLimits(tierLimits),
                    remaining: { lifetime: 0, monthly: 0 },
                };
            }
            // Priority 3: Monthly limit (pro tier — power is Infinity so never triggers)
            if (periodOptimizations >= tierLimits.monthly) {
                return {
                    allowed: false,
                    enforcement: 'monthly',
                    usage,
                    limits: sanitizeLimits(tierLimits),
                    remaining: {
                        lifetime: tierLimits.lifetime === Infinity ? null : Math.max(0, tierLimits.lifetime - usage.total_optimizations),
                        monthly: 0,
                    },
                };
            }
            // Allowed
            return {
                allowed: true,
                enforcement: null,
                usage,
                limits: sanitizeLimits(tierLimits),
                remaining: {
                    lifetime: tierLimits.lifetime === Infinity ? null : Math.max(0, tierLimits.lifetime - usage.total_optimizations),
                    monthly: Math.max(0, tierLimits.monthly - periodOptimizations),
                },
            };
        }
        catch (err) {
            // Check if we should fail-closed (enforce mode) or fail-open (advisory/default)
            let policyMode = 'advisory'; // default: fail-open
            try {
                const config = this._readJsonFile(this.configFile, DEFAULT_CONFIG);
                policyMode = config.policy_mode || 'advisory';
            }
            catch { /* use default */ }
            if (policyMode === 'enforce') {
                // Fail-CLOSED: deny on storage error in enforce mode
                log.error('storage', 'canUseOptimization failed (fail-closed — enforce mode):', err instanceof Error ? err.message : String(err));
                return {
                    allowed: false,
                    enforcement: 'error',
                    usage: { ...DEFAULT_USAGE },
                    limits: sanitizeLimits(PLAN_LIMITS.free),
                    remaining: { lifetime: 0, monthly: 0 },
                };
            }
            // Fail-OPEN: allow on storage error in advisory mode (Phase A behavior)
            log.error('storage', 'canUseOptimization failed (fail-open — advisory mode):', err instanceof Error ? err.message : String(err));
            return {
                allowed: true,
                enforcement: null,
                usage: { ...DEFAULT_USAGE },
                limits: sanitizeLimits(PLAN_LIMITS.free),
                remaining: { lifetime: null, monthly: 50 },
            };
        }
    }
    async isProTier() {
        const usage = await this.getUsage();
        return usage.tier === 'pro' || usage.tier === 'power' || usage.tier === 'enterprise';
    }
    // ── Config ────────────────────────────────────────────────────────────────
    async getConfig() {
        try {
            return this._readJsonFile(this.configFile, DEFAULT_CONFIG);
        }
        catch (err) {
            log.error('storage', 'getConfig failed:', err instanceof Error ? err.message : String(err));
            return { ...DEFAULT_CONFIG };
        }
    }
    async setConfig(updates) {
        try {
            return this._withLock(this.configFile, () => {
                const current = this._readJsonFile(this.configFile, DEFAULT_CONFIG);
                const merged = { ...current, ...updates, schema_version: 1 };
                this._safeWriteJson(this.configFile, merged);
                return merged;
            });
        }
        catch (err) {
            log.error('storage', 'setConfig failed:', err instanceof Error ? err.message : String(err));
            return { ...DEFAULT_CONFIG };
        }
    }
    // ── Sessions ──────────────────────────────────────────────────────────────
    async saveSession(session) {
        try {
            const config = await this.getConfig();
            if (config.ephemeral_mode) {
                this.ephemeralSessions.set(session.id, session);
                return;
            }
            const safeId = sanitizeSessionId(session.id);
            if (!safeId)
                return;
            const filepath = path.join(this.sessionsDir, `${safeId}.json`);
            this._safeWriteJson(filepath, session);
            // Deterministic cleanup after save
            this._cleanupSessionsSync();
        }
        catch (err) {
            log.error('storage', 'saveSession failed:', err instanceof Error ? err.message : String(err));
        }
    }
    async loadSession(id) {
        try {
            const config = await this.getConfig();
            if (config.ephemeral_mode) {
                const session = this.ephemeralSessions.get(id);
                if (session && Date.now() - session.last_accessed > SESSION_TTL_MS) {
                    this.ephemeralSessions.delete(id);
                    return undefined;
                }
                return session;
            }
            const safeId = sanitizeSessionId(id);
            if (!safeId)
                return undefined;
            const filepath = path.join(this.sessionsDir, `${safeId}.json`);
            if (!fs.existsSync(filepath))
                return undefined;
            const session = this._readJsonFile(filepath, undefined);
            if (!session || !session.id)
                return undefined;
            // TTL check
            if (Date.now() - session.last_accessed > SESSION_TTL_MS) {
                try {
                    fs.unlinkSync(filepath);
                }
                catch { /* ignore */ }
                return undefined;
            }
            return session;
        }
        catch (err) {
            log.error('storage', 'loadSession failed:', err instanceof Error ? err.message : String(err));
            return undefined;
        }
    }
    async deleteSession(id) {
        try {
            const config = await this.getConfig();
            if (config.ephemeral_mode) {
                this.ephemeralSessions.delete(id);
                return;
            }
            const safeId = sanitizeSessionId(id);
            if (!safeId)
                return;
            const filepath = path.join(this.sessionsDir, `${safeId}.json`);
            if (fs.existsSync(filepath)) {
                fs.unlinkSync(filepath);
            }
        }
        catch (err) {
            log.error('storage', 'deleteSession failed:', err instanceof Error ? err.message : String(err));
        }
    }
    async cleanupSessions() {
        try {
            this._cleanupSessionsSync();
        }
        catch (err) {
            log.error('storage', 'cleanupSessions failed:', err instanceof Error ? err.message : String(err));
        }
    }
    _cleanupSessionsSync() {
        if (!fs.existsSync(this.sessionsDir))
            return;
        const config = this._readJsonFile(this.configFile, DEFAULT_CONFIG);
        const files = fs.readdirSync(this.sessionsDir)
            .filter(f => f.endsWith('.json'))
            .map(f => {
            const filepath = path.join(this.sessionsDir, f);
            try {
                const stat = fs.statSync(filepath);
                return { name: f, filepath, mtime: stat.mtimeMs, size: stat.size };
            }
            catch {
                return null;
            }
        })
            .filter((f) => f !== null);
        // Remove expired sessions (TTL)
        const now = Date.now();
        for (const file of files) {
            if (now - file.mtime > SESSION_TTL_MS) {
                try {
                    fs.unlinkSync(file.filepath);
                }
                catch { /* ignore */ }
            }
        }
        // Remove oversized sessions
        const maxSizeBytes = config.max_session_size_kb * 1024;
        for (const file of files) {
            if (file.size > maxSizeBytes) {
                try {
                    fs.unlinkSync(file.filepath);
                }
                catch { /* ignore */ }
            }
        }
        // Re-read surviving files
        const surviving = fs.readdirSync(this.sessionsDir)
            .filter(f => f.endsWith('.json'))
            .map(f => {
            const filepath = path.join(this.sessionsDir, f);
            try {
                const stat = fs.statSync(filepath);
                return { name: f, filepath, mtime: stat.mtimeMs, size: stat.size };
            }
            catch {
                return null;
            }
        })
            .filter((f) => f !== null)
            .sort((a, b) => a.mtime - b.mtime); // oldest first
        // Enforce max_sessions count
        while (surviving.length > config.max_sessions) {
            const oldest = surviving.shift();
            try {
                fs.unlinkSync(oldest.filepath);
            }
            catch { /* ignore */ }
        }
        // Enforce max_session_dir_mb (aggregate memory guard)
        const maxDirBytes = config.max_session_dir_mb * 1024 * 1024;
        let totalSize = surviving.reduce((sum, f) => sum + f.size, 0);
        while (totalSize > maxDirBytes && surviving.length > 0) {
            const oldest = surviving.shift();
            totalSize -= oldest.size;
            try {
                fs.unlinkSync(oldest.filepath);
            }
            catch { /* ignore */ }
        }
        // Clean expired ephemeral sessions
        for (const [id, session] of this.ephemeralSessions) {
            if (now - session.last_accessed > SESSION_TTL_MS) {
                this.ephemeralSessions.delete(id);
            }
        }
    }
    // ── Stats ─────────────────────────────────────────────────────────────────
    async getStats() {
        try {
            return this._readJsonFile(this.statsFile, DEFAULT_STATS);
        }
        catch (err) {
            log.error('storage', 'getStats failed:', err instanceof Error ? err.message : String(err));
            return { ...DEFAULT_STATS };
        }
    }
    async updateStats(event) {
        try {
            this._withLock(this.statsFile, () => {
                // Read stats inside lock to prevent concurrent read-modify-write races.
                const stats = this._readJsonFile(this.statsFile, DEFAULT_STATS);
                if (event.type === 'optimize') {
                    stats.total_optimized += 1;
                    if (event.score_before != null) {
                        stats.score_sum_before += event.score_before;
                    }
                    if (event.task_type) {
                        stats.task_type_counts[event.task_type] =
                            (stats.task_type_counts[event.task_type] || 0) + 1;
                    }
                    if (event.blocking_questions) {
                        for (const q of event.blocking_questions) {
                            stats.blocking_question_counts[q] =
                                (stats.blocking_question_counts[q] || 0) + 1;
                        }
                    }
                    if (event.cost_savings_usd != null) {
                        stats.estimated_cost_savings_usd += event.cost_savings_usd;
                    }
                }
                else if (event.type === 'approve') {
                    stats.total_approved += 1;
                }
                this._safeWriteJson(this.statsFile, stats);
            });
        }
        catch (err) {
            log.error('storage', 'updateStats failed:', err instanceof Error ? err.message : String(err));
        }
    }
    // ── License ──────────────────────────────────────────────────────────────
    async getLicense() {
        try {
            if (!fs.existsSync(this.licenseFile))
                return null;
            const data = this._readJsonFile(this.licenseFile, null);
            if (!data || !data.license_id)
                return null;
            // Re-validate signature on every read (catches tampered files + newly expired keys)
            // We need the original key to re-verify, but we don't store it.
            // Instead, check cached validation + expiry date.
            if (data.valid && data.expires_at !== 'never') {
                const expiryDate = new Date(data.expires_at);
                if (isNaN(expiryDate.getTime()) || expiryDate <= new Date()) {
                    data.valid = false;
                    data.validation_error = 'expired';
                    this._safeWriteJson(this.licenseFile, data);
                }
            }
            return data;
        }
        catch (err) {
            log.error('storage', 'getLicense failed:', err instanceof Error ? err.message : String(err));
            return null;
        }
    }
    async setLicense(data) {
        try {
            this._safeWriteJson(this.licenseFile, data);
            // Best-effort chmod 600 (POSIX only — protects license key from other users)
            try {
                fs.chmodSync(this.licenseFile, 0o600);
            }
            catch {
                // Windows or restricted environment — skip silently
            }
        }
        catch (err) {
            log.error('storage', 'setLicense failed:', err instanceof Error ? err.message : String(err));
        }
    }
    async clearLicense() {
        try {
            if (fs.existsSync(this.licenseFile)) {
                fs.unlinkSync(this.licenseFile);
            }
        }
        catch (err) {
            log.error('storage', 'clearLicense failed:', err instanceof Error ? err.message : String(err));
        }
    }
}
//# sourceMappingURL=localFs.js.map