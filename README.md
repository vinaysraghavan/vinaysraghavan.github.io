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

- The `<head>`, nav, skip link, and footer are repeated in every page. When you change one, change them all.
- Mark the current page in the nav with `aria-current="page"`.

## Rebuilding the course pages

The course pages copy their head, nav, and footer from `docs/teaching.html`, so rebuild them after changing
the shared shell or the course content (`course-builder/*_weeks.py`):

```bash
python3 course-builder/build_dsp.py
python3 course-builder/build_rsn.py
python3 course-builder/build_ml.py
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
