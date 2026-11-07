"""Write a small real JPEG (via ffmpeg) with an EXIF DateTimeOriginal.
usage: make-jpeg.py <out.jpg> <color> "YYYY:MM:DD HH:MM:SS" """
import struct
import subprocess
import sys

out, color, when = sys.argv[1], sys.argv[2], sys.argv[3]
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:s=320x240", "-frames:v", "1", out], check=True)
value = when.encode() + b"\0"
# Little-endian TIFF: IFD0 with an Exif IFD pointer; Exif IFD with DateTimeOriginal (0x9003).
ifd0 = struct.pack("<H", 1) + struct.pack("<HHII", 0x8769, 4, 1, 26) + struct.pack("<I", 0)
exif = struct.pack("<H", 1) + struct.pack("<HHII", 0x9003, 2, len(value), 44) + struct.pack("<I", 0)
tiff = b"II*\0" + struct.pack("<I", 8) + ifd0 + exif + value
app1 = b"Exif\0\0" + tiff
jpeg = open(out, "rb").read()
assert jpeg[:2] == b"\xff\xd8"
open(out, "wb").write(jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(app1) + 2) + app1 + jpeg[2:])
