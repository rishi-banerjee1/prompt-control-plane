import assert from 'node:assert/strict';
export const catalogUrl = 'https://github.com/mcp/rishi-banerjee1/pcp-engine';
export function embeddedPayload(html) {
  const embedded = html.match(/data-target="react-app\.embeddedData">(.*?)<\/script>/s)?.[1];
  assert.ok(embedded, 'GitHub catalog metadata is missing');
  return JSON.parse(embedded).payload;
}
export function verifyCatalog(searchHtml, detailHtml, expected) {
  const results = embeddedPayload(searchHtml).mcpRegistryRoute?.serversData;
  assert.ok(Array.isArray(results?.servers), 'GitHub catalog search shape changed');
  assert.ok(results.servers.some(row => row.id === expected.name), 'PCP must be discoverable by its exact Registry identity');
  const detail = embeddedPayload(detailHtml).mcpDetailsRoute?.server_data;
  assert.equal(detail?.id, expected.name, 'GitHub listing identity must match server.json');
  const data = detail.raw_data;
  const server = data?.server;
  assert.equal(server?.name, expected.name);
  assert.equal(server.version, expected.version, 'GitHub listing version must match source');
  assert.equal(server.repository.url, expected.repository.url, 'GitHub listing must point to the source repository');
  const pkg = server.packages.find(row => row.registryType === 'mcpb');
  assert.ok(pkg, 'GitHub catalog must expose the MCPB package');
  assert.equal(pkg.identifier, expected.packages[0].identifier, 'GitHub catalog MCPB URL must match source');
  assert.equal(pkg.fileSha256, expected.packages[0].fileSha256, 'GitHub catalog checksum must match source');
  assert.equal(pkg.transport.type, 'stdio', 'GitHub catalog must use local stdio');
  assert.equal(data._meta['io.modelcontextprotocol.registry/official'].status, 'active');
  return server;
}
