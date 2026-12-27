// The homepage's episode text, buttons and "Latest episode" card.
// Reads the real index.html, episode data, episode pages and player.js.
// "Latest episode" is run with a made-up episode, so no test depends on who is latest.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('index.html');
const player = read('assets/js/player.js');
const { episodes } = JSON.parse(read('assets/data/episodes.json'));
const byPath = new Map(episodes.map((episode) => [episode.site_path, episode]));

const decode = (text) => text
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const words = (markup) => decode(markup.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const only = (source, pattern, what) => {
  const found = [...source.matchAll(pattern)];
  assert.equal(found.length, 1, `expected exactly one ${what}, found ${found.length}`);
  return found[0][1];
};
const same = (left, right) => left.toUpperCase() === right.toUpperCase();

// Current titles read "Specific story | Guest Name".
const splitTitle = (title) => {
  const at = title.lastIndexOf(' | ');
  assert(at > 0, `episode title has no "| Guest Name": ${title}`);
  return { story: title.slice(0, at).trim(), guest: title.slice(at + 3).trim() };
};

const readCard = (markup, where) => ({
  where,
  title: words(only(markup, /class="episode-card-title">([\s\S]*?)<\/h\d>/g, `title in ${where}`)),
  guest: words(only(markup, /class="guest-role">([\s\S]*?)<\/span>/g, `guest in ${where}`)).split(' · ')[0],
  href: only(markup, /<a\b[^>]*\bhref="([^"]*)"/g, `link in ${where}`),
});
const topCard = () => readCard(only(page, /<aside class="hero-media-card[^>]*>([\s\S]*?)<\/aside>/g, 'top card'), 'the top card');
const guestCards = () => {
  const section = only(page, /<section class="section" id="guests">([\s\S]*?)<\/section>/g, 'guest section');
  const cards = [...section.matchAll(/<article class="episode-card">([\s\S]*?)<\/article>/g)];
  assert(cards.length > 0, 'the guest section has no cards');
  return cards.map((card, index) => readCard(card[1], `guest card ${index + 1}`));
};
const handSetCards = () => [topCard(), ...guestCards()];
// What "Latest episode" shows before the player fills it in, or if the player cannot.
const backup = () => ({
  title: words(only(page, /id="featuredEpisodeTitle">([\s\S]*?)<\/h2>/g, 'latest title')),
  guest: words(only(page, /id="featuredEpisodeGuest">([\s\S]*?)<\/div>/g, 'latest guest')),
  href: only(page, /id="featuredEpisodeButton" href="([^"]*)"/g, 'latest button'),
});

const episodeAt = (href, where) => {
  const episode = byPath.get(href);
  assert(episode, `${where} links to "${href}", which is not a current episode page`);
  return episode;
};

// Runs the whole of player.js against the ids that really exist in index.html.
const showLatest = async (episode) => {
  const elements = new Map();
  const makeElement = () => {
    const attributes = new Set(['srcset', 'target', 'rel']);
    return {
      textContent: '', href: '', src: '', style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {} }, paused: true,
      addEventListener() {}, setAttribute() {}, load() {}, pause() {}, closest: () => null, parentElement: null,
      removeAttribute(name) { attributes.delete(name); }, hasAttribute: (name) => attributes.has(name),
      getBoundingClientRect: () => ({ height: 80 }),
    };
  };
  for (const [, id] of page.matchAll(/\bid="([^"]+)"/g)) elements.set(id, makeElement());
  elements.get('featuredEpisodeGuest').textContent = backup().guest;
  const requested = [];
  const context = vm.createContext({
    document: { getElementById: (id) => elements.get(id) || null, querySelectorAll: () => [], body: makeElement() },
    window: { matchMedia: () => ({ matches: false }) },
    navigator: {},
    ResizeObserver: class { observe() {} },
    fetch: async (url) => { requested.push(url); return { ok: true, json: async () => structuredClone(episode) }; },
  });
  vm.runInContext(player, context);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requested, ['assets/data/latest-episode.json']);
  const note = elements.get('audioStatusNote').textContent;
  assert(!note.startsWith('Unable to load'), `player.js failed: ${note}`);
  return (id) => elements.get(id);
};

