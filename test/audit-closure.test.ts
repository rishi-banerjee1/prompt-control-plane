import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { z } from 'zod';

const dir = mkdtempSync(path.join(tmpdir(), 'pcp-closure-'));
process.env.PCP_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const { LocalFsStorage } = await import('../src/storage/localFs.js');
const { registerTools } = await import('../src/tools/index.js');
const { CustomRulesManager } = await import('../src/customRules.js');
const { AuditLogger } = await import('../src/auditLog.js');
const { SessionHistoryManager } = await import('../src/sessionHistory.js');
const { analyzePrompt } = await import('../src/analyzer.js');
const { optimize } = await import('../src/api.js');
const { estimateCost, routeModel } = await import('../src/estimator.js');
const { compressContext } = await import('../src/compiler.js');
const { markPreservedLines } = await import('../src/preservePatterns.js');
const { computeRiskScoreWithCustomRules, runRules, calculateBuiltInRuleSetHash } = await import('../src/rules.js');
const { estimatePromptTokens } = await import('../src/tokenizer.js');
const { evaluatePolicyViolations } = await import('../src/policy.js');
const good = 'Write a REST API for user management with authentication using JWT tokens, rate limiting at 100 requests per minute, input validation with Zod schemas, and PostgreSQL for storage. Return JSON responses with proper HTTP status codes. Include error handling for duplicate emails and invalid credentials.';
const root = path.resolve('');
const storage = new LocalFsStorage(dir);
const handlers: Record<string, (args: any) => Promise<any>> = {};
const server = { tool(name: string, _description: string, schema: any, handler: any) { handlers[name] = args => handler(z.object(schema).parse(args)); } };
registerTools(server as any, storage, { check: () => ({ allowed: true, retry_after_seconds: 0 }) } as any);
const call = async (name: string, args: any) => JSON.parse((await handlers[name](args)).content[0].text);
const rule = { id: 'audit_probe', description: 'Audit regression rule', pattern: 'JWT', applies_to: 'code' as const, severity: 'BLOCKING' as const, risk_dimension: 'constraint' as const, risk_weight: 1 };
const manager = new CustomRulesManager(dir);
const cli = (args: string[], extra: Record<string,string> = {}, input?: string) => spawnSync(process.execPath, ['bin/pcp.js', ...args], { cwd: root, env: { ...process.env, PCP_DATA_DIR: dir, ...extra }, encoding: 'utf8', timeout: 15000, input });

test('H4: repeated refinement survives disk reload with all answers and edits', async () => {
  const first = await call('optimize_prompt', { raw_prompt: 'Improve the authentication module.' });
  assert.ok(first.session_id);
  await call('refine_prompt', { session_id: first.session_id, answers: { audience: 'software engineers' }, edits: 'Preserve public API.' });
  await call('refine_prompt', { session_id: first.session_id, answers: { format: 'JSON' }, edits: 'Add integration tests.' });
  const saved = await new LocalFsStorage(dir).loadSession(first.session_id);
  assert.deepEqual(saved?.answers, { audience: 'software engineers', format: 'JSON' });
  assert.deepEqual(saved?.refinement_edits, ['Preserve public API.', 'Add integration tests.']);
  const third = await call('refine_prompt', { session_id: first.session_id });
  assert.ok(third.intent_spec.user_intent.includes('software engineers'));
});

test('M4/M5/M6: schema to handler defaults, explicit target, profiles and threshold zero', async () => {
  await storage.setConfig({ default_target: 'openai', threshold: 0, strictness: 'strict' });
  assert.equal((await call('optimize_prompt', { raw_prompt: good })).target, 'openai');
  assert.equal((await call('optimize_prompt', { raw_prompt: good, target: 'generic' })).target, 'generic');
  const check = await call('check_prompt', { raw_prompt: 'hello' });
  assert.equal(check.threshold, 0); assert.equal(check.pass, true);
  await storage.setConfig({ threshold: 60 });
  assert.equal((await call('check_prompt', { raw_prompt: good })).threshold, 75);
  for (const profile of ['cost_minimizer', 'enterprise_safe', 'creative']) {
    const routed = await call('pre_flight', { prompt: good, profile });
    assert.ok(routed.model.decision_path.includes(`profile=${profile}`));
  }
  await storage.setConfig({ strictness: 'standard', threshold: 60 });
});

