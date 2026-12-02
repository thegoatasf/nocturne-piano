'use strict';
const { repository } = require('./package.json');
const { pathname } = new URL(repository);
const releases = 'https://github.com' + pathname + '/releases';
const latest = 'https://api.github.com/repos' + pathname + '/releases/latest';

// Nocturne publishes stable releases with three numeric version components.
function versionParts(value) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  return match && match.slice(1).map(BigInt);
}
async function availableUpdate(installed, fetchRelease = fetch) {
  const build = /^v?(\d+\.\d+\.\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(installed);
  const current = build && versionParts(build[1]);
  if (!current) return null;
  const response = await fetchRelease(latest, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Nocturne-Piano/' + installed },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) return null;
  const release = await response.json();
  const next = versionParts(release.tag_name);
  if (!next || release.draft || release.prerelease) return null;
  const difference = next.findIndex((n,i) => n !== current[i]);
  if (difference < 0 ? !build[2] : next[difference] < current[difference]) return null;
  if (!release.assets?.some(asset => asset.name === 'Nocturne.exe' && asset.state === 'uploaded')) return null;
  return { version: next.join('.'), url: releases + '/tag/' + encodeURIComponent(release.tag_name) };
}
module.exports = { availableUpdate };
