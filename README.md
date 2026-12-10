# vinaysraghavan.github.io

Personal academic website of Vinay Raghavan, served by GitHub Pages from the `docs/` folder at
<https://vinaysraghavan.github.io/>. It is plain static HTML, CSS, and JavaScript with no site generator (`docs/.nojekyll`).

## Layout

| Path | What it is |
| --- | --- |
| `docs/index.html`, `research.html`, `publications.html`, `talks.html`, `teaching.html`, `tools.html`, `cv.html`, `404.html` | Main pages, edited by hand |
| `docs/style.css` | Shared styles (palette, nav, footer, typography, research tiles, tool cards) |
| `docs/dsp.html`, `docs/rsn.html`, `docs/ml.html` | Interactive course syllabi, **generated** by `course-builder/` (don't edit by hand) |
| `docs/course.js`, `docs/dsp.js`, `docs/rsn.js`, `docs/ml.js`, `docs/dsp.css` | Demos and styles for the course pages |
| `docs/eyetracking.html`, `docs/eyetracker.js`, `docs/eyetracker.css` | In-browser webcam eye tracker |
| `docs/speech.html`, `docs/speech.js`, `docs/speech-core.js`, `docs/speech.css` | In-browser speech analyzer |
| `docs/audio/`, `docs/data/` | Example recordings and the CMU Pronouncing Dictionary used by the speech analyzer |
| `docs/img/`, `docs/papers/`, `docs/Vinay_Raghavan_CV.pdf` | Images, paper PDFs, CV |
| `docs/fonts/` | Self-hosted Newsreader (variable WOFF2, latin + latin-ext, SIL Open Font License), declared at the top of `style.css` |
| `docs/sitemap.xml`, `docs/robots.txt` | Search-engine files; add new pages to the sitemap |

## Editing

Every page shares one shell, defined once in `course-builder/shell.py`: the `<head>` boilerplate (favicon, font,
stylesheet, Open Graph tags), the skip link, the nav, and the footer.

- **Page content:** edit the page in `docs/` directly, as before. Everything inside `<main>` is yours.
- **A page's title, description, share image, extra CSS/JS, or `<body>` class:** edit them in that page's `<head>`
  in `docs/`. The build reads them back from the file.
- **Anything shared** (nav items, footer links, favicon, fonts): edit `course-builder/shell.py`, then rebuild:

```bash
python3 course-builder/build_site.py
```

This rewrites the shell of every page and rebuilds the course pages. It never touches what's inside `<main>`.
The nav highlights the current page automatically; pages that sit under a nav section (the courses under
teaching, the tools under tools) are listed in `SECTION` in `shell.py`. To add a page, copy an existing one,
change its `<head>` and `<main>`, add it to `docs/sitemap.xml`, and run the build.

To check that every page matches the shell without changing anything (handy after editing a page's head by hand):

```bash
python3 course-builder/build_site.py --check
```

## Rebuilding the course pages

The course pages (`dsp.html`, `rsn.html`, `ml.html`) are generated entirely from `course-builder/`, so don't edit
them by hand. After changing course content (`course-builder/*_weeks.py`), rebuild them all with
`build_site.py` (above), or one at a time:

```bash
python3 course-builder/build_dsp.py
```

## Share images

Pages shared on social media use `docs/img/share.jpg` (the portrait) by default. The tools and courses have their own
1200×630 cards, `docs/img/share-<page>.jpg`, made from `course-builder/share-card.html`. To change one, edit its entry in
`CARDS` in that file and render it with headless Chrome, then convert to JPEG:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1200,630 --virtual-time-budget=4000 --screenshot="$PWD/share-ml.png" "file://$PWD/course-builder/share-card.html#ml"
```

```bash
sips -s format jpeg -s formatOptions 85 share-ml.png --out docs/img/share-ml.jpg
```

The course builder points each course page at `share-<course>.jpg` automatically.

## Previewing locally

```bash
python3 -m http.server -d docs 8000
```

Then open <http://localhost:8000/>.
