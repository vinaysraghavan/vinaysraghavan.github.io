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

## Previewing locally

```bash
python3 -m http.server -d docs 8000
```

Then open <http://localhost:8000/>.