test('H8: exact 200/201 match and negative pattern boundaries, duplicate IDs', async () => {
  for (const field of ['pattern', 'negative_pattern']) {
    assert.equal(manager.validateRule({ ...rule, [field]: 'a'.repeat(200) }).valid, true);
    assert.equal(manager.validateRule({ ...rule, [field]: 'a'.repeat(201) }).valid, false);
  }
  await assert.rejects(manager.saveRules([rule, rule]), /duplicate/);
});

test('M3: real MCP handlers enforce custom BLOCKING matches even below risk threshold', async () => {
  await manager.saveRules([rule]);
  await storage.setConfig({ policy_mode: 'advisory' });
  const first = await call('optimize_prompt', { raw_prompt: good });
  assert.ok(first.session_id);
  const approvedFixture = await storage.loadSession(first.session_id);
  assert.ok(approvedFixture); approvedFixture.intent_spec.blocking_questions = []; await storage.saveSession(approvedFixture);
  await storage.setConfig({ policy_mode: 'enforce' });
  for (const name of ['optimize_prompt', 'approve_prompt']) {
    const result = await call(name, name === 'optimize_prompt' ? { raw_prompt: good } : { session_id: first.session_id });
    assert.equal(result.error, 'policy_violation', name);
    assert.ok(result.violations.some((v: any) => v.rule_id === `custom_${rule.id}`));
  }
  const preflight = await call('pre_flight', { prompt: good });
  assert.equal(preflight.policy_enforcement.blocked, true);
  await storage.setConfig({ policy_mode: 'advisory' });
  await manager.saveRules([]);
});

test('H7: independent OS processes append one complete valid audit chain', async () => {
  const auditDir = path.join(dir, 'process-audit');
  const moduleUrl = new URL('../src/auditLog.js', import.meta.url).href;
  const children = Array.from({ length: 4 }, (_, i) => spawn(process.execPath, ['--input-type=module', '-e', `import {AuditLogger} from ${JSON.stringify(moduleUrl)};const l=new AuditLogger(${JSON.stringify(auditDir)});for(let j=0;j<12;j++)await l.append({timestamp:new Date().toISOString(),event:'optimize',request_id:'${i}-'+j,outcome:'success'});`], { stdio: ['ignore','ignore','pipe'] }));
  await Promise.all(children.map(async child => { let stderr='';child.stderr!.on('data', c => stderr += c);const [code] = await once(child, 'exit');assert.equal(code, 0, stderr); }));
  assert.deepEqual(await new AuditLogger(auditDir).verifyChain(), { valid: true, entry_count: 48 });
});

test('L1/L2/L3/L4: enterprise eligibility, null license, serialized limits, ephemeral isolation', async () => {
  await manager.saveRules([]); await storage.setConfig({ policy_mode: 'advisory' });
  const isolated = new LocalFsStorage(path.join(dir, 'other'));
  await storage.setConfig({ ephemeral_mode: false });
  const preview = await call('optimize_prompt', { raw_prompt: good });
  const session = await storage.loadSession(preview.session_id); assert.ok(session);
  await storage.setConfig({ ephemeral_mode: true }); await isolated.setConfig({ ephemeral_mode: true });
  await storage.saveSession(session);
  assert.equal(await isolated.loadSession(session.id), undefined);
  await storage.setConfig({ ephemeral_mode: false });
  assert.equal(await isolated.getLicense(), null);
  const usagePath = path.join(dir, 'usage.json');
  const usage = await storage.getUsage();writeFileSync(usagePath, JSON.stringify({ ...usage, tier: 'enterprise' }));
  assert.equal(await storage.isProTier(), true);
  const config = await call('get_usage', {});
  assert.ok(!JSON.stringify(config).includes('Infinity'));
});

