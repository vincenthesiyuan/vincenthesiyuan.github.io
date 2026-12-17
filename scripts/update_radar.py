"""Build the public industry feed from an explicit list of sources."""

import argparse
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET


GITHUB_RETENTION = timedelta(days=90)
X_RETENTION = timedelta(days=7)
GITHUB_API = "https://api.github.com"
ATOM = "{http://www.w3.org/2005/Atom}"


def get_json(url, token=None):
    headers = {"User-Agent": "viho-industry-radar", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=20) as response:
        return json.load(response), response.headers.get("Link", "")


def source_key(source):
    if source["type"] == "github":
        repo = source["repo"]
        mode = source.get("mode", "releases")
        if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo, re.ASCII) or mode not in {"releases", "commits"}:
            raise ValueError("Invalid GitHub source")
        return f"github:{repo}:{mode}"
    if source["type"] == "x" and re.fullmatch(r"[a-zA-Z0-9_]{1,15}", source["handle"]):
        return "x:" + source["handle"].lower()
    if source["type"] == "rss" and https_link(source["url"]):
        return "rss:" + source["url"]
    raise ValueError("Invalid source")


def https_link(url):
    parts = urllib.parse.urlsplit(url)
    return parts.scheme == "https" and bool(parts.hostname) and not (parts.username or parts.password)


def github_records(url, token):
    seen = set()
    while url:
        target = urllib.parse.urlsplit(url)
        if target.scheme != "https" or target.netloc != "api.github.com" or url in seen:
            raise ValueError("Invalid GitHub pagination URL")
        seen.add(url)
        records, links = get_json(url, token)
        if not isinstance(records, list):
            raise ValueError("Unexpected GitHub response")
        yield from records
        next_page = re.search(r'<([^>]+)>;\s*rel="next"', links)
        url = next_page.group(1) if next_page else None


def github_items(source, entity_id, cutoff):
    repo = source["repo"]
    mode = source.get("mode", "releases")
    query = {"per_page": 100}
    if mode == "commits":
        # The API's "since" is exclusive, while the feed includes the cutoff.
        since = cutoff.astimezone(timezone.utc) - timedelta(seconds=1)
        query["since"] = since.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"{GITHUB_API}/repos/{repo}/{mode}?{urllib.parse.urlencode(query)}"
    key = source_key(source)
    for item in github_records(url, os.getenv("GH_TOKEN")):
        if mode == "commits":
            commit = item["commit"]
            title = commit["message"].partition("\n")[0]
            published = commit["committer"]["date"]
        else:
            if item["draft"] or not item["published_at"]:
                continue
            title = item["name"] or item["tag_name"]
            published = item["published_at"]
        # Releases can be published out of order, so check each item's publication date.
        if datetime.fromisoformat(published) < cutoff:
            continue
        yield {
            "entityId": entity_id,
            "source": key,
            "type": "github",
            "title": " ".join(title.split())[:220] or repo,
            "url": item["html_url"],
            "publishedAt": published,
        }


def rss_items(source, entity_id):
    url = source["url"]
    request = urllib.request.Request(url, headers={"User-Agent": "viho-industry-radar"})
    with urllib.request.urlopen(request, timeout=20) as response:
        document = response.read(2_000_001)
    if len(document) > 2_000_000:
        raise ValueError("RSS feed exceeds 2 MB")
    root = ET.fromstring(document)
    if root.tag == "rss":
        channel = root.find("channel")
        if channel is None:
            raise ValueError("Invalid RSS channel")
        rows = (
            (item.findtext("title"), item.findtext("link"), item.findtext("pubDate"), parsedate_to_datetime)
            for item in channel.findall("item")
        )
    elif root.tag == ATOM + "feed":
        rows = (
            (entry.findtext(ATOM + "title"), next((
                link.get("href") for link in entry.findall(ATOM + "link")
                if link.get("rel", "alternate") == "alternate" and link.get("href")
            ), None), entry.findtext(ATOM + "published") or entry.findtext(ATOM + "updated"),
             datetime.fromisoformat)
            for entry in root.findall(ATOM + "entry")
        )
    else:
        raise ValueError("Unsupported feed format")

    for title, link, published, parse_date in rows:
        if not title or not link or not published:
            continue
        link = urllib.parse.urljoin(url, link.strip())
        if not https_link(link):
            continue
        try:
            timestamp = parse_date(published)
        except (TypeError, ValueError, OverflowError):
            continue
        if timestamp.tzinfo is None:
            continue
        yield {
            "entityId": entity_id,
            "source": source_key(source),
            "type": "rss",
            "title": " ".join(title.split())[:220],
            "url": link,
            "publishedAt": timestamp.astimezone(timezone.utc).isoformat(timespec="seconds"),
        }


