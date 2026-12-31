<img width="345" height="362" alt="cc" src="https://github.com/user-attachments/assets/fd40536d-bab8-43e3-a696-b4289aa19be7" />

# CodeCubix

A read-only code viewer for Android 8.0 and newer.

## Build
1. In Android Studio choose **File > Open** and select this `codecubix` folder.
2. Wait for Gradle sync (it downloads Gradle, the Android plugin and SDK 35 if needed).
3. Press **Run**, or **Build > Build APK(s)**.

## Prebuilt
1. Download and copy the codecubix.apk to your anfroid phone
2. Install the codecubix.apk

## Use
- **Open folder** picks a project folder. Android 11+ does not allow picking the storage root or the
  Download folder itself, so choose a subfolder.
- Tap folders to expand, tap files to open them in tabs.
- **A− / A+** or pinch with two fingers to resize the font.
- **↵** toggles word wrap. **⟳** locks landscape (rotating the phone also works).
- **◐** selects Dark, Light or Dusk.
- Files over 2 MB and binary files are not opened.

## Where things are
- `app/src/main/java/.../MainActivity.java` – folder picker and file reading
- `app/src/main/assets/app.js` – file tree, tabs, viewer; add file types in `TYPES`
- `app/src/main/assets/style.css` – theme colours

Syntax colouring uses highlight.js (BSD-3-Clause, see `assets/highlight-LICENSE.txt`).