test('L5/L6: config contention cannot mutate storage; predictable symlink cannot overwrite victim', async () => {
  const before = readFileSync(path.join(dir, 'config.json'), 'utf8');
  writeFileSync(path.join(dir, 'config.json.lock'), 'locked');
  await storage.setConfig({ threshold: 99 });
  assert.equal(readFileSync(path.join(dir, 'config.json'), 'utf8'), before);
  rmSync(path.join(dir, 'config.json.lock'));
  const victim = path.join(dir, 'victim');writeFileSync(victim, 'untouched');
  const trap = path.join(dir, `config.json.tmp.${process.pid}`);symlinkSync(victim, trap);
  await storage.setConfig({ threshold: 60 });
  assert.equal(readFileSync(victim, 'utf8'), 'untouched');
  assert.equal(readdirSync(dir).filter(f => f.startsWith('config.json.tmp-')).length, 0);
});

test('L8/L9: zero-day purge and export context/custom risk/complexity', async () => {
  await manager.saveRules([rule]);
  const result = await call('optimize_prompt', { raw_prompt: good, context: 'Context includes migration examples and constraints.' });
  const history = new SessionHistoryManager(path.join(dir, 'sessions'));
  const exported: any = await history.exportSession(result.session_id);assert.ok(exported);
  const expected = await computeRiskScoreWithCustomRules(runRules(good, 'Context includes migration examples and constraints.', analyzePrompt(good).task_type), good, analyzePrompt(good).task_type);
  assert.equal(exported.metadata.risk_score, expected.riskScore.score);
  assert.ok(exported.metadata.complexity); assert.ok(exported.context); assert.ok(exported.metadata.custom_rules_applied.includes(rule.id));
  const purge: any = await history.purgeByPolicy({ mode: 'by_policy', older_than_days: 0, dry_run: true });
  assert.equal(purge.effective_older_than_days, 0); assert.ok(purge.deleted_count > 0 || purge.would_delete_count > 0 || purge.deleted_session_ids?.length > 0 || purge.would_delete?.length > 0, JSON.stringify(purge));
  await manager.saveRules([]);
});

test('M13: optimize counts compiled context once', () => {
  const result = optimize(good, 'Migration context '.repeat(100), 'openai');
  assert.deepEqual(result.cost, estimateCost(result.compiled, result.intent.task_type, result.intent.risk_level, 'openai'));
});

test('L15: empty whitespace has zero tokens; minified input has a character-based floor', () => {
  assert.equal(estimatePromptTokens(' \n\t '), 0);
  assert.ok(estimatePromptTokens('a'.repeat(4000)) >= 1000);
});

test('L18/L19: policy metadata is valid and simple tasks select small tier directly', () => {
  const violations = evaluatePolicyViolations([{ rule_name: 'probe', severity: 'blocking', triggered: true, message: 'probe' }], { policy_mode: 'enforce' });
  assert.equal(Object.hasOwn(violations[0], 'risk_dimension'), false);
  const routed = routeModel({ taskType: 'other', complexity: 'simple_factual', contextTokens: 10, riskScore: 90, profile: 'quality_first' }, 'What is binary search?', 90);
  assert.ok(routed.decision_path.includes('default_tier=small'));
  assert.ok(!routed.decision_path.some(x => x.startsWith('context_override=')));
});

test('L12/L13/L14: CLI threshold zero/default target/custom rules from PCP_DATA_DIR', async () => {
  await storage.setConfig({ threshold: 0, default_target: 'openai', policy_mode: 'advisory' });
  let r = cli(['check', 'hello', '--json']);assert.equal(r.status, 0, r.stderr);assert.equal(JSON.parse(r.stdout).threshold, 0);
  r = cli(['optimize', good, '--json']);assert.equal(r.status, 0, r.stderr);assert.equal(JSON.parse(r.stdout).target, 'openai');
  await manager.saveRules([rule]);await storage.setConfig({ policy_mode: 'enforce' });
  r = cli(['check', good, '--json']);assert.equal(r.status, 3, r.stdout+r.stderr);
  await manager.saveRules([]);await storage.setConfig({ policy_mode: 'advisory', threshold: 60 });
});

