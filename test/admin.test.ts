import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerAdminTools } from '../src/tools/admin.js';
import { DEFAULT_CONFIG, DEFAULT_USAGE } from '../src/storage/interface.js';

function setup() {
  let config = { ...DEFAULT_CONFIG };
  const handlers: Record<string, (params: Record<string, unknown>) => Promise<any>> = {};
  const server = {
    tool(name: string, _description: string, _schema: unknown, handler: (params: Record<string, unknown>) => Promise<any>) {
      handlers[name] = handler;
    },
  };
  const storage = {
    async getConfig() { return config; },
    async getUsage() { return { ...DEFAULT_USAGE }; },
    async setConfig(updates: Record<string, unknown>) { config = { ...config, ...updates } as typeof config; return config; },
  };
  const rateLimiter = { check: () => ({ allowed: true, retry_after_seconds: 0 }) };
  registerAdminTools(server as never, storage as never, rateLimiter as never);
  return { handlers, storage };
}

async function body(response: any) {
  return JSON.parse(response.content[0].text);
}

describe('configure_optimizer security regressions', () => {
  it('does not allow replacing an active lock with a new secret', async () => {
    const { handlers, storage } = setup();
    await handlers.configure_optimizer({ lock: true, lock_secret: 'original' });
    const attempted = await body(await handlers.configure_optimizer({ lock: true, lock_secret: 'attacker' }));
    assert.equal(attempted.error, 'config_locked');
    assert.match((await storage.getConfig()).lock_secret_hash!, /^[a-f0-9]{64}$/);
  });

  it('never returns the stored lock verifier in ordinary config responses', async () => {
    const { handlers } = setup();
    await handlers.configure_optimizer({ lock: true, lock_secret: 'original' });
    await handlers.configure_optimizer({ unlock: true, lock_secret: 'original' });
    const response = await body(await handlers.configure_optimizer({ threshold: 70 }));
    assert.equal(Object.hasOwn(response.config, 'lock_secret_hash'), false);
  });
});
