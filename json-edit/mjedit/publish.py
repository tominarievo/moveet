"""Publish scenario data and the launcher page to the UI dev server folder."""

from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path

from .paths import WEB_DIR


def _atomic_replace(path: Path, writer) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        writer(temp)
        for attempt in range(5):
            try:
                os.replace(temp, path)
                return
            except PermissionError:
                if attempt == 4:
                    # Windows can deny replacing a file briefly opened by a reader.
                    writer(path)
                    return
                time.sleep(0.05)
    finally:
        if temp.exists():
            temp.unlink()


def _atomic_copy(source: Path, destination: Path) -> None:
    def write(temp: Path) -> None:
        shutil.copyfile(source, temp)

    _atomic_replace(destination, write)


def _atomic_write_text(destination: Path, text: str) -> None:
    def write(temp: Path) -> None:
        temp.write_text(text, encoding="utf-8", newline="\n")

    _atomic_replace(destination, write)


def publish_web_assets(publish_dir: Path, web_dir: Path = WEB_DIR) -> None:
    """Copy the launcher HTML/CSS/JS files without touching data/ or other files."""
    for source in sorted(web_dir.rglob("*")):
        if not source.is_file():
            continue
        destination = publish_dir / source.relative_to(web_dir)
        _atomic_copy(source, destination)


def publish_outputs(
    publish_dir: Path,
    *,
    scenario_path: Path,
    trips_csv: Path,
    shares_csv: Path,
    meta_path: Path,
    summary: dict,
    web_dir: Path = WEB_DIR,
) -> Path:
    publish_dir = publish_dir.resolve()
    publish_data = publish_dir / "data"
    publish_data.mkdir(parents=True, exist_ok=True)
    _atomic_copy(scenario_path, publish_data / "scenario.json")
    _atomic_copy(trips_csv, publish_data / "trips.csv")
    _atomic_copy(shares_csv, publish_data / "shares.csv")
    _atomic_copy(meta_path, publish_data / "meta.md")
    _atomic_write_text(
        publish_data / "summary.json",
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
    )
    publish_web_assets(publish_dir, web_dir)
    return publish_dir
