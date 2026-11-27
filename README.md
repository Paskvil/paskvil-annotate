# paskvil-annotate

simple SPA for image and screenshot annotation - no backend, no uploads, no watermarks

## features

- open an image from disk, drag & drop it, or paste it (`ctrl+v`)
- everything stays editable: select any annotation later, move it, resize it, change its color, width, font…
- tools: select, move (pan), line, arrow, polyline, rectangle, ellipse, freehand, highlighter, text, numbered steps, pixelate (redact), crop
- pan with `space`+drag (or middle mouse, or the wheel), zoom with `+`/`-` or `ctrl`+wheel
- undo/redo (`ctrl+z` / `ctrl+y`)
- export as png or jpg at the image's full resolution, or copy to the clipboard

shortcuts are listed in the right-hand panel when the select tool is active

## running it

plain static files, no build step. the design system (fonts, colours) is a git submodule, so clone with `--recursive` (or run `git submodule update --init` in an existing clone), then serve the folder with any web server, e.g.

```sh
python3 -m http.server 8000
```

then open http://localhost:8000. ES modules don't load from `file://`, so opening `index.html` directly won't work

live at https://annotate.paskvil.com/

## structure

- `index.html` - the page
- `.htaccess` - no directory listings, `woff2` type
- `css/app.css` - styling
- `js/main.js` - app state, input, rendering, panel, export
- `js/shapes.js` - the annotation model: drawing, bounds, hit testing, handles
- `js/icons.js` - inline SVG icons
- `design/` - [paskvil-design](https://github.com/Paskvil/paskvil-design) as a submodule: colours, Martian Mono and Schibsted Grotesk (SIL Open Font License, see `design/fonts/OFL-*.txt`)

## license

BSD 2-Clause, see `LICENSE`
