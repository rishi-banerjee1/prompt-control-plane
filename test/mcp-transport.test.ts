import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('real MCP stdio: initialize, tools, schema defaults, multi-turn persistence and session export',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'pcp-stdio-'));
  const client=new Client({name:'pcp-regression',version:'1.0.0'});
  const env=Object.fromEntries(Object.entries(process.env).filter((e):e is [string,string]=>typeof e[1]==='string'));
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('dist/src/index.js')],env:{...env,PCP_DATA_DIR:dir},stderr:'pipe'}));
    const tools=(await client.listTools()).tools;
    assert.equal(tools.length,20);
    const readme=await readFile('README.md','utf8');
    const documented=[...readme.matchAll(/^\| `([a-z_]+)` \|/gm)].map(match=>match[1]);
    assert.deepEqual(documented.sort(),tools.map(tool=>tool.name).sort(),'README must describe every real MCP tool exactly once');
    const configs=[...readme.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match=>JSON.parse(match[1]));
    const pkg=JSON.parse(await readFile('package.json','utf8'));
    const tarball=`https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v${pkg.version}/pcp-engine-${pkg.version}.tgz`;
    for(const config of configs.filter(config=>config.mcpServers||config.servers)){
      const entry=Object.values(config.mcpServers||config.servers)[0] as {command:string,args:string[]};
      assert.equal(entry.command,'npx');assert.deepEqual(entry.args,['-y',`--package=${tarball}`,'pcp-engine']);
    }
    const example=configs.find(config=>config.prompt);
    assert.ok(example,'README must include pre_flight arguments');
    const preflight=await client.callTool({name:'pre_flight',arguments:example});
    assert.ok(!preflight.isError,JSON.stringify(preflight));
    const call=async(name:string,args:Record<string,unknown>)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));const c=r.content as Array<{text:string}>;return JSON.parse(c[0].text);};
    await call('configure_optimizer',{threshold:0,default_target:'openai'});
    const first=await call('optimize_prompt',{raw_prompt:'Refactor src/search.ts. Preserve its public API. Return a minimal diff and regression tests.'});assert.equal(first.target,'openai');
    await call('refine_prompt',{session_id:first.session_id,answers:{audience:'engineers'},edits:'Keep the exported interface.'});
    await call('refine_prompt',{session_id:first.session_id,answers:{format:'Markdown'},edits:'Include empty-input tests.'});
    const saved=JSON.parse(await readFile(path.join(dir,'sessions',`${first.session_id}.json`),'utf8'));
    assert.deepEqual(saved.answers,{audience:'engineers',format:'Markdown'});assert.equal(saved.refinement_edits.length,2);
    assert.equal((await call('check_prompt',{raw_prompt:'hello'})).pass,true);
    const list=await call('list_sessions',{});assert.ok(JSON.stringify(list).includes(first.session_id));
    const exported=await call('export_session',{session_id:first.session_id});assert.ok(JSON.stringify(exported).includes('rule_set_hash'));
    const status=await call('license_status',{});assert.equal(status.has_license,false);assert.equal(Object.hasOwn(status,'enterprise_purchase_url'),false);
  } finally {await client.close();await rm(dir,{recursive:true,force:true});}
});
