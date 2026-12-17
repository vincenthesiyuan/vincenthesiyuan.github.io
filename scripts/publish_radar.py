"""Refresh and publish the public radar snapshot without touching the worktree."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
REMOTE_REF = "refs/heads/radar-data"
FEED_NAME = "radar-feed.json"


def git(root, *args, data=None, ok=(0,)):
    result = subprocess.run(["git", *args], cwd=root, input=data, stdout=subprocess.PIPE, check=False)
    if result.returncode not in ok:
        raise subprocess.CalledProcessError(result.returncode, result.args)
    return result.stdout


def write_feed_tree(root, snapshot):
    blob = git(root, "hash-object", "-w", str(snapshot)).strip()
    # Send bytes because a text pipe on Windows can append a carriage return to the path.
    entry = b"100644 blob " + blob + b"\t" + FEED_NAME.encode("ascii") + b"\n"
    return git(root, "mktree", data=entry).decode("ascii").strip()


def main():
    exists = git(ROOT, "ls-remote", "--exit-code", "origin", REMOTE_REF, ok=(0, 2))
    parent = ""
    if exists:
        git(ROOT, "fetch", "--no-tags", "origin", REMOTE_REF)
        parent = git(ROOT, "rev-parse", "FETCH_HEAD").decode("ascii").strip()

    with TemporaryDirectory() as directory:
        snapshot = Path(directory) / FEED_NAME
        collect = [sys.executable, str(ROOT / "scripts" / "update_radar.py"), "--output", str(snapshot)]
        if parent:
            previous = Path(directory) / "previous.json"
            previous.write_bytes(git(ROOT, "show", f"{parent}:{FEED_NAME}"))
            collect.extend(("--previous", str(previous)))
        subprocess.run(collect, cwd=ROOT, check=True)
        feed = json.loads(snapshot.read_text(encoding="utf-8"))
        if not feed["items"] and "ok" not in feed["sources"].values():
            raise ValueError("No available sources or retained items. The published snapshot was kept.")
        tree = write_feed_tree(ROOT, snapshot)

    parents = ["-p", parent] if parent else []
    commit = git(ROOT, "commit-tree", tree, *parents, "-m", "Update industry radar").decode("ascii").strip()
    git(ROOT, "push", "origin", f"{commit}:{REMOTE_REF}")
    print(f"Published snapshot {commit}")


if __name__ == "__main__":
    main()
