"""Package only the tested PWA assets and checksum both release downloads."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

downloads = Path("artifacts")
files = ("index.html", "app.webmanifest", "sw.js", "icon-192.png", "icon-512.png", "NOTICES.txt")
bundle = downloads / "SafeShare-PWA.zip"
with ZipFile(bundle, "w") as output:
    for name in files:
        info = ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        info.external_attr = 0o100644 << 16
        output.writestr(info, (Path("dist") / name).read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)

with ZipFile(bundle) as check:
    assert check.testzip() is None
    for name in files:
        assert check.read(name) == (Path("dist") / name).read_bytes()

with (downloads / "SHA256SUMS").open("w", encoding="ascii", newline="\n") as sums:
    for path in (downloads / "SafeShare.html", bundle):
        line = f"{sha256(path.read_bytes()).hexdigest()}  {path.name}"
        sums.write(line + "\n")
        print(line)