test('H5/L10/L11: execute generated hook on pass/fail; preserve malformed settings; real newline', () => {
  const work = path.join(dir, 'hook-project');mkdirSync(work);
  const bin = path.join(dir, 'test-bin');mkdirSync(bin);
  symlinkSync(path.join(root, 'bin/pcp.js'), path.join(bin, 'pcp'));
  const invoke = (args: string[]) => spawnSync(process.execPath, [path.join(root, 'bin/pcp.js'), ...args], { cwd: work, env: { ...process.env, PCP_DATA_DIR: dir }, encoding: 'utf8' });
  let r = invoke(['hook', 'install', '--threshold', '70', '--json']);assert.equal(r.status, 0, r.stderr);
  const hook = path.join(work, '.claude/hooks/pcp-preflight.mjs');
  const runHook = (prompt: string) => spawnSync(process.execPath, [hook], { cwd: work, env: { ...process.env, PATH: bin+path.delimiter+process.env.PATH }, input: JSON.stringify({ prompt }), encoding: 'utf8' });
  r = runHook('Please make the whole thing better and improve everything.');assert.equal(r.status, 0);assert.ok(JSON.parse(r.stdout).hookSpecificOutput);
  r = invoke(['hook','install','--threshold','0','--json']);assert.equal(r.status, 0);
  r = runHook(good);assert.equal(r.status, 0);assert.equal(r.stdout, '');
  const settings = path.join(work, '.claude/settings.json');writeFileSync(settings, '{broken');
  r = invoke(['hook','install','--json']);assert.notEqual(r.status, 0);assert.equal(readFileSync(settings,'utf8'), '{broken');
  writeFileSync(settings, '{}');r = invoke(['hook','uninstall']);assert.ok(r.stdout.endsWith('\n'));assert.ok(!r.stdout.includes('\\n'));
});

test('M8/M10/M11: pipeline index shifts, protected code and Unicode marker/warnings', () => {
  const lines = ['/* Copyright example', ' * Licensed under Apache License', ' */', ...Array.from({length: 35}, (_,i) => `irrelevant section ${i} ${'filler '.repeat(20)}`), 'KEEP EXACTLY', '```ts', 'import protectedItem from "x";', '// protected comment', '```', ...Array.from({length:35},(_,i)=>`tail filler ${i} ${'tail '.repeat(20)}`)];
  const result = compressContext(lines.join('\n'), { mode: 'aggressive', tokenBudget: 150, preservePatterns: ['KEEP EXACTLY', 'a'.repeat(501)] });
  assert.ok(result.compressed.includes('KEEP EXACTLY'));
  assert.ok(result.compressed.includes('import protectedItem from "x";'));
  assert.ok(result.compressed.includes('// protected comment'));
  const marker = result.compressed.indexOf('truncat');assert.ok(marker >= 0);assert.ok(marker < result.compressed.indexOf('KEEP EXACTLY'));
  assert.ok(result.warnings?.some(w=>w.includes('500')));
  assert.ok(markPreservedLines(['… (5 duplicate lines removed)']).has(0));
});

test('M12: decomposition hint uses emitted multi-part count', async () => {
  const result = await call('classify_task', { prompt: 'First analyze the requirements. Then design the solution. Next implement the changes. Finally test and deploy the application.' });
  assert.equal(result.complexity, 'multi_step');
  const count = result.signals.find((s: string) => s.startsWith('multi_part_count=')).split('=')[1];
  assert.ok(result.decompositionHint.includes(`${count} parts`));
});

test('M2: actual regex source mutation changes built-in fingerprint', async () => {
  const { cpSync } = await import('node:fs');
  const mirror = path.join(dir, 'fingerprint');cpSync(path.join(root, 'dist/src'), mirror, { recursive: true });
  writeFileSync(path.join(mirror,'package.json'), '{"type":"module"}');symlinkSync(path.join(root, 'node_modules'), path.join(mirror,'node_modules'));
  const rulePath = path.join(mirror,'rules.js');const original = readFileSync(rulePath,'utf8');
  assert.ok(original.includes('exact|specific'));writeFileSync(rulePath,original.replace('exact|specific','exact_changed|specific'));
  const changed = await import(new URL('file://'+rulePath).href);
  assert.notEqual(changed.calculateBuiltInRuleSetHash(), calculateBuiltInRuleSetHash());
});

