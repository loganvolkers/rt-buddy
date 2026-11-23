"""Fail if the APK contains classes matching known tracker signatures (Exodus Privacy list)."""
import json
import re
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

apk, dexdump = sys.argv[1], sys.argv[2]

# A small built-in list, used if the Exodus list cannot be downloaded.
FALLBACK = {
    "Google Firebase Analytics": r"com.google.firebase.analytics",
    "Google Analytics": r"com.google.android.gms.analytics",
    "Google AdMob": r"com.google.android.gms.ads",
    "Facebook SDK": r"com.facebook.(appevents|ads|core)",
    "Firebase Crashlytics": r"com.google.firebase.crashlytics",
    "Sentry": r"io.sentry",
    "Segment": r"com.segment.analytics",
    "Amplitude": r"com.amplitude",
    "Mixpanel": r"com.mixpanel",
    "AppsFlyer": r"com.appsflyer",
    "Adjust": r"com.adjust.sdk",
    "Branch": r"io.branch",
    "Bugsnag": r"com.bugsnag",
    "OneSignal": r"com.onesignal",
}
try:
    req = urllib.request.Request("https://reports.exodus-privacy.eu.org/api/trackers", headers={"User-Agent": "rt-buddy-ci"})
    data = json.load(urllib.request.urlopen(req, timeout=30))
    sigs = {t["name"]: t["code_signature"] for t in data["trackers"].values() if t.get("code_signature")}
    print(f"Loaded {len(sigs)} tracker signatures from Exodus Privacy")
except Exception as e:  # noqa: BLE001
    print(f"::warning::Could not download the Exodus tracker list ({e}); using the built-in list")
    sigs = FALLBACK

classes = set()
with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(apk) as z:
    for name in z.namelist():
        if re.fullmatch(r"classes\d*\.dex", name):
            path = z.extract(name, tmp)
            # errors="replace": dex strings are Modified UTF-8, which Python's decoder can reject.
            out = subprocess.run([dexdump, "-l", "plain", path], capture_output=True, text=True, errors="replace").stdout
            for m in re.finditer(r"Class descriptor\s*:\s*'L([^;]+);'", out):
                classes.add(m.group(1).replace("/", "."))
print(f"Scanned {len(classes)} classes")

found = {}
for name, sig in sigs.items():
    try:
        rx = re.compile(sig)
    except re.error:
        continue
    hits = [c for c in classes if rx.search(c)]
    if hits:
        found[name] = hits[:3]
if found:
    for name, hits in found.items():
        print(f"::error::Tracker found: {name} ({', '.join(hits)})")
    sys.exit(1)
print("No known trackers found.")
