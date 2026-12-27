// Home-page featured-episode kicker must stay populated even when the sync
// omits guest_name. Lesson: live Janelle Nightingale episode shipped without
// guest_name and the kicker went blank. player.js (homepage) and episodes.js
// (archive) each hold a deriveGuest helper; both must give the same names.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/player.js'), 'utf8');

const context = vm.createContext({
  document: { getElementById: () => null },
  window: { matchMedia: () => ({ matches: false }) },
});

// Execute player.js production definitions up to loadLatestEpisode so deriveGuest is callable.
const boundary = 'async function loadLatestEpisode';
assert(source.includes(boundary), 'loadLatestEpisode boundary must exist in player.js');
vm.runInContext(source.slice(0, source.indexOf(boundary)), context);
assert.equal(
  vm.runInContext('typeof deriveGuest', context),
  'function',
  'player.js must export a deriveGuest helper so the kicker can fall back to the title when guest_name is missing',
);

const cases = [
  {
    label: 'uses guest_name when present',
    episode: { guest_name: 'Carey Conley', title: 'Life Needs Vision' },
    expected: 'Carey Conley',
  },
  {
    label: 'falls back to pipe form when guest_name is missing (Janelle Nightingale regression)',
    episode: { title: 'Seeing People Beyond Their Labels | Janelle Nightingale' },
    expected: 'Janelle Nightingale',
  },
  {
    label: 'falls back to "<Topic>: <Name> on ..." form',
    episode: { title: 'From Policy to People: Mayor David Holt on Oklahoma City' },
    expected: 'Mayor David Holt',
  },
  {
    label: 'the name after the pipe wins over a colon and "on" in the story',
    episode: { title: 'Burnout: A Nurse on Learning to Rest | Test Guest' },
    expected: 'Test Guest',
  },
  {
    label: 'returns show name when nothing parseable is present',
    episode: { title: 'Episode 42' },
    expected: 'VOICES of OKC',
  },
  {
    label: 'treats a guest_name of only spaces as missing',
    episode: { title: 'A Made-Up Story | Test Guest', guest_name: '  ' },
    expected: 'Test Guest',
  },
  {
    label: 'handles missing title without throwing',
    episode: {},
    expected: 'VOICES of OKC',
  },
];

for (const { label, episode, expected } of cases) {
  context.episode = episode;
  const actual = vm.runInContext('deriveGuest(episode)', context);
  assert.equal(actual, expected, `deriveGuest: ${label} (got ${JSON.stringify(actual)})`);
}

// The archive page must name the same guest.
const archive = fs.readFileSync(path.join(root, 'assets/js/episodes.js'), 'utf8');
const archiveBoundary = 'async function loadEpisodes()';
assert(archive.includes(archiveBoundary), 'loadEpisodes boundary must exist in episodes.js');
const archiveContext = vm.createContext({ document: { getElementById: () => null } });
vm.runInContext(archive.slice(0, archive.indexOf(archiveBoundary)), archiveContext);
for (const { label, episode, expected } of cases) {
  archiveContext.episode = episode;
  assert.equal(vm.runInContext('deriveGuest(episode)', archiveContext), expected, `episodes.js deriveGuest: ${label}`);
}

console.log(`featured-guest fallback: ${cases.length} cases passed`);
