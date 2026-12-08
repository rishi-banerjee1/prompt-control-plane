import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const readJson = async (path) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
const pkg = await readJson('package.json');
const lock = await readJson('package-lock.json');
const manifest = await readJson('mcpb/manifest.json');
const server = await readJson('server.json');
const version = pkg.version;

assert.equal(lock.version, version, 'package-lock root version must match package.json');
assert.equal(lock.packages[''].version, version, 'lockfile package entry must match package.json');
assert.equal(manifest.version, version, 'MCPB manifest must match package.json');
assert.equal(server.version, version, 'server.json must match package.json');
assert.ok(server.description.length <= 100, 'MCP Registry description must fit its 100-character limit');
assert.match(server.packages[0].identifier, new RegExp(`/v${version}/pcp-engine-v${version}\\.mcpb$`));
assert.match(server.packages[0].fileSha256, /^[a-f0-9]{64}$/);
assert.equal(pkg.scripts.prepare, undefined, 'GitHub source installs must not compile during npm prepare');
await access(new URL('../dist/src/api.js', import.meta.url));

const [readme, changelog, actionYaml] = await Promise.all([
  readFile(new URL('../README.md', import.meta.url), 'utf8'),
  readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8'),
  readFile(new URL('../action.yml', import.meta.url), 'utf8'),
]);
assert.ok(readme.includes(`/releases/download/v${version}/pcp-engine-${version}.tgz`), 'README install must use the current GitHub release tarball');
assert.match(readme, new RegExp(`@v${version}\\b`), 'README Action example must use the current release');
assert.match(changelog, new RegExp(`^## \\[${version}\\]`, 'm'), 'changelog must lead with the current version');

assert.ok(readme.includes('governs prompts before they reach a model'), 'README must lead with governance before inference');
assert.ok(readme.includes('pcp optimize --file prompts/review-auth.md'), 'README must show the full optimize pipeline');
assert.ok(readme.includes('pass/fail gate across prompt files'), 'README must distinguish the CI threshold gate');
assert.ok(readme.includes('does not evaluate model outputs'), 'README must define PCP scope accurately');
assert.ok(readme.includes('subcommand: optimize'), 'README Action example must lead with optimize');

assert.ok(readme.includes(server.packages[0].identifier), 'README must identify the exact Registry MCPB artifact');
assert.ok(readme.includes('registry type `mcpb`'), 'README must distinguish the Registry package type');
assert.ok(readme.includes('docs/GITHUB_MCP_CATALOG_REQUEST.md'), 'README must link to the catalog submission packet');
await access(new URL('../docs/GITHUB_MCP_CATALOG_REQUEST.md', import.meta.url));
const distribution = await readJson('docs/DISTRIBUTION_STATUS.json');
assert.equal(distribution.version, version, 'distribution status version must match source');
assert.equal(distribution.githubCatalog.approval, 'approved');
assert.equal(distribution.githubCatalog.publication, 'pending');
assert.equal(distribution.githubCatalog.listingUrl, null, 'pending publication must not invent a listing URL');
assert.equal(distribution.officialRegistry.packageUrl, server.packages[0].identifier);
assert.equal(distribution.officialRegistry.sha256, server.packages[0].fileSha256);
assert.ok(readme.includes('GitHub approved PCP') && readme.includes('publication is pending'), 'README must separate verified approval from pending publication');
assert.ok(!readme.includes('approval remains external and unconfirmed'), 'README must not retain the superseded approval status');
const catalogResponse = await fetch(distribution.githubCatalog.searchUrl);
assert.ok(catalogResponse.ok, `GitHub catalog returned ${catalogResponse.status}`);
const catalogHtml = await catalogResponse.text();
const catalogEmbedded = catalogHtml.match(/data-target="react-app\.embeddedData">(.*?)<\/script>/s)?.[1];
assert.ok(catalogEmbedded, 'GitHub catalog result metadata is missing');
const catalogResults = JSON.parse(catalogEmbedded).payload?.mcpRegistryRoute?.serversData;
assert.ok(Array.isArray(catalogResults?.servers), 'GitHub catalog response shape changed');
assert.equal(catalogResults.metadata.total, 0, 'GitHub catalog search now has results: verify the live PCP listing/version and update distribution status');
assert.equal(catalogResults.servers.length, 0, 'pending-publication status needs review against new catalog results');


const actionDescription = actionYaml.match(/^description:\s*'([^']*)'/m)?.[1]?.trim();
assert.ok(actionDescription, 'action.yml must have a single quoted description');
assert.ok(actionDescription.length <= 125, 'Marketplace Action description must fit GitHub’s 125-character limit');

