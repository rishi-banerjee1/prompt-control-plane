import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyCatalog} from './github-catalog.mjs';
const expected={name:'io.github.example/pcp',version:'5.4.6',repository:{url:'https://github.com/example/pcp'},packages:[{registryType:'mcpb',identifier:'https://github.com/example/pcp/releases/download/v5.4.6/pcp.mcpb',fileSha256:'a'.repeat(64),transport:{type:'stdio'}}]};
const html=payload=>`<script data-target="react-app.embeddedData">${JSON.stringify({payload})}</script>`;
const search=servers=>html({mcpRegistryRoute:{serversData:{servers,metadata:{total:servers.length}}}});
const detail=server=>html({mcpDetailsRoute:{server_data:{id:expected.name,raw_data:{server,_meta:{'io.modelcontextprotocol.registry/official':{status:'active'}}}}}});
test('catalog validation accepts the exact PCP result alongside unrelated matches',()=>{
 assert.equal(verifyCatalog(search([{id:'other'},{id:expected.name}]),detail(expected),expected).version,expected.version);
});
test('unrelated results and missing metadata cannot establish publication',()=>{
 assert.throws(()=>verifyCatalog(search([{id:'other'}]),detail(expected),expected),/discoverable/);
 assert.throws(()=>verifyCatalog('<html>error</html>',detail(expected),expected),/metadata/);
});
test('catalog validation rejects wrong version, repository, artifact, checksum and transport',()=>{
 const change=[s=>s.version='5.4.5',s=>s.repository.url='https://github.com/other/repo',s=>s.packages[0].identifier+='-wrong',s=>s.packages[0].fileSha256='b'.repeat(64),s=>s.packages[0].transport.type='http'];
 for(const mutate of change){const server=structuredClone(expected);mutate(server);assert.throws(()=>verifyCatalog(search([{id:expected.name}]),detail(server),expected));}
});