def x_items(accounts, token, start):
    handles = " OR ".join(f"from:{handle}" for handle in accounts)
    query = urllib.parse.urlencode({
        "query": f"({handles}) -is:retweet -is:reply",
        "max_results": 30,
        "start_time": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "expansions": "author_id",
        "tweet.fields": "created_at",
    })
    result, _ = get_json(f"https://api.x.com/2/tweets/search/recent?{query}", token)
    if "errors" in result or ("data" not in result and result.get("meta", {}).get("result_count") != 0):
        raise ValueError("Unexpected X response")
    authors = {user["id"]: user["username"].lower() for user in result.get("includes", {}).get("users", [])}
    for post in result.get("data", []):
        handle = authors.get(post.get("author_id"))
        if handle in accounts and re.fullmatch(r"[0-9]+", post["id"]):
            yield {
                "entityId": accounts[handle],
                "source": "x:" + handle,
                "type": "x",
                "title": f"查看 @{handle} 的原帖",
                "handle": handle,
                "url": f"https://x.com/{handle}/status/{post['id']}",
                "publishedAt": post["created_at"],
            }


def collect(entities, previous, now):
    sources = {
        source_key(source): (entity["id"], source)
        for entity in entities for source in entity["sources"]
    }
    if len(sources) != sum(len(entity["sources"]) for entity in entities):
        raise ValueError("Duplicate source")
    status = dict.fromkeys(sources, "ok")
    checked_at = now.isoformat(timespec="seconds")
    github_cutoff = now - GITHUB_RETENTION
    last_success = previous.get("lastSuccess", {})
    items = []

    def read(keys, fetch):
        try:
            return list(fetch())
        except (OSError, ValueError, KeyError, TypeError, ET.ParseError) as error:
            reason = f"HTTP {error.code}" if isinstance(error, urllib.error.HTTPError) else type(error).__name__
            print(f"{', '.join(keys)}: {reason}", flush=True)
            status.update(dict.fromkeys(keys, "error"))
            return []

    with ThreadPoolExecutor(max_workers=6) as executor:
        github_jobs = [
            executor.submit(read, [key], lambda e=entity_id, s=source: github_items(s, e, github_cutoff))
            for key, (entity_id, source) in sources.items() if source["type"] == "github"
        ]
        rss_jobs = [
            executor.submit(read, [key], lambda e=entity_id, s=source: rss_items(s, e))
            for key, (entity_id, source) in sources.items() if source["type"] == "rss"
        ]
        handles = {key[2:]: entity_id for key, (entity_id, _) in sources.items() if key.startswith("x:")}
        x_keys = [f"x:{handle}" for handle in handles]
        x_token = os.getenv("X_BEARER_TOKEN")
        if handles and x_token:
            start = min(
                datetime.fromisoformat(last_success[key]) - timedelta(hours=1)
                if key in last_success else now - timedelta(days=2)
                for key in x_keys
            )
            start = max(now - X_RETENTION + timedelta(minutes=15), min(start, now - timedelta(minutes=15)))
            items.extend(read(x_keys, lambda: x_items(handles, x_token, start)))
        elif handles:
            status.update(dict.fromkeys(x_keys, "unconfigured"))
        for job in [*github_jobs, *rss_jobs]:
            items.extend(job.result())

    retained = {}
    for item in [*previous.get("items", []), *items]:
        source = item["source"]
        if source not in sources:
            continue
        published = datetime.fromisoformat(item["publishedAt"])
        cutoff = now - X_RETENTION if item["type"] == "x" else github_cutoff
        if cutoff <= published <= now:
            # Older X snapshots used a different URL for the same post ID.
            key = ("x", urllib.parse.urlsplit(item["url"]).path.rsplit("/", 1)[-1]) if item["type"] == "x" else item["url"]
            retained[key] = {**item, "entityId": sources[source][0]}

    return {
        "version": 1,
        "checkedAt": checked_at,
        "sources": status,
        "lastSuccess": {
            key: checked_at if result == "ok" else last_success[key]
            for key, result in status.items()
            if result == "ok" or key in last_success
        },
        "entities": entities,
        "items": sorted(retained.values(), key=lambda item: datetime.fromisoformat(item["publishedAt"]), reverse=True),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    catalog = Path(__file__).resolve().parents[1] / "radar" / "sources.json"
    entities = json.loads(catalog.read_text(encoding="utf-8"))["entities"]
    if len({entity["id"] for entity in entities}) != len(entities):
        raise ValueError("Duplicate entity ID")
    previous = json.loads(args.previous.read_text(encoding="utf-8")) if args.previous else {}
    result = collect(entities, previous, datetime.now(timezone.utc))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(result['items'])} items; {sum(state == 'error' for state in result['sources'].values())} failed sources")


if __name__ == "__main__":
    main()
