from datetime import datetime, timedelta, timezone
from io import BytesIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from scripts.update_radar import collect
from scripts.publish_radar import FEED_NAME, git, write_feed_tree


NOW = datetime(2026, 12, 14, tzinfo=timezone.utc)
REPO = "example/project"
COMMIT_SOURCE = f"github:{REPO}:commits"
PAGE_TWO = "https://api.github.com/repositories/123/commits?per_page=100&page=2"
NEXT_PAGE = f'<{PAGE_TWO}>; rel="next"'


def catalog(mode):
    source = {"type": "github", "repo": REPO, "mode": mode}
    return [{"id": "project", "sources": [source]}]


def commit(number):
    return {
        "html_url": f"https://github.com/{REPO}/commit/{number}",
        "commit": {
            "message": f"Commit {number}",
            "committer": {"date": (NOW - timedelta(hours=number)).isoformat()},
        },
    }


def release(number, age):
    return {
        "html_url": f"https://github.com/{REPO}/releases/tag/{number}",
        "name": f"Release {number}",
        "draft": False,
        "published_at": (NOW - timedelta(days=age)).isoformat(),
    }


class GitHubPaginationTests(TestCase):
    @patch("scripts.update_radar.get_json")
    def test_recovers_commits_after_outage_and_fills_older_gaps(self, get_json):
        # A snapshot made before pagination had collected commit 98 but missed
        # older entries. The source then failed for several runs.
        previous = {
            "lastSuccess": {COMMIT_SOURCE: (NOW - timedelta(days=4)).isoformat()},
            "items": [{
                "entityId": "project",
                "source": COMMIT_SOURCE,
                "type": "github",
                "title": "Commit 98",
                "url": commit(98)["html_url"],
                "publishedAt": commit(98)["commit"]["committer"]["date"],
            }],
        }
        get_json.side_effect = [
            ([commit(number) for number in range(1, 101)], NEXT_PAGE),
            ([commit(101), commit(102), commit(2160), commit(2161)], ""),
        ]
        result = collect(catalog("commits"), previous, NOW)
        self.assertEqual(result["sources"][COMMIT_SOURCE], "ok")
        self.assertEqual(result["lastSuccess"][COMMIT_SOURCE], NOW.isoformat())
        self.assertEqual([item["url"] for item in result["items"]], [
            commit(number)["html_url"] for number in [*range(1, 103), 2160]
        ])
        query = parse_qs(urlsplit(get_json.call_args_list[0].args[0]).query)
        self.assertEqual(query, {"per_page": ["100"], "since": ["2026-09-14T23:59:59Z"]})
        self.assertEqual(get_json.call_args_list[1].args[0], PAGE_TWO)

    @patch("scripts.update_radar.get_json")
    def test_later_page_failure_preserves_the_previous_snapshot(self, get_json):
        get_json.return_value = ([commit(10)], "")
        previous = collect(catalog("commits"), {}, NOW - timedelta(hours=8))
        get_json.side_effect = [([commit(1)], NEXT_PAGE), OSError("temporarily unavailable")]
        result = collect(catalog("commits"), previous, NOW)
        self.assertEqual(result["sources"][COMMIT_SOURCE], "error")
        self.assertEqual(result["lastSuccess"], previous["lastSuccess"])
        self.assertEqual(result["items"], previous["items"])
        self.assertEqual(len(result["items"]), 1)

    @patch("scripts.update_radar.get_json")
    def test_checks_release_dates_after_an_older_page(self, get_json):
        release_page = "https://api.github.com/repositories/123/releases?per_page=100&page=2"
        get_json.side_effect = [
            ([release(1, 91)], f'<{release_page}>; rel="next"'),
            ([release(2, 1)], ""),
        ]
        result = collect(catalog("releases"), {}, NOW)
        self.assertEqual([item["url"] for item in result["items"]], [release(2, 1)["html_url"]])
        self.assertEqual(get_json.call_args_list[1].args[0], release_page)


class RadarSourceTests(TestCase):
    def test_public_snapshot_tree_has_the_exact_feed_path(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            git(root, "init", "-q")
            snapshot = root / "generated.json"
            snapshot.write_bytes(b"{}")
            tree = write_feed_tree(root, snapshot)
            self.assertEqual(git(root, "ls-tree", "--name-only", "-z", tree), FEED_NAME.encode("ascii") + b"\0")

    @patch("scripts.update_radar.urllib.request.urlopen")
    def test_rss_and_atom_keep_original_links_and_publication_dates(self, open_url):
        rss_url = "https://news.example.org/feed"
        atom_url = "https://lab.example.org/feed"
        rss = b"""<rss version="2.0"><channel>
          <item><title>New robot</title><link>https://news.example.org/robot</link>
            <pubDate>Sun, 13 Dec 2026 18:00:00 GMT</pubDate></item>
          <item><title>Undated item</title><link>https://news.example.org/unknown</link></item>
        </channel></rss>"""
        atom = b"""<feed xmlns="http://www.w3.org/2005/Atom">
          <entry><title>New paper</title><link href="/paper"/>
            <published>2026-12-13T11:00:00-08:00</published>
            <updated>2026-12-13T21:00:00Z</updated></entry>
        </feed>"""
        feeds = {rss_url: rss, atom_url: atom}
        open_url.side_effect = lambda request, **kwargs: BytesIO(feeds[request.full_url])
        entities = [
            {"id": "news", "sources": [{"type": "rss", "url": rss_url}]},
            {"id": "lab", "sources": [{"type": "rss", "url": atom_url}]},
        ]
        result = collect(entities, {}, NOW)
        self.assertEqual(
            [(item["type"], item["title"], item["url"], item["publishedAt"]) for item in result["items"]],
            [
                ("rss", "New paper", "https://lab.example.org/paper", "2026-12-13T19:00:00+00:00"),
                ("rss", "New robot", "https://news.example.org/robot", "2026-12-13T18:00:00+00:00"),
            ],
        )

    @patch.dict(os.environ, {"X_BEARER_TOKEN": "test-token"})
    @patch("scripts.update_radar.get_json")
    def test_x_matches_authors_and_deduplicates_the_older_post_url(self, get_json):
        x_source = "x:researcher"
        published = (NOW - timedelta(hours=3)).isoformat()
        get_json.return_value = ({
            "data": [{"id": "123", "author_id": "one", "created_at": published},
                     {"id": "456", "author_id": "unknown", "created_at": published}],
            "includes": {"users": [{"id": "one", "username": "Researcher"}]},
        }, "")
        entities = [{"id": "researcher", "sources": [{"type": "x", "handle": "Researcher"}]}]
        previous = {
            "lastSuccess": {x_source: (NOW - timedelta(days=1)).isoformat()},
            "items": [{"entityId": "researcher", "source": x_source, "type": "x", "title": "Old format",
                       "url": "https://x.com/i/web/status/123", "publishedAt": published}],
        }
        result = collect(entities, previous, NOW)
        self.assertEqual(result["sources"], {x_source: "ok"})
        self.assertEqual(len(result["items"]), 1)
        self.assertEqual(result["items"][0]["url"], "https://x.com/researcher/status/123")
        self.assertEqual(result["items"][0]["handle"], "researcher")
        query = parse_qs(urlsplit(get_json.call_args.args[0]).query)
        self.assertEqual(query["start_time"], ["2026-12-12T23:00:00Z"])
