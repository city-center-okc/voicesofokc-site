# Feed-content security regression tests

Run from the repository root:

```sh
python3 -m unittest discover -s tests -v
node tests/test_summary_rendering.cjs
node tests/test_featured_guest_fallback.cjs
node tests/test_homepage_episodes.cjs
node --check assets/js/episodes.js
node --check assets/js/player.js
git diff --check
```

The Python integration test runs the actual publisher twice with an in-memory
feedparser fixture, cleared environment, disabled YouTube configuration, blocked
URL/socket requests, and output confined to a temporary directory. It does not
fetch Podbean data, contact Google, publish, or push. No additional packages are
required. The helper tests load definitions without the publisher entry point.

The Node tests execute production summary and archive-rendering definitions in a
VM with a minimal DOM test double. DOM element creation is forbidden during text
normalization. Tests cover six hostile summary forms in both consumers, escaped
archive output, ordinary text, nulls, truncation and retained episode links.
These are isolated logic tests, not a real-browser or live-deployment test.

`test_homepage_episodes.cjs` checks the hand-set homepage cards against
`assets/data/episodes.json` and runs all of `player.js` with a made-up latest
episode. If an episode is retitled, it fails until its homepage card is updated.

`test_kelli_full_episode.py` keeps Kelli Masters' episode on her full video. The
update script matches videos by title and then keeps the match, so a Short that
shared her episode's title stuck. An entry in `assets/data/episode-map.json` always
wins: add one there when an episode gets the wrong video. The test runs the real
publisher offline, in a temporary folder, on a feed built from the current episodes.
The checks on saved files accept YouTube's HD image or the smaller one the publisher
saves when its HD check fails, but only for the right video. The two-update test always
offers HD images and expects them to be used. Known limit: it needs more than 50 episodes
in the data, so it fails if the feed ever drops to 50 or fewer.

Python coverage includes entity decoding, script/style removal, JSON-LD round
trips with Unicode and backslashes, embedded comment markers in old JSON-LD,
ambiguous/missing/reversed markers, and two-run publication stability. Normal
formatted show notes, summary text, audio URLs and JSON output are checked.

Verification on 2026-10-20: all six Python tests and both JavaScript suites pass;
JavaScript syntax and whitespace checks pass. The same regression tests fail
against original commit c2f141eb4301ee46a0141e191e5d73dd03a44a32, detecting the
unsafe DOM parsing and archive marker/replacement behavior.

The prepared changes cover only the summary-to-HTML and archive JSON-LD findings.
Dependency/publishing permissions and transcription URL validation are unchanged.
Before a future deployment, run an isolated browser smoke test and verify the
production hosting/source configuration. No deployment is part of these tests.
