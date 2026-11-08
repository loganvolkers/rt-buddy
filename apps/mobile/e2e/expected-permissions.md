# Why each Android permission is there

`check-apk.sh` fails the build if the APK asks for anything not in `expected-permissions.txt`. Add a line there only with a reason here.

| Permission | Why |
|---|---|
| CAMERA | Photos and videos of evidence. |
| RECORD_AUDIO | Audio recordings and video sound. |
| MODIFY_AUDIO_SETTINGS | Needed by expo-audio to set up recording. |
| WAKE_LOCK | Used by the audio recorder while recording. |
| INTERNET | Only to send SHA-256 fingerprints to OpenTimestamps calendars. |
| ACCESS_NETWORK_STATE | Added by React Native networking; lets requests fail fast offline. |
| DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION | Added by AndroidX; private to this app, not a user-facing permission. |

Removed on purpose (`blockedPermissions` in app.json): overlay (SYSTEM_ALERT_WINDOW), biometrics, vibration, storage and media read/write (the system pickers do not need them), and background audio services. Location and contacts are blocked too.
