# Clearmark

A free, browser-only tool that removes static watermarks from images and videos.
Everything runs on the visitor's device. There is no server, no API and no build step.

## Project structure

```
clearmark/
├── index.html          Page markup
├── css/
│   └── styles.css      All styling (light and dark mode)
├── js/
│   ├── inpaint.js      The fill algorithm
│   ├── app.js          UI state, file loading, selection boxes
│   ├── watermark.js    Add-your-own watermark (text or logo)
│   ├── merge.js        Merge several clips into one video
│   ├── processors.js   Image and video processing
│   └── vendor/
│       └── mp4-muxer.js  MP4 writer library (MIT licence, see mp4-muxer.LICENSE)
├── assets/
│   └── favicon.svg
└── README.md
```

Scripts are plain files loaded in order (`inpaint.js`, `app.js`, `watermark.js`, `vendor/mp4-muxer.js`, `merge.js`, `processors.js`), so the
site also works when `index.html` is opened directly from disk.

## Video format

Videos are saved as MP4 (H.264 + AAC) when the browser supports it, which is the case in recent
desktop Chrome and Edge. Other browsers fall back to WebM. Phone galleries and YouTube may not open
WebM, so convert it to MP4 with HandBrake or FFmpeg:

```
ffmpeg -i cleaned.webm -c:v libx264 -pix_fmt yuv420p -r 30 -crf 20 -c:a aac -movflags +faststart cleaned.mp4
```

## Audio sync

The original audio is decoded and started at the first processed frame, which keeps sound and picture
aligned. If a particular video still drifts slightly, use the Audio sync box on the editing screen
(negative = sound earlier, positive = sound later) and process again.

## How merging keeps sound and picture in sync

Merge uses the browser's WebCodecs, so every picture and every block of sound gets an exact timestamp
on one shared timeline. It does not depend on how busy the computer is. Browsers without WebCodecs
fall back to a live-recording method, which can drift slightly. The Audio sync box on the merge
screen shifts the sound by a fixed amount if you ever need it (positive = later, negative = earlier).

## Run locally

Open `index.html` in a browser. For video, a local server is more reliable:

```
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Deploy free on GitHub Pages

1. Create a public repository and upload the contents of this folder, keeping the structure.
2. Open Settings, then Pages. Set the source to the `main` branch, root folder.
3. Your site goes live at `https://<username>.github.io/<repository>/`.

## Responsible use

Use this only on content you own or have permission to edit.
