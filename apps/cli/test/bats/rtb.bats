#!/usr/bin/env bats
# Black-box tests of the packed and installed `rtb` CLI. Tests run in order
# and share one case, like a user working through it.

setup_file() {
  load helpers
  export CASE="$BATS_FILE_TMPDIR/case"
  export PHOTOS="$BATS_FILE_TMPDIR/photos"
  export PKG="$BATS_FILE_TMPDIR/package"
  mkdir -p "$PHOTOS"
  if has ffmpeg; then
    python3 "$CLI_DIR/test-support/make-jpeg.py" "$PHOTOS/IMG_0001.jpg" red "2023:02:02 11:00:00"
    python3 "$CLI_DIR/test-support/make-jpeg.py" "$PHOTOS/IMG_0002.jpg" blue "2023:02:03 09:30:00"
  else
    printf 'not really a photo 1' > "$PHOTOS/IMG_0001.jpg"
    printf 'not really a photo 2' > "$PHOTOS/IMG_0002.jpg"
  fi
  printf 'https://example.com/listing\n' > "$PHOTOS/listing.url"
}

setup() {
  load helpers
}

@test "installed rtb prints version and help" {
  run rtb --version
  assert_success
  assert_output "$(node -p "require('$CLI_DIR/package.json').version")"
  run rtb --help
  assert_success
  assert_output --partial "Not legal advice"
}

@test "commands outside a case fail with a clear message" {
  cd "$BATS_TEST_TMPDIR"
  run rtb list
  assert_failure 1
  assert_output --partial "No case here"
}

@test "case new creates the open folder format and keeps RTB details encrypted" {
  run rtb case new "Heat not working" --dir "$CASE" --file-number 910001234 --access-code SECRET-ACCESS-77
  assert_success
  assert_file_exists "$CASE/case.json"
  assert_file_exists "$CASE/secrets.enc.json"
  run grep -r -e 910001234 -e SECRET-ACCESS-77 "$CASE"
  assert_failure
  run rtb -C "$CASE" case rtb-details --show
  assert_success
  assert_output --partial "Dispute access code: SECRET-ACCESS-77"
}

@test "creating a case twice in the same folder is refused" {
  run rtb case new "Again" --dir "$CASE"
  assert_failure
  assert_output --partial "already exists"
}

@test "wrong passphrase is refused and changes nothing" {
  RTB_PASSPHRASE=wrong run rtb -C "$CASE" add "$PHOTOS/IMG_0001.jpg"
  assert_failure
  assert_output --partial "wrong passphrase"
  run rtb -C "$CASE" list
  assert_output --partial "No evidence yet"
}

@test "adding a folder works offline and uses the photos' EXIF dates" {
  run offline rtb -C "$CASE" add "$PHOTOS"
  assert_success
  assert_output --partial "Added 3 item(s)"
  assert_output --partial "web links are not accepted"
  if has ffmpeg; then
    assert_output --partial "captured 2023-02-02"
    assert_output --partial "captured 2023-02-03"
  fi
}

@test "check fails on missing details and web links, with exit code 1" {
  run offline rtb -C "$CASE" check
  assert_failure 1
  assert_output --partial "needs a description"
  assert_output --partial "does not accept web links"
}

@test "describe, remove and check pass offline" {
  run offline rtb -C "$CASE" remove 3
  assert_success
  run offline rtb -C "$CASE" describe 1 -t "Thermostat at 14 degrees" --description "Living room thermostat reads 14 C." --significance "Below a reasonable temperature."
  assert_success
  run offline rtb -C "$CASE" describe 2 -t "Cold radiator" --description "Bedroom radiator is cold." --significance "Heat not repaired."
  assert_success
  run offline rtb -C "$CASE" note "Call with landlord" --text "Landlord said next week." --significance "Shows I reported it."
  assert_success
  run offline rtb -C "$CASE" check
  assert_success
  assert_output --partial "not been timestamped yet"
}

@test "stamping with no network fails gracefully and keeps items unstamped" {
  run offline rtb -C "$CASE" stamp
  assert_failure 2
  assert_output --partial "Stamped 0"
  run rtb -C "$CASE" list
  assert_output --partial "timestamp: unstamped"
}

@test "stamp sends only 32-byte digests; upgrade confirms after a block" {
  run rtb -C "$CASE" stamp
  assert_success
  assert_output --partial "Stamped 3"
  run curl -sf "http://127.0.0.1:$FAKE_CAL_PORT/__requests"
  run node -e 'const r=JSON.parse(process.argv[1]).filter(x=>x.method==="POST"); if(!r.length||r.some(x=>x.bodyLength!==32)) process.exit(1)' "$output"
  assert_success
  mine
  run rtb -C "$CASE" upgrade
  assert_success
  assert_output --partial "Confirmed 3"
}