test('L17: hostile keyword syntax is literal and respects word boundaries', async () => {
  const { scoreTool } = await import('../src/pruner.js');
  const spec = analyzePrompt('Review the module.');
  const score = (description: string, keyword: string) => scoreTool({ name: 'fixture_tool', description }, spec, { [spec.task_type]: [keyword] });
  assert.doesNotThrow(() => score('ordinary long description of a tool', '['));
  assert.ok(!score('ordinary long description of a tool', '.*').signals.some(s=>s.includes('keyword match')));
  assert.ok(score('literal a.b suffix in a long description', 'a.b').signals.some(s=>s.includes('keyword match')));
  assert.ok(!score('literal axb suffix in a long description', 'a.b').signals.some(s=>s.includes('keyword match')));
  assert.ok(!score('readable useful long description', 'read').signals.some(s=>s.includes('keyword match')));
});

test('OSS: no license, no quota gate, and no renewal upsell in live handlers', async () => {
  const status = await call('license_status', {});
  assert.equal(status.has_license, false);assert.equal(status.limits.monthly, null);
  assert.equal(Object.hasOwn(status, 'enterprise_purchase_url'), false);
  await storage.setConfig({ policy_mode: 'advisory', threshold: 0 });
  const bad = await call('set_license', { license_key: 'invalid_legacy_key' });assert.equal(bad.error, 'invalid_license');
  assert.ok(!JSON.stringify(bad).includes('purchase'));
  const usage = await storage.getUsage();writeFileSync(path.join(dir,'usage.json'), JSON.stringify({...usage,total_optimizations:1000000}));
  assert.ok((await call('optimize_prompt', {raw_prompt: good})).session_id);
});

test('H6: execute Action shell against hostile inputs, ref matrix and clean JSON outputs', async () => {
  const { chmodSync, existsSync } = await import('node:fs');
  const yaml = readFileSync(path.join(root, 'action.yml'), 'utf8');
  const script = yaml.split('      run: |\n')[1].split('      shell: bash')[0].split('\n').map(line=>line.replace(/^        /,'')).join('\n');
  const work = path.join(dir,'action');mkdirSync(work);
  const fakeBin = path.join(work,'bin');mkdirSync(fakeBin);
  const fakeNpm = path.join(fakeBin,'npm');
  writeFileSync(fakeNpm, '#!/bin/bash\nset -eu\nprintf "%s\\n" "$@" > "$FAKE_NPM_LOG"\nwhile [ "$1" != "--prefix" ]; do shift; done\nshift\nmkdir -p "$1/node_modules/.bin"\nln -s "$TRUSTED_PCP_BIN" "$1/node_modules/.bin/pcp"\n');chmodSync(fakeNpm,0o700);
  writeFileSync(path.join(work,'prompt.md'), good);
  const run = (ref: string, subcommand='optimize', files=path.join(work,'prompt.md'), threshold='0') => {
    const output=path.join(work,'output');writeFileSync(output,'');
    const result=spawnSync('bash',['-e','-c',script], {cwd:work,encoding:'utf8',env:{...process.env,PCP_DATA_DIR:dir,PATH:fakeBin+path.delimiter+process.env.PATH,PCP_VERSION_INPUT:ref,PCP_ACTION_REF:'',PCP_SUBCOMMAND_INPUT:subcommand,PCP_FILES_INPUT:files,PCP_THRESHOLD_INPUT:threshold,PCP_STRICTNESS_INPUT:'standard',GITHUB_OUTPUT:output,GITHUB_ACTION_PATH:root,RUNNER_TEMP:work,FAKE_NPM_LOG:path.join(work,'npm.log'),TRUSTED_PCP_BIN:path.join(root,'bin/pcp.js')}});
    return {...result,output:readFileSync(output,'utf8')};
  };
  const delimiters=new Set();
  for(const ref of ['', 'main','5.4.4','a'.repeat(40)]){
    const result=run(ref);assert.equal(result.status,0,result.stdout+result.stderr);
    const delimiter=result.output.match(/^json<<(PCP_OUTPUT_[a-f0-9]+)$/m)?.[1];assert.ok(delimiter);delimiters.add(delimiter);
    const json=result.output.split(`json<<${delimiter}\n`)[1].split(`\n${delimiter}\n`)[0];assert.equal(JSON.parse(json).subcommand,'optimize');
    assert.ok(result.output.includes('exit_code=0'));
  }
  assert.equal(delimiters.size,4);
  const bad=run('$(touch PWNED)');assert.notEqual(bad.status,0);assert.equal(existsSync(path.join(work,'PWNED')),false);
  const hostile=run('', 'check; touch PWNED');assert.notEqual(hostile.status,0);assert.equal(existsSync(path.join(work,'PWNED')),false);
  const hostileFile=run('', 'check', path.join(work,'$(touch PWNED).md'));assert.notEqual(hostileFile.status,0);assert.equal(existsSync(path.join(work,'PWNED')),false);
  const hostileThreshold=run('', 'check', undefined, '$(touch PWNED)');assert.notEqual(hostileThreshold.status,0);assert.equal(existsSync(path.join(work,'PWNED')),false);
});

