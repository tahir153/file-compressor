# Squish — File Compressor

A tiny, single-purpose web app that compresses **images** and **PDFs** the moment you drop them in. Everything runs in the browser — no server, no uploads, files never leave your machine.

## Use it

Just open `index.html` in any modern browser. That's it.

To serve it locally instead:

```bash
cd file-compressor
python3 -m http.server 4555
# open http://localhost:4555
```

## What it does

- **Drag & drop** (or browse) one or many files at once.
- **Images** (JPG/PNG/WebP) are re-encoded via canvas. Opaque images become JPEG; images with transparency become WebP. Very large images are downscaled to a 2400px max edge.
- **PDFs** are rasterized page-by-page (pdf.js) and re-embedded as compressed JPEGs into a new PDF (pdf-lib).
- A **compression-strength** slider trades size vs. quality.
- If compression would make a file *larger* (already-optimized inputs), the original is kept automatically.
- Each result shows the size saved and a one-click download.

## Notes

- PDF compression rasterizes pages, so selectable text becomes part of the image. Best for scan-heavy or image-heavy PDFs.
- Libraries (`pdf-lib`, `pdf.js`) load from a CDN, so the first load needs an internet connection.