const registryUrl = 'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/latest';
const registryResponse = await fetch(registryUrl);
assert.ok(registryResponse.ok, `official MCP Registry returned ${registryResponse.status}`);
const registryPayload = await registryResponse.json();
assert.equal(registryPayload._meta['io.modelcontextprotocol.registry/official'].status, 'active');
const registryVersion = registryPayload.server.version;
const registryIsCurrent = registryVersion === version;
if (registryIsCurrent) {
  assert.equal(registryPayload.server.packages[0].identifier, server.packages[0].identifier, 'registry package URL must match server.json');
  assert.equal(registryPayload.server.packages[0].fileSha256, server.packages[0].fileSha256, 'registry checksum must match server.json');
  const releaseAsset = await fetch(`https://github.com/rishi-banerjee1/prompt-control-plane/releases/download/v${version}/pcp-engine-${version}.tgz`, { method: 'HEAD' });
  assert.ok(releaseAsset.ok, `GitHub release tarball returned ${releaseAsset.status}`);
} else {
  const [registryMajor, registryMinor, registryPatch] = registryVersion.split('.').map(Number);
  const [currentMajor, currentMinor, currentPatch] = version.split('.').map(Number);
  assert.ok(
    registryMajor < currentMajor ||
      (registryMajor === currentMajor && registryMinor < currentMinor) ||
      (registryMajor === currentMajor && registryMinor === currentMinor && registryPatch < currentPatch),
    `official MCP Registry latest (${registryVersion}) is newer than source (${version})`,
  );
}

const marketplaceResponse = await fetch('https://github.com/marketplace/actions/prompt-control-plane');
assert.ok(marketplaceResponse.ok, `GitHub Marketplace returned ${marketplaceResponse.status}`);
const marketplaceHtml = await marketplaceResponse.text();
const embedded = marketplaceHtml.match(/data-target="react-app\.embeddedData">(.*?)<\/script>/s)?.[1];
assert.ok(embedded, 'Marketplace metadata payload is missing');
const marketplace = JSON.parse(embedded).payload;
assert.equal(marketplace.action.description.trim(), actionDescription, 'Marketplace description must match action.yml');
const latestRelease = await fetch('https://github.com/rishi-banerjee1/prompt-control-plane/releases/latest', {
  method: 'HEAD',
  redirect: 'manual',
});
assert.equal(latestRelease.status, 302, 'GitHub latest release must redirect to its tag');
const publishedTag = new URL(latestRelease.headers.get('location'), latestRelease.url).pathname.split('/').pop();
assert.match(publishedTag, /^v\d+\.\d+\.\d+$/);
assert.equal(marketplace.releaseData.latestRelease?.tagName, publishedTag, 'Marketplace must match the latest published GitHub release');
assert.ok(marketplace.readmeHtml.includes('subcommand: optimize'), 'Marketplace README must position optimize as the primary Action command');
assert.ok(marketplace.readmeHtml.includes('href="https://registry.modelcontextprotocol.io/v0.1/servers/io.github.rishi-banerjee1%2Fpcp-engine/versions/latest"'), 'Marketplace README must link to the active official MCP Registry listing');
const publicReadmeResponse = await fetch('https://raw.githubusercontent.com/rishi-banerjee1/prompt-control-plane/refs/heads/main/README.md');
assert.ok(publicReadmeResponse.ok, 'public README must be reachable');
const publicReadme = await publicReadmeResponse.text();
assert.ok(marketplace.readmeHtml.includes('not searchable in GitHub'), 'Marketplace README must distinguish pending catalog publication from the active official Registry');
if (publicReadme.includes('GitHub approved PCP')) {
  assert.ok(marketplace.readmeHtml.includes('GitHub approved PCP') && marketplace.readmeHtml.includes('publication is pending'), 'Marketplace must match the approved, publication-pending status in public README');
}
if (registryIsCurrent) {
  assert.ok(marketplace.readmeHtml.includes(`@v${version}`), 'Marketplace README must show the current Action version');
  assert.ok(marketplace.readmeHtml.includes(`/releases/download/v${version}/pcp-engine-${version}.tgz`), 'Marketplace README must show the current source tarball');
}
assert.ok(!marketplace.readmeHtml.includes('maintained privately'), 'Marketplace README must not disclose private maintenance');
assert.ok(!pkg.scripts.prepare, 'Git source install must not require an install-time build');
await access(new URL('../dist/src/api.js', import.meta.url));

console.log(`Release surfaces match v${version}; MCP Registry ${registryVersion} and Marketplace checked.`);
