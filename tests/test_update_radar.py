from datetime import datetime, timedelta, timezone
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from scripts.update_radar import collect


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
