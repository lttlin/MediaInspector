# MediaInspector

**[Inspect Ember Lake ↗](https://lttlin.github.io/MediaInspector/)** · [简体中文](README.zh-CN.md) · [MIT license](LICENSE)

![MediaInspector showing the original Ember Lake video, frame timeline and file details](docs/workbench.png)

<details>
<summary>View the worked example</summary>

![Previewing three Ember Lake frames with frame 145 already bookmarked](docs/practice.png)

[Download the frame list · JSON](docs/ember-lake-frames.json)

Use this list with the built-in Ember Lake video.

</details>

## Which frame would you keep?

In **Ember Lake**, the birds are tiny. The difference between a silhouette and a speck can be a single frame. Open **Contact sheet**, set the range to **145–151**, and compare all seven images with their timestamps.

The PNG is useful for a review thread. For a decoder bug, export the JSON report and check the file details before sharing it.

## A first inspection

1. The **Ember Lake** sample opens paused. Use the arrow buttons to step through the flock, or drag the timeline. **Save frame** downloads a PNG. **Contact sheet** lets you review and export frames from all or part of the video without moving the playhead. The sample menu also opens the JPEG.
2. Drop one of your files anywhere or choose **Open file** (Ctrl/Cmd + O). Space toggles playback. Left and right arrows step through video frames or seek five seconds in audio when focus is outside the timeline and form controls.
3. Check **Overview** for grouped properties. **Metadata** shows selected embedded tags and technical identifiers. **JSON** previews the same report you can copy or download. Close the file with ×. The help menu reopens either sample.

| Input | Tools | Formats |
| --- | --- | --- |
| Video | Playback speeds, timeline, indexed thumbnails, frame and timecode jumps, frame stepping, A/B comparison, frame bookmarks, PNG capture and contact sheets, primary video and audio tracks | MP4, QuickTime, WebM, Matroska, MPEG-TS |
| Audio | Channel 1 peak envelope, sample peak and RMS, spectrum at the playhead, frequency probe | WAVE, MP3, M4A, AAC/ADTS, FLAC, Ogg with compatible codecs |
| Images | Fit, native pixels, wheel/button zoom, drag to pan, selected EXIF fields | JPEG, PNG, GIF, WebP, BMP, AVIF |

Supported containers can hold codecs your browser cannot play. Playback, image decoding, clipboard access, full screen and hardware decoding depend on the environment. Some files still yield useful track details without a preview. Empty, unrecognized and damaged files have recovery prompts. The app checks for common truncation cases and does not validate every byte. Animated images use the browser image viewer.

## Go to a frame or timecode

Choose **Go to** beside the playback clock. Press **G** to focus the frame number or **Shift+G** for the timecode. Enter a value in either field and press **Enter** or click its return arrow. A valid jump pauses playback. Invalid input leaves playback unchanged. **Esc** closes the controls without seeking. Changing the file discards pending input and decoding work.

- **Frame number** starts at 1. In Ember Lake, frame `145` starts at `00:06.000`. Frame `288` is the last frame.
- **Timecode** accepts seconds, `MM:SS` or `HH:MM:SS`, with up to three decimal places using a dot or comma. Try `6.5`, `00:06.500` or `00:00:06,500`. Zero selects the first indexed frame. The displayed end time selects the last.
- On variable-rate video, a time between timestamps selects the frame already on screen. A unique millisecond label takes priority so you can re-enter the time shown in the player or on a contact sheet. Only a verified decoded frame earns the **Exact frame** label.
- Without an index, frame jumps use the estimated rate and the video start time. If neither the index nor a usable rate is available, enter a timecode instead. These jumps remain approximate. The browser may move an early request to the first playable time.

## Compare two frames

1. Pause on an **Exact frame** and choose **Compare A/B** below the timeline. This keeps the current picture as reference A on the left. In Ember Lake, try frame `145`.
2. Step, seek or press **G** to choose B on the right. Jump to `151` to see the birds move. The readout shows both frame numbers and timecodes. **B − A** gives the signed difference in frames and time, here `+6` and `+00:00.250`. Time differences use the indexed presentation times, including on variable-rate video.
3. Drag the divider with a mouse or finger. With keyboard focus on the divider, use the arrow keys, **Home** or **End**. **Esc** returns focus to the comparison button so the arrows step frames again. Choose **Replace A** to keep the current picture as the new reference, or × beside it to clear A.

Playback and seeking hide the split until a paused frame is verified. If verification fails, try another frame. Comparison requires an index and a compatible decoder. The reference stays in memory until replaced, cleared or the file closes or changes. **Save frame** captures the current picture alone, even with the divider all the way to the right. The comparison never changes the JSON report or contact sheet.

## Bookmark and revisit frames

Pause on an **Exact frame** and choose **Bookmark** below the timeline, or press **M**. The same action removes the bookmark. In Ember Lake, try bookmarking frames `288`, `1` and `145` in that order. The strip will show them in video order at `00:00.000`, `00:06.000` and `00:11.958`.

- Select a thumbnail to pause and jump to its original indexed time. You can also use **Tab** and **Enter**. The current bookmark is highlighted only after verification. If decoding fails, select the thumbnail again to retry.
- Use × on a thumbnail to remove it, or **Clear all** to remove the whole set after confirmation. **Esc** returns focus to **Clear all**. Confirming returns focus to **Bookmark**. Collapse **Bookmarks** to keep just the count and actions visible.
- **Export PNG** saves exactly the bookmarked frames in chronological order as `MediaInspector.bookmarks.png`, with their original frame numbers and timecodes. During A/B comparison, bookmarks capture B. Export uses the stored thumbnails and leaves playback alone. Changing the set cancels any pending export.

Each video can have up to 12 bookmarks. They require a frame index and a compatible decoder. The thumbnails stay in memory for the open file, are excluded from JSON reports and disappear when you close or switch files or reload. Use **Save frame** for a full-resolution image.

### Resume a selection later

1. Choose **Save list** in **Bookmarks** to download `MediaInspector.bookmarks.json`. Keep the original video separately.
2. Reopen the video and choose **Import list** → **Choose a JSON list**, even if the strip is empty. Review the frame numbers, timecodes and new total. If you already bookmarked frame 145, the example below adds only 1 and 288.
3. Choose **Add new frames** to verify the new thumbnails without seeking. **Cancel** or **Esc** stops the import. Existing bookmarks stay intact if any frame fails. Switching videos cancels the import and clears the previous session.

Restoring a bookmark uses the same high-quality scaling and dark padding as saving it by hand. The app decodes one new frame at a time at its original size and releases it as soon as the thumbnail is ready.

**Matching timestamps cannot identify a video.** The app compares the indexed frame count, the last frame’s start time and each selected frame’s start time. Different pictures can share those timings. Times are rounded to integer microseconds for the list. Decoding uses the original timestamps, including on variable-rate video.

The list contains no file name, path, metadata, identifier or image data. It is separate from the inspection report. The file limit is 16 KiB and 12 entries. Repeated frames count once toward the 12-bookmark total. The three Ember Lake bookmarks produce this version 1 list.

```json
{
  "version": 1,
  "frameCount": 288,
  "lastTimeUs": 11958333,
  "frames": [
    { "frame": 1, "timeUs": 0 },
    { "frame": 145, "timeUs": 6000000 },
    { "frame": 288, "timeUs": 11958333 }
  ]
}
```

## Make a contact sheet

Choose **Contact sheet** below the timeline. Each new video starts with the full range. Enter **Start frame** and **End frame** to narrow it, or use **Full video** to reset both fields. The first frame is 1. In Ember Lake, try `145` through `149` for five frames from `00:06.000` to `00:06.167`. Enter the same frame twice to export a single tile.

Review the frame numbers and timecodes before choosing **Download PNG** or pressing **Enter** in a field. **Esc** closes the dialog without downloading. Focus returns to **Contact sheet** when the dialog closes. The sheet includes both endpoints and every frame in ranges of 12 or fewer. Longer ranges use 12 evenly spaced frame indices. Each tile shows the full picture, its original frame number and its indexed presentation time. On variable-rate video, the time intervals may differ.

The app requires a frame index and a compatible decoder. Invalid ranges block export. If any frame cannot be verified, no PNG is saved. There is no fallback to the full video. Click × beside the progress count to cancel. Closing or replacing the file also cancels a pending export. The download uses `MediaInspector.contact-sheet.png` and the selection stays out of the JSON report.

## How to read the results

- **Measured** covers bytes, declared tags, track properties and decoded samples. An embedded date or creator can be changed. Metadata alone cannot establish authenticity.
- **Inferred** (≈) includes the browser's MIME hint, dimensions-derived ratios, the overall bit rate from file size and duration, the packet count used as a frame count, and the frame rate estimated from up to 240 packets. **Unavailable** (—) becomes `null` in a report.
- **Exact frame** requires a decoded presentation timestamp within 2 microseconds of the indexed packet timestamp. Paused stepping uses sorted presentation times, including for variable frame rates. The frame number is a one-based index into those times. Indexing stops above 36,000 packets and can be skipped for large estimates, nonzero starts or ambiguous timestamps. Thumbnails require a compatible decoder and index.
- **Approximate seek** covers playback, scrubbing and missing or mismatched decoding or indexing. Without an index the step size uses the estimated frame rate, falling back to 1/30 second. The PNG filename records the mode. Only verified positions include a frame number in JSON.
- Standalone audio analysis uses the first decoded channel and a 4,096-sample Hann window. The linear-frequency spectrum displays −100 to 0 dBFS. Point at a frequency to read a bin. A quiet window below the display floor has no reported peak frequency. To bound memory, analysis is skipped above 64 MiB, above 48 million estimated samples across channels, or outside 8–96 kHz. File details remain available.

## Privacy and reports

By default, JSON preview, clipboard copy and export all omit the file name and metadata block. The download uses a generic name. Clear **Omit filename and tags from report** to include them for the current file. Opening a different file resets this control. Technical measurements such as size and duration remain visible. The toggle affects only the report. Single frames and contact sheets always use generic filenames. Check the pictures for visible private details before sharing.

The application reads local File objects in the tab. It requests the app and its own samples from the local server. Once loaded, user-file analysis and export work with the network disabled. There are no analytics, external fonts, URL imports or playlist fetching. Switching or closing a file revokes its object URL and disposes the media input. Only an explicit language preference is kept in local storage.

Reports use the `MediaInspector/1` schema, with stable field IDs, values, units where applicable, source status, selected tags and the current inspection position when relevant. They omit media bytes, embedded pictures, GPS fields and file paths. **Review the filename, free-text tags and dates before sharing.** Downloads and clipboard copies stay under your control.

## Languages and contributions

English, 简体中文, 繁體中文, 日本語, 한국어 and Español are included. The first visit tries `navigator.languages` in order, then `navigator.language`, falling back to English. Chinese scripts take precedence over region. The globe menu stores a manual selection and changes the document language without resetting the workspace.

Choose **Follow browser** to clear the saved language. Browser language changes then update the interface in place, keeping the open file, playhead and report privacy settings.

Each locale has its own [JSON dictionary](src/locales). Use [en.json](src/locales/en.json) for keys and English fallback strings. Keep machine IDs unchanged. Include translated accessible labels, errors and empty states when adding a control. Use synthetic fixtures and remove personal tags from any contributed examples.

## Use your own media locally

Use Node.js 22.18+ and npm. The repository includes the sample files.

```sh
npm ci
npm run dev
```

Open [127.0.0.1:4319](http://127.0.0.1:4319/). For the optimized app, stop the dev server, run `npm run build`, then `npm run preview`. Both servers bind to loopback on the same port. Serve the files over HTTP so the browser can load the bundled modules and examples.

## Test and reproduce

```sh
npm run format:check
npm test
npm run build
npm run test:browser
```

The browser suite uses a separate **mediainspector** Playwright project with local Chrome. It reuses the app on port 4319 or builds and starts a preview when the port is free. For Playwright Chromium, install that browser separately and set `MI_BROWSER=chromium`. Codec support varies by build. Eight additional tests run when FFmpeg is available with libmp3lame, FLAC, AAC, libopus and libvpx-vp9. These use digital silence and the original sample. Generated fixtures and failure screenshots stay under ignored `output/`.

[The sample script](scripts/sample.mjs) draws seeded mountain ridges, forests, a lookout, water and moving birds. Run `npm run sample` with FFmpeg and libx264 to regenerate the JPEG and the 12-second, 1600 × 900, 24 fps MP4 without an audio track. No external assets are fetched.

The app and original sample are [MIT licensed](LICENSE). Dependencies retain their own licenses. The build writes `dist/third-party-licenses.md`. The unmodified media reader is [Mediabunny](https://github.com/Vanilagy/mediabunny) under MPL-2.0. See the lockfile for the exact package versions.

---

[Field guide](https://lttlin.github.io/tools/mediainspector/) · [Other projects](https://lttlin.github.io/)
