"""Kelli Masters' episode uses her full video. Offline: runs the real publisher in a temporary folder."""
import contextlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import socket
import tempfile
import types
import unittest
from unittest.mock import patch
import urllib.request  # noqa: F401 - loaded here so every publish() run gets the same stand-in

ROOT = Path(__file__).resolve().parents[1]
PUBLISHER = ROOT / 'scripts/update_podbean_data.py'
DATA = 'assets/data/episodes.json'
MAP = 'assets/data/episode-map.json'
ARCHIVE = 'episodes/index.html'
KELLI = 'https://voicesofokc.podbean.com/e/game-changer-kelli-masters-story-of-influence-and-impact/'
KELLI_PATH = 'episodes/game-changer-kelli-masters-story-of-influence-and-impact/'
FULL = 'NL-LbcPgn6Y'
SHORT = '5F3Q_fWCifk'
VIDEO_FIELDS = ('youtube_url', 'thumbnail_url', 'artwork_url')


def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def videos(root):
    """Each episode's video link and artwork, by Podbean link."""
    return {e['podbean_url']: tuple(e.get(f) for f in VIDEO_FIELDS) for e in load(Path(root, DATA))['episodes']}


def image(video, size='maxresdefault'):
    return f'https://i.ytimg.com/vi/{video}/{size}.jpg'


def saved_small():
    """Videos whose own episode has the smaller image, which the publisher saves when its HD check fails."""
    pairs = ((e['youtube_url'].split('=')[-1], e.get('thumbnail_url')) for e in load(ROOT / DATA)['episodes'])
    return {video for video, art in pairs if art == image(video, 'hqdefault')}


def fake_image_check(no_hd):
    """Stands in for YouTube's image server only: every video has an HD image except those listed."""
    def check(request, timeout=None):
        url = getattr(request, 'full_url', request)
        match = re.fullmatch(r'https://i\.ytimg\.com/vi/([\w-]+)/maxresdefault\.jpg', url)
        if not match:
            raise AssertionError('Network forbidden: ' + url)
        return contextlib.nullcontext(types.SimpleNamespace(status=404 if match[1] in no_hd else 200))
    return check


@contextlib.contextmanager
def site_copy():
    """A throwaway copy of the files the publisher reads, with the Short in Kelli's saved data."""
    previous = os.getcwd()
    with tempfile.TemporaryDirectory() as tmp:
        for name in (DATA, MAP, ARCHIVE):
            Path(tmp, name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, Path(tmp, name))
        saved = load(Path(tmp, DATA))
        kelli = next(e for e in saved['episodes'] if e['podbean_url'] == KELLI)
        art = image(SHORT)
        kelli.update(youtube_url=f'https://www.youtube.com/watch?v={SHORT}', thumbnail_url=art, artwork_url=art)
        Path(tmp, DATA).write_text(json.dumps(saved), encoding='utf-8')
        os.chdir(tmp)
        try:
            yield Path(tmp)
        finally:
            os.chdir(previous)


def publish(no_hd=()):
    """Run the real website update on a feed listing every current episode."""
    entries = [dict(title=e['title'], link=e['podbean_url'], summary='Notes', published=e['published_at'],
                    enclosures=[{'href': e['audio_url']}],
                    image={'href': '' if 'i.ytimg.com' in e['artwork_url'] else e['artwork_url']})
               for e in load(ROOT / DATA)['episodes']]
    feedparser = types.ModuleType('feedparser')
    feedparser.parse = lambda _: types.SimpleNamespace(bozo=False, entries=entries, feed={})
    settings = {'PODBEAN_FEED_URL': 'fixture-only', 'YOUTUBE_CHANNEL_ID': '', 'YOUTUBE_API_KEY': ''}
    with patch.dict(os.environ, settings, clear=True), \
            patch.dict('sys.modules', {'feedparser': feedparser}), \
            patch('urllib.request.urlopen', side_effect=fake_image_check(no_hd)), \
            patch.object(socket.socket, 'connect', side_effect=AssertionError('Network forbidden')), \
            contextlib.redirect_stdout(io.StringIO()):
        runpy.run_path(str(PUBLISHER))


class KelliFullEpisode(unittest.TestCase):
    def assert_full_episode(self, root, size='maxresdefault'):
        watch = f'https://www.youtube.com/watch?v={FULL}'
        art = image(FULL, size)
        self.assertEqual(videos(root)[KELLI], (watch, art, art))

        page = Path(root, KELLI_PATH, 'index.html').read_text(encoding='utf-8')
        self.assertIn(f'<a class="action-pill" href="{watch}"', page)
        self.assertIn(f'<meta property="og:image" content="{art}"', page)
        self.assertIn(f'<meta name="twitter:image" content="{art}"', page)
        self.assertIn(f'<img src="{art}"', page)

        archive = Path(root, ARCHIVE).read_text(encoding='utf-8')
        cards = [c for c in re.findall(r'<article\b.*?</article>', archive, re.S) if KELLI_PATH.split('/')[1] in c]
        self.assertEqual(len(cards), 1)
        self.assertIn(f'src="{art}"', cards[0])

        for name in (DATA, KELLI_PATH + 'index.html', ARCHIVE):
            self.assertNotIn(SHORT, Path(root, name).read_text(encoding='utf-8'), name)

    def test_page_card_and_data_use_full_episode(self):
        """Kelli Masters' page, episode-list card and data all use her full episode, never the Short."""
        self.assert_full_episode(ROOT, 'hqdefault' if FULL in saved_small() else 'maxresdefault')

    def test_two_updates_keep_full_episode(self):
        """When the website update runs twice, Kelli stays on the full episode, even if the saved data still has the Short."""
        with site_copy() as site:
            for run in (1, 2):
                with self.subTest(run=run):
                    publish()
                    self.assert_full_episode(site)

    def test_other_episodes_unchanged(self):
        """Correcting Kelli's video leaves every other episode's video and artwork unchanged."""
        with site_copy() as site:
            before = videos(site)
            publish(no_hd=saved_small())
            after = videos(site)
        self.assertEqual(before.keys(), after.keys())
        self.assertGreater(len(after), 50)
        self.assertEqual({link for link in after if after[link] != before[link]}, {KELLI})


if __name__ == '__main__':
    unittest.main()