test('M3: advisory/enforce, task scope, custom severity and exact risk boundaries', async () => {
  const prompt='Refactor src/search.ts function binarySearch. Preserve the public API and do not change behavior. Return a minimal diff with tests for empty input and missing values. Match existing style.';
  const fixture={...rule,pattern:'binarySearch'};
  await manager.saveRules([fixture]);await storage.setConfig({policy_mode:'advisory'});
  assert.ok((await call('optimize_prompt',{raw_prompt:prompt})).session_id);
  await storage.setConfig({policy_mode:'enforce'});
  assert.equal((await call('optimize_prompt',{raw_prompt:prompt})).error,'policy_violation');
  await manager.saveRules([{...fixture,applies_to:'prose'}]);
  assert.ok((await call('optimize_prompt',{raw_prompt:prompt})).session_id);
  for(const total of [39,40,41]){
    await manager.saveRules([{...fixture,id:'weight_a',severity:'NON-BLOCKING',risk_weight:25},{...fixture,id:'weight_b',severity:'NON-BLOCKING',risk_weight:total-25}]);
    await storage.setConfig({strictness:'relaxed'});
    const result=await call('optimize_prompt',{raw_prompt:prompt});
    if(total<40) assert.ok(result.session_id);else {assert.equal(result.error,'risk_threshold_exceeded');assert.equal(result.risk_score,total);assert.equal(result.threshold,40);}
  }
  await manager.saveRules([]);await storage.setConfig({policy_mode:'advisory',strictness:'standard'});
});

test('data directory: default storage/history/audit instances share PCP_DATA_DIR', async () => {
  const defaultStorage = new LocalFsStorage();
  await defaultStorage.setConfig({threshold:0});
  assert.equal((await storage.getConfig()).threshold,0);
  const p=await call('optimize_prompt',{raw_prompt:good});
  const {sessionHistory}=await import('../src/sessionHistory.js');
  assert.ok((await sessionHistory.listSessions()).sessions.some(s=>s.session_id===p.session_id));
  const logger=new AuditLogger();await logger.append({timestamp:new Date().toISOString(),event:'optimize',request_id:'isolated',outcome:'success'});
  assert.equal((await new AuditLogger(dir).verifyChain()).entry_count,1);
  assert.ok(readFileSync(path.join(dir,'audit.log'),'utf8').includes('isolated'));
});

