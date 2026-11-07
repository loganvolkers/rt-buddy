"""Print a compact view of a uiautomator dump: one line per element with text, id or description."""
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
for n in root.iter("node"):
    text, rid, desc = n.get("text", ""), n.get("resource-id", ""), n.get("content-desc", "")
    if text or rid or desc:
        print(f"{n.get('class','').split('.')[-1]:<14} text={text!r:<40.40} id={rid!r:<45.45} desc={desc!r:.40} {n.get('bounds','')}")
