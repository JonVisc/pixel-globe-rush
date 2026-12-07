import gzip
import json
import sys
from pathlib import Path
from zipfile import ZipFile


def main(source):
    regions = {}
    for line in (source / "admin1CodesASCII.txt").read_text(encoding="utf-8").splitlines():
        code, name, *_ = line.split("\t")
        regions[code] = name

    places = []
    with ZipFile(source / "cities500.zip") as archive:
        for raw_line in archive.open("cities500.txt"):
            row = raw_line.decode("utf-8").rstrip("\n").split("\t")
            if row[7] in {"PPLH", "PPLQ", "PPLW", "PPLX"}:
                continue
            places.append([
                int(row[0]), row[1], row[2] if row[2] != row[1] else "",
                round(float(row[4]), 4), round(float(row[5]), 4), row[8], row[10], int(row[14]),
            ])
    places.sort(key=lambda place: (-place[-1], place[0]))
    payload = json.dumps([regions, places], ensure_ascii=False, separators=(",", ":"))
    Path("data/geonames-places.json.gz").write_bytes(gzip.compress(payload.encode(), mtime=0))
    print(f"Wrote {len(places):,} searchable places")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