test('M4/M5: routing and cost handler schemas honor configured target and profile defaults',async()=>{
  await storage.setConfig({default_target:'openai'});
  const {estimateCostForText}=await import('../src/estimator.js');
  const cost=await call('estimate_cost',{prompt_text:good});delete cost.request_id;
  assert.deepEqual(cost,estimateCostForText(good,'openai'));
  for(const profile of ['cost_minimizer','balanced','quality_first','creative','enterprise_safe'] as const){
    for(const budgetSensitivity of [undefined,'low','high'] as const){
      const result=await call('route_model',{prompt:'Compare two approaches.',taskType:'analysis',complexity:'analytical',profile,...(budgetSensitivity&&{budgetSensitivity})});
      const {riskScore}=await computeRiskScoreWithCustomRules(runRules('Compare two approaches.',undefined,'analysis'),'Compare two approaches.','analysis');
      const expected=routeModel({taskType:'analysis',complexity:'analytical',contextTokens:estimatePromptTokens('Compare two approaches.'),riskScore:riskScore.score,profile,budgetSensitivity},'Compare two approaches.',60,'openai');
      assert.deepEqual(result.primary,expected.primary);assert.deepEqual(result.decision_path,expected.decision_path);
    }
  }
});

test('M13: saved monetary savings equal catalog cost delta, not token counts',async()=>{
  const before=await storage.getStats();const result=await call('optimize_prompt',{raw_prompt:good});const after=await storage.getStats();
  const costs=result.cost_estimate.costs.map((c:any)=>c.total_cost_usd);
  assert.ok(Math.abs((after.estimated_cost_savings_usd-before.estimated_cost_savings_usd)-(Math.max(...costs)-Math.min(...costs)))<1e-10);
});

test('L20/L21: security claims are scoped and a nested secret is reported once',async()=>{
  const security=readFileSync(path.join(root,'SECURITY.md'),'utf8');assert.ok(!security.includes('all inputs are validated with Zod'));
  const fake=path.join(dir,'sast');mkdirSync(path.join(fake,'src'),{recursive:true});
  writeFileSync(path.join(fake,'action.yml'),readFileSync(path.join(root,'action.yml')));
  writeFileSync(path.join(fake,'src','probe.js'),`const synthetic='${'ghp_'+'x'.repeat(36)}';`);
  mkdirSync(path.join(fake,'.github/workflows'),{recursive:true});
  writeFileSync(path.join(fake,'.github/workflows/probe.yml'),'jobs:\n  probe:\n    steps:\n      - run: |\n          echo '+ '$' + '{{ inputs.files }}\n');
  const result=spawnSync(process.execPath,[path.join(root,'scripts/security-sast.mjs')],{cwd:fake,encoding:'utf8'});
  assert.equal((result.stderr.match(/CI-INJECTION-001/g)||[]).length,1,result.stderr);
  assert.equal(result.status,1);assert.equal((result.stderr.match(/SECRET-GITHUB/g)||[]).length,1,result.stderr);
});

test('distribution: bundle excludes local developer caches and includes the compiled runtime',async()=>{
  const cache=path.join(root,'node_modules','.cache','pcp-synthetic-closure-cache');
  mkdirSync(cache,{recursive:true});writeFileSync(path.join(cache,'local-only.json'),'{"synthetic":true}');
  try {
    const version=JSON.parse(readFileSync(path.join(root,'package.json'),'utf8')).version;
    const output=path.join(dir,'packaging.mcpb');
    const result=spawnSync(process.execPath,['scripts/prepare-mcpb.mjs',version,path.join(dir,'packaging-stage'),output],{cwd:root,encoding:'utf8',timeout:30000,env:{...process.env,TZ:'Asia/Kolkata'}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    const listing=spawnSync('unzip',['-Z1',output],{encoding:'utf8'});assert.equal(listing.status,0);
    assert.ok(listing.stdout.includes('dist/src/index.js'));assert.ok(!listing.stdout.includes('node_modules/.cache/'));
    const bytes=readFileSync(output);let position=bytes.readUInt32LE(bytes.length-22+16);let checked=0;
    while(bytes.readUInt32LE(position)===0x02014b50){assert.equal(bytes.readUInt16LE(position+12),0,'ZIP timestamp must be midnight UTC');assert.equal(bytes.readUInt16LE(position+14),33);position+=46+bytes.readUInt16LE(position+28)+bytes.readUInt16LE(position+30)+bytes.readUInt16LE(position+32);checked++;}
    assert.ok(checked>20);
  } finally {rmSync(cache,{recursive:true,force:true});}
});
