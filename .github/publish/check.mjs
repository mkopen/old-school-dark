// Decides which stores need the version in package.json. Publishes nothing.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
const { publisher, name, version } = JSON.parse(readFileSync('package.json', 'utf8'));

function parse(v) {
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`"${v}" is not a version like 1.2.3.`);
  return v.split('.').map(Number);
}

function isNewer(a, b) {
  const [x, y] = [parse(a), parse(b)];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i !== -1 && x[i] > y[i];
}

function liveOnMarketplace() {
  const vsce = fileURLToPath(new URL('./node_modules/.bin/vsce', import.meta.url));
  const info = JSON.parse(execFileSync(vsce, ['show', `${publisher}.${name}`, '--json'], { encoding: 'utf8' }));
  return info.versions[0].version;
}

async function liveOnOpenVsx() {
  const res = await fetch(`https://open-vsx.org/api/${publisher}/${name}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open VSX answered ${res.status}. Run this again later.`);
  return (await res.json()).version;
}

// GitHub creates a missing environment with no protection, so make sure someone has to approve.
async function requireApproval() {
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/environments/publish`, {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}` },
  });
  const rules = res.ok ? (await res.json()).protection_rules ?? [] : [];
  if (!rules.some((r) => r.type === 'required_reviewers' && r.reviewers?.length)) {
    throw new Error('The "publish" environment has no required reviewer, so nothing will be published. ' +
      'Add one in the repository under Settings > Environments > publish.');
  }
}

function decide(store, live) {
  if (live === null) return [false, `${store}: not listed yet. Upload the first version by hand.`];
  if (live === version) return [false, `${store}: ${version} is already live. Nothing to do.`];
  if (!isNewer(version, live)) throw new Error(`${store} has ${live}, which is newer than ${version}.`);
  return [true, `${store}: ${live} is live. ${version} will be published after approval.`];
}

parse(version);
const [marketplace, marketplaceNote] = decide('Microsoft Marketplace', liveOnMarketplace());
const [openvsx, openvsxNote] = decide('Open VSX', await liveOnOpenVsx());
if (marketplace || openvsx) await requireApproval();

appendFileSync(GITHUB_OUTPUT, `version=${version}\nmarketplace=${marketplace}\nopenvsx=${openvsx}\n`);
appendFileSync(GITHUB_STEP_SUMMARY, `### Old School Dark ${version}\n\n- ${marketplaceNote}\n- ${openvsxNote}\n`);
