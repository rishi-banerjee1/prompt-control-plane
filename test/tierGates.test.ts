// Legacy tier metadata must never restrict Apache-2.0 feature access.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
const dir=mkdtempSync(path.join(tmpdir(),'pcp-oss-access-'));
process.env.PCP_DATA_DIR=dir;
after(()=>rmSync(dir,{recursive:true,force:true}));
const {LocalFsStorage}=await import('../src/storage/localFs.js');
const {registerTools}=await import('../src/tools/index.js');
const {PLAN_LIMITS}=await import('../src/types.js');
for(const tier of ['free','pro','power','enterprise'] as const){
  test(`open-source governance and custom rules work with legacy ${tier} metadata`,async()=>{
    const storage=new LocalFsStorage(path.join(dir,tier));
    writeFileSync(path.join(dir,tier,'usage.json'),JSON.stringify({...await storage.getUsage(),tier}));
    const handlers:Record<string,(args:any)=>Promise<any>>={};
    registerTools({tool(name:string,_description:string,_schema:any,handler:any){handlers[name]=handler;}} as any,storage,{check:()=>({allowed:true,retry_after_seconds:0})} as any);
    const call=async(name:string,args:any)=>{const result=await handlers[name](args);assert.ok(!result.isError,JSON.stringify(result));return JSON.parse(result.content[0].text);};
    const result=await call('configure_optimizer',{policy_mode:'enforce',session_retention_days:7});
    assert.equal(result.config.policy_mode,'enforce');
    assert.equal(result.config.session_retention_days,7);
    await call('configure_optimizer',{lock:true,lock_secret:'synthetic-test-passphrase'});
    await call('configure_optimizer',{unlock:true,lock_secret:'synthetic-test-passphrase'});
    const saved=await call('save_custom_rules',{rules:[{id:'oss_probe',description:'Test open-source access',pattern:'binarySearch',applies_to:'all',severity:'BLOCKING',risk_dimension:'constraint',risk_weight:1}]});
    assert.ok(saved.saved_count===1 || saved.rules_saved===1 || saved.rule_ids?.includes('oss_probe'),JSON.stringify(saved));
    assert.equal(PLAN_LIMITS[tier].monthly,Infinity);assert.equal(PLAN_LIMITS[tier].always_on,true);
  });
}
