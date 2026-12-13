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
│   └── processors.js   Image and video processing
├── assets/
│   └── favicon.svg
└── README.md
```

Scripts are plain files loaded in order (`inpaint.js`, `app.js`, `processors.js`), so the
site also works when `index.html` is opened directly from disk.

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
