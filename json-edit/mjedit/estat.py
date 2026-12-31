"""e-Stat mesh table download, cache extraction, and CSV parsing."""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from .coverage import MeshCoverage
from .paths import AGE_BANDS, SOURCES


def decode_mesh_center(code: str) -> tuple[float, float] | None:
    """Return the (lat, lon) centre of a 9-digit 500 m JGD2011 mesh code."""
    code = code.strip()
    if len(code) != 9 or not code.isdigit():
        return None
    p, r = int(code[0:2]), int(code[2:4])
    q, s = int(code[4]), int(code[5])
    u, v, w = int(code[6]), int(code[7]), int(code[8])
    lat = (p * 40.0 / 60.0) + (q * 5.0 / 60.0) + (u * 0.5 / 60.0)
    lon = 100.0 + r + (s * 7.5 / 60.0) + (v * 0.75 / 60.0)
    if w in (3, 4):
        lat += 0.25 / 60.0
    if w in (2, 4):
        lon += 0.375 / 60.0
    lat += 0.125 / 60.0
    lon += 0.1875 / 60.0
    return lat, lon


def ensure_source_csv(kind: str, data_dir: Path) -> Path:
    """Find the extracted table in data_dir, downloading/extracting it if needed."""
    spec = SOURCES[kind]
    data_dir.mkdir(parents=True, exist_ok=True)
    csv_path = data_dir / spec["csv_name"]
    if csv_path.exists():
        return csv_path

    zips = sorted(data_dir.glob(f"*{spec['stats_id']}*.zip"))
    if not zips:
        zip_path = data_dir / f"{spec['stats_id']}.zip"
        print(f"Downloading {spec['url']} -> {zip_path}", file=sys.stderr)
        temp_zip = data_dir / f".{spec['stats_id']}.{os.getpid()}.tmp.zip"
        try:
            req = urllib.request.Request(spec["url"], headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=120) as response:
                temp_zip.write_bytes(response.read())
            os.replace(temp_zip, zip_path)
        finally:
            if temp_zip.exists():
                temp_zip.unlink()
        zips = [zip_path]

    for zip_path in zips:
        if csv_path.exists():
            break
        with zipfile.ZipFile(zip_path) as zf:
            names = zf.namelist()
            members = [n for n in names if n.lower().endswith(".txt")]
            preferred = [n for n in members if Path(n).name == spec["csv_name"]]
            chosen = preferred or members
            if not chosen:
                raise SystemExit(f"No .txt table found in {zip_path}: {names}")
            member = chosen[0]
            print(f"Extracting {member} from {zip_path}", file=sys.stderr)
            temp_csv = data_dir / f".{csv_path.name}.{os.getpid()}.tmp"
            try:
                with tempfile.TemporaryDirectory(dir=data_dir) as tmpdir:
                    zf.extract(member, tmpdir)
                    extracted = Path(tmpdir) / member
                    shutil.copyfile(extracted, temp_csv)
                try:
                    os.replace(temp_csv, csv_path)
                except PermissionError:
                    if not csv_path.exists():
                        raise
            finally:
                if temp_csv.exists():
                    temp_csv.unlink()
    if not csv_path.exists():
        raise SystemExit(f"Could not extract {spec['csv_name']} into {data_dir}")
    return csv_path


def parse_count(cell: str) -> int:
    cell = cell.strip()
    if cell in ("", "*", "-"):
        return 0
    try:
        return max(0, int(round(float(cell))))
    except ValueError:
        return 0


def read_mesh_rows(csv_path: Path, field: str, area: dict | None) -> list[dict]:
    coverage = MeshCoverage(area) if area is not None else None
    raw = csv_path.read_bytes().decode("cp932")
    lines = raw.splitlines()
    if len(lines) < 3:
        raise SystemExit(f"{csv_path} is too short to be an e-Stat mesh table")
    headers = [h.strip() for h in lines[0].split(",")]
    try:
        field_idx = headers.index(field)
    except ValueError:
        raise SystemExit(f"Column {field} not found in {csv_path}: {headers[:20]} ...")
    rows = []
    for line in lines[2:]:
        if not line.strip():
            continue
        parts = line.split(",")
        if not parts:
            continue
        code = parts[0].strip()
        pos = decode_mesh_center(code)
        if not pos:
            continue
        lat, lon = pos
        fraction = coverage.fraction(lat, lon) if coverage is not None else 1.0
        if fraction <= 0:
            continue
        cell = parts[field_idx].strip() if field_idx < len(parts) else ""
        rows.append({
            "mesh_code": code,
            "lat": lat,
            "lon": lon,
            "raw": parse_count(cell) if fraction == 1 else parse_count(cell) * fraction,
        })
    rows.sort(key=lambda r: r["mesh_code"])
    return rows


def read_age_sex_rows(csv_path: Path, area: dict) -> dict[str, dict[str, list[float]]]:
    """T001173 5-year band counts by sex for each mesh in the trade area."""
    coverage = MeshCoverage(area)
    raw = csv_path.read_bytes().decode("cp932")
    lines = raw.splitlines()
    if len(lines) < 3:
        raise SystemExit(f"{csv_path} is too short to be an e-Stat mesh table")
    headers = [h.strip() for h in lines[0].split(",")]
    if "T001173004" not in headers:
        raise SystemExit(f"{csv_path} does not look like a T001173 age/sex table")
    fields = ["HTKSYORI", "HTKSAKI", "GASSAN"] + [
        f"T001173{4 + 3 * band + sex:03d}"
        for band in range(len(AGE_BANDS))
        for sex in range(3)
    ]
    indices = []
    for name in fields[3:]:
        if name not in headers:
            raise SystemExit(f"Column {name} not found in {csv_path}")
        indices.append(headers.index(name))
    rows: dict[str, dict[str, list[float]]] = {}
    for line in lines[2:]:
        if not line.strip():
            continue
        parts = line.split(",")
        if not parts:
            continue
        code = parts[0].strip()
        pos = decode_mesh_center(code)
        if not pos:
            continue
        lat, lon = pos
        fraction = coverage.fraction(lat, lon)
        if fraction <= 0:
            continue
        counts = {"total": [], "male": [], "female": []}
        for band in range(len(AGE_BANDS)):
            for sex_offset, sex in enumerate(("total", "male", "female")):
                idx = indices[band * 3 + sex_offset]
                counts[sex].append(
                    parse_count(parts[idx] if idx < len(parts) else "") * fraction
                )
        rows[code] = counts
    return rows
