import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const version = process.argv[2];
assert.match(version, /^\d+\.\d+\.\d+$/);
const registryResponse = await fetch(`https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/${version}`);
assert.ok(registryResponse.ok);
const registry = await registryResponse.json();
assert.equal(registry._meta['io.modelcontextprotocol.registry/official'].status, 'active');
const pkg = registry.server.packages[0];
const bundleUrl = `https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v${version}/pcp-engine-v${version}.mcpb`;
assert.equal(pkg.identifier, bundleUrl);
const dir = await mkdtemp(path.join(tmpdir(), 'pcp-published-mcp-'));
let client;
try {
  const response = await fetch(bundleUrl);assert.ok(response.ok);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const releaseMetadata = JSON.parse(execFileSync('git', ['show', 'HEAD:server.json'], {encoding:'utf8'}));
  assert.equal(releaseMetadata.version, version, 'verification checkout must carry metadata for the requested release');
  assert.equal(releaseMetadata.packages[0].identifier, bundleUrl);
  assert.equal(sha256, releaseMetadata.packages[0].fileSha256, 'bundle must match the checksum committed in the verification checkout');
  assert.equal(sha256, pkg.fileSha256);
  const bundle = path.join(dir, 'bundle.mcpb');await writeFile(bundle, bytes, {flag:'wx', mode:0o600});
  const listing = execFileSync('unzip', ['-Z1', bundle], { encoding:'utf8' }).trim().split('\n');
  assert.ok(listing.every(file => !file.startsWith('/') && !file.split('/').includes('..')), 'archive paths must remain inside extraction directory');
  execFileSync('unzip', ['-q', bundle, '-d', path.join(dir, 'bundle')]);
  const manifest = JSON.parse(await readFile(path.join(dir, 'bundle/manifest.json')));
  assert.equal(manifest.version, version);
  assert.equal(manifest.server.entry_point, 'dist/src/index.js');
  // Verify the first-party runtime against the immutable release tag before execution.
  let verifiedRuntimeFiles = 0;
  async function verifyRuntime(folder) {
    for (const item of await readdir(path.join(dir, 'bundle', folder), {withFileTypes:true})) {
      const relative = `${folder}/${item.name}`;
      if (item.isDirectory()) await verifyRuntime(relative);
      else if (item.name.endsWith('.js')) {
        const committed = execFileSync('git', ['show', `v${version}:${relative}`]);
        assert.deepEqual(await readFile(path.join(dir, 'bundle', relative)), committed, `runtime differs from trusted release tag: ${relative}`);
        verifiedRuntimeFiles++;
      }
    }
  }
  await verifyRuntime('dist/src');
  assert.ok(verifiedRuntimeFiles > 20);
  const dataDir = path.join(dir, 'data');
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(dir, 'bundle', 'dist/src/index.js')], env: { ...process.env, PCP_DATA_DIR: dataDir }, stderr: 'pipe' });
  client = new Client({ name: 'pcp-release-verification', version: '1.0.0' });
  await client.connect(transport);
  assert.equal(client.getServerVersion().version, version);
  const { tools } = await client.listTools();assert.equal(tools.length, 20);
  const call = async (name, args) => { const result = await client.callTool({ name, arguments: args });assert.ok(!result.isError, JSON.stringify(result));return JSON.parse(result.content[0].text); };
  await call('configure_optimizer', { threshold: 0, default_target: 'openai' });
  const first = await call('optimize_prompt', { raw_prompt: 'Review src/search.ts and preserve its public API. Return a Markdown review with tests.' });
  assert.equal(first.target, 'openai');
  assert.match(first.session_id, /^[a-f0-9-]{36}$/);
  await call('refine_prompt', { session_id: first.session_id, answers: { audience: 'engineers' }, edits: 'Preserve the exported interface.' });
  await call('refine_prompt', { session_id: first.session_id, answers: { format: 'Markdown' }, edits: 'Include regression tests.' });
  const saved = JSON.parse(await readFile(path.join(dataDir, 'sessions', `${first.session_id}.json`)));
  assert.deepEqual(saved.answers, { audience: 'engineers', format: 'Markdown' });
  assert.equal(saved.refinement_edits.length, 2);
  assert.equal((await call('check_prompt', { raw_prompt: 'hello' })).pass, true);
  await call('list_sessions', {});
  await call('export_session', { session_id: first.session_id });
  console.log(JSON.stringify({ version, registry: 'active', sha256, verifiedRuntimeFiles, handshake: 'passed', tools: tools.length, checks: ['configured target', 'optimize', 'multi-turn persisted refinement', 'threshold zero', 'list sessions', 'export session'] }, null, 2));
} finally { await client?.close(); await rm(dir, { recursive: true, force: true }); }