test("Every hand-set homepage title matches that episode's current title.", () => {
  for (const card of handSetCards()) {
    const { story } = splitTitle(episodeAt(card.href, card.where).title);
    assert(same(card.title, story), `${card.where} says "${card.title}"; the current title is "${story}"`);
  }
  const latest = backup();
  const { title } = episodeAt(latest.href, '"Latest episode" backup');
  assert(same(latest.title, title), `"Latest episode" backup says "${latest.title}"; the current title is "${title}"`);
});

test("Every homepage episode button opens that guest's own page.", () => {
  for (const card of [...handSetCards(), { where: '"Latest episode" backup', ...backup(), guest: splitTitle(backup().title).guest }]) {
    const { guest } = splitTitle(episodeAt(card.href, card.where).title);
    assert(same(card.guest, guest), `${card.where} is about ${card.guest} but opens ${guest}'s page`);
    const heading = words(only(read(`${card.href}index.html`), /<h1[^>]*>([\s\S]*?)<\/h1>/g, `heading on ${card.href}`));
    assert(heading.toUpperCase().endsWith(card.guest.toUpperCase()), `${card.href} is headed "${heading}", not ${card.guest}`);
  }
  const audioLink = only(page, /id="audioEpisode" href="([^"]*)"/g, 'audio bar link');
  assert.equal(audioLink, backup().href, 'the audio bar and "Latest episode" must open the same backup page');
});

test('No guest appears twice among the top card and guest cards.', () => {
  const guests = handSetCards().map((card) => card.guest.toUpperCase());
  const linked = handSetCards().map((card) => card.href);
  assert.deepEqual(guests.filter((guest, index) => guests.indexOf(guest) !== index), [], 'guest shown more than once');
  assert.deepEqual(linked.filter((href, index) => linked.indexOf(href) !== index), [], 'episode linked more than once');
});

test('"Latest episode" still updates by itself.', async () => {
  assert.match(page, /<script src="assets\/js\/player\.js"><\/script>/, 'the homepage must load the player');
  const shown = await showLatest({
    title: 'A Made-Up Story | Test Guest',
    summary: 'A made-up summary.',
    site_path: 'episodes/a-made-up-story-test-guest/',
    audio_url: 'https://example.test/made-up.mp3',
    youtube_url: 'https://www.youtube.com/watch?v=madeup12345',
    thumbnail_url: 'https://i.ytimg.com/vi/madeup12345/maxresdefault.jpg',
  });
  assert.equal(shown('featuredEpisodeTitle').textContent, 'A MADE-UP STORY | TEST GUEST');
  assert.equal(shown('featuredEpisodeDescription').textContent, 'A made-up summary.');
  assert.equal(shown('featuredEpisodeButton').href, 'episodes/a-made-up-story-test-guest/');
  assert.equal(shown('featuredEpisodeYoutube').href, 'https://www.youtube.com/watch?v=madeup12345');
  assert.equal(shown('featuredEpisodeImage').src, 'https://i.ytimg.com/vi/madeup12345/maxresdefault.jpg');
  assert.equal(shown('featuredEpisodeImage').hasAttribute('srcset'), false, 'the old photo must not override the new one');
  assert.equal(shown('siteAudio').src, 'https://example.test/made-up.mp3');
  assert.equal(shown('audioTitle').textContent, 'A MADE-UP STORY | TEST GUEST');
});

test('"Latest episode" always shows the guest\'s name above the title.', async () => {
  assert(page.indexOf('id="featuredEpisodeGuest"') < page.indexOf('id="featuredEpisodeTitle"'), 'the name goes above the title');
  const nameFor = async (episode) => (await showLatest(episode))('featuredEpisodeGuest').textContent;

  // Any current episode could be the latest, and the feed often leaves guest_name out.
  for (const { title } of episodes) assert.equal(await nameFor({ title }), splitTitle(title).guest, title);
  // A colon and "on" in the story must not be mistaken for the guest's name.
  assert.equal(await nameFor({ title: 'Burnout: A Nurse on Learning to Rest | Test Guest' }), 'Test Guest');
  // A name in the data wins, with the guest's role after it.
  assert.equal(await nameFor({ title: 'A Made-Up Story | Test Guest', guest_name: 'Dr. Test Guest', guest_title: 'Teacher' }), 'Dr. Test Guest · Teacher');
  // Before the player runs, or if it cannot, the backup text still names its guest.
  assert(same(backup().guest, splitTitle(episodeAt(backup().href, '"Latest episode" backup').title).guest),
    `the backup guest line says "${backup().guest}"`);
});