@test "verify passes offline" {
  run offline rtb -C "$CASE" verify
  assert_success
  assert_output --partial "OK   #1 Thermostat at 14 degrees"
}

@test "export works offline and writes the documented package" {
  run offline rtb -C "$CASE" export --out "$PKG" --zip
  assert_success
  assert_file_exists "$PKG/00-Digital-Evidence-Details-Summary.pdf"
  assert_file_exists "$PKG/README.txt"
  assert_file_exists "$PKG/verification/manifest.json"
  assert_file_exists "$PKG.zip"
  if has ffmpeg; then
    assert_file_exists "$PKG/01-Thermostat-at-14-degrees-2023-02-02.jpg"
  fi
}

@test "export refuses to overwrite a non-empty folder" {
  run rtb -C "$CASE" export --out "$PKG"
  assert_failure
  assert_output --partial "not empty"
}

@test "package: originals byte-identical and sha256sum -c passes" {
  cd "$PKG"
  run sha256sum -c SHA256SUMS
  assert_success
  run cmp "$PKG"/01-*.jpg "$PHOTOS/IMG_0001.jpg"
  assert_success
}

@test "package: the dispute access code appears nowhere" {
  run grep -r -a SECRET-ACCESS-77 "$PKG"
  assert_failure
  run unzip -p "$PKG.zip"
  refute_output --partial SECRET-ACCESS-77
}

@test "package: summary PDF is valid and says what the RTB needs" {
  has pdftotext || skip "pdftotext not installed"
  run pdftotext -layout "$PKG/00-Digital-Evidence-Details-Summary.pdf" -
  assert_success
  assert_output --regexp "RTB file number +910001234"
  assert_output --partial "Evidence 1: Thermostat at 14 degrees"
  assert_output --partial "Below a reasonable temperature."
  assert_output --partial "Anchored in Bitcoin block"
  if has qpdf; then
    run qpdf --check "$PKG/00-Digital-Evidence-Details-Summary.pdf"
    assert_success
    run qpdf --check "$PKG/verification/Verification-Appendix.pdf"
    assert_success
  fi
}

@test "package: HTML summary and appendix pass axe accessibility checks" {
  run node "$CLI_DIR/test-support/a11y-check.mjs" "$PKG/00-Digital-Evidence-Details-Summary.html" "$PKG/verification/Verification-Appendix.html"
  assert_success
  assert_output --partial "No accessibility violations"
}

@test "package: the official OpenTimestamps client reads every proof" {
  has ots || skip "opentimestamps-client (ots) not installed"
  cd "$PKG/verification"
  for proof in *.eas.json.ots; do
    run ots info "$proof"
    assert_success
    assert_output --partial "BitcoinBlockHeaderAttestation"
  done
}

@test "package: verify-eas.mjs works after the documented fresh npm install" {
  [ -n "${RTB_SLOW_TESTS:-}" ] || skip "set RTB_SLOW_TESTS=1 (downloads the EAS SDK from npm)"
  cp -r "$PKG" "$BATS_TEST_TMPDIR/fresh"
  cd "$BATS_TEST_TMPDIR/fresh/verification"
  run npm install --no-audit --no-fund --loglevel=error @ethereum-attestation-service/eas-sdk@2.10.0 ethers@6.17.0
  assert_success
  run node verify-eas.mjs
  assert_success
  assert_output --partial "All 3 signed records check out"
}

@test "verify catches a changed original" {
  cp -r "$CASE" "$BATS_TEST_TMPDIR/tampered"
  f=$(ls "$BATS_TEST_TMPDIR"/tampered/originals/*/IMG_0002.jpg)
  printf 'x' >> "$f"
  run rtb -C "$BATS_TEST_TMPDIR/tampered" verify
  assert_failure 1
  assert_output --partial "Original file has changed since it was added"
}

@test "backup and import round trip, fully offline" {
  export RTB_BACKUP_PASSPHRASE='bats backup passphrase'
  run offline rtb -C "$CASE" case backup "$BATS_FILE_TMPDIR/backup.zip"
  assert_success
  run unzip -p "$BATS_FILE_TMPDIR/backup.zip"
  refute_output --partial SECRET-ACCESS-77
  run offline rtb case import "$BATS_FILE_TMPDIR/backup.zip" --dir "$BATS_FILE_TMPDIR/restored"
  assert_success
  assert_output --partial "all files check out"
  RTB_BACKUP_PASSPHRASE=wrong run rtb case import "$BATS_FILE_TMPDIR/backup.zip" --dir "$BATS_FILE_TMPDIR/restored2"
  assert_failure
  [ ! -e "$BATS_FILE_TMPDIR/restored2" ]
}
