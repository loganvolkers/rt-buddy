"""Helpers for repack-apk.sh: swap a new JS bundle into an already-built APK.

usage:
  repack-apk.py manifest <res dir>                        print a sha256 line per file, sorted
  repack-apk.py swap <in.apk> <index.android.bundle> <out.apk>

`swap` copies every entry of <in.apk> in order, with its original compression
(the bundle and native libraries stay uncompressed), replaces
assets/index.android.bundle, and drops any old v1 signature files. The result is
unaligned and unsigned: run zipalign and apksigner on it next.
"""
import hashlib
import os
import sys
import zipfile

BUNDLE = "assets/index.android.bundle"
V1_SIGNATURE = (".SF", ".RSA", ".DSA", ".EC")


def manifest(root: str) -> None:
    lines = []
    for folder, _, files in os.walk(root):
        for name in files:
            path = os.path.join(folder, name)
            with open(path, "rb") as f:
                digest = hashlib.sha256(f.read()).hexdigest()
            lines.append(f"{digest}  {os.path.relpath(path, root)}")
    print("\n".join(sorted(lines)))


def swap(src: str, bundle: str, dst: str) -> None:
    with open(bundle, "rb") as f:
        new_bundle = f.read()
    replaced = False
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w") as zout:
        for info in zin.infolist():
            name = info.filename
            if name.startswith("META-INF/") and (name.endswith(V1_SIGNATURE) or name == "META-INF/MANIFEST.MF"):
                continue
            entry = zipfile.ZipInfo(name, date_time=info.date_time)
            entry.compress_type = info.compress_type
            entry.external_attr = info.external_attr
            entry.create_system = info.create_system
            if name == BUNDLE:
                data, replaced = new_bundle, True
            else:
                data = zin.read(info)
            zout.writestr(entry, data)
    if not replaced:
        sys.exit(f"{src} has no {BUNDLE}")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "manifest":
        manifest(sys.argv[2])
    elif len(sys.argv) == 5 and sys.argv[1] == "swap":
        swap(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        sys.exit(__doc__)
