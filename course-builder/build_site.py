"""Apply the shared shell (shell.py) to every page in docs/, then rebuild the course pages.

Run from anywhere:  python3 course-builder/build_site.py
Add --check to only report which pages are out of date, without writing anything.

For each hand-edited page, this reads the page's own settings back from its current file (title, description,
og:type, share image, extra <head> lines, <body> attributes, whether it is noindex), keeps everything inside
<main> and any scripts after the footer exactly as they are, and regenerates the rest from shell.py.
The course pages (dsp, rsn, ml) are rebuilt from their own scripts, which use the same shell.
"""
import pathlib
import re
import runpy
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from shell import NAME, shell  # noqa: E402

DOCS = HERE.parent / "docs"
COURSES = {"dsp.html": "build_dsp.py", "rsn.html": "build_rsn.py", "ml.html": "build_ml.py"}


def grab(pattern, text, page, default=None):
    m = re.search(pattern, text, re.S)
    if m:
        return m.group(1)
    if default is None:
        sys.exit(f"{page}: couldn't find {pattern!r}. Is the page's <head> or footer hand-edited in an unusual way?")
    return default


def rebuild(path):
    page = path.name
    text = path.read_text()
    head = grab(r"^(.*?</head>)", text, page)

    title = grab(r"<title>(.*?)</title>", head, page)
    suffix = f" · {NAME}"
    title = title[: -len(suffix)] if title.endswith(suffix) else (None if title == NAME else title)
    desc = grab(r'<meta name="description" content="(.*?)">', head, page)
    og_type = grab(r'<meta property="og:type" content="(.*?)">', head, page, "website")
    image = grab(r'<meta property="og:image" content="[^"]*/img/(.*?)">', head, page, "share.jpg")
    noindex = '<meta name="robots" content="noindex">' in head
    extra = grab(r'<link rel="stylesheet" href="/?style\.css">\n(.*?)</head>', head, page)
    body_attrs = grab(r"<body([^>]*)>", text, page).strip()

    start = text.index('<main id="main">')
    end = text.index("</main>") + len("</main>")
    main = text[start:end]
    after_footer = text[text.index("</footer>") + len("</footer>"):]
    tail = after_footer[: after_footer.rindex("</body>")]

    top, bottom = shell(page, title, desc, og_type=og_type, image=image, extra_head=extra,
                        body_attrs=body_attrs, noindex=noindex)
    return top + main + "\n\n" + bottom + tail + "</body>\n</html>\n"


def main():
    check = "--check" in sys.argv
    stale = []
    for path in sorted(DOCS.glob("*.html")):
        if path.name in COURSES:
            continue
        new = rebuild(path)
        if new != path.read_text():
            stale.append(path.name)
            if not check:
                path.write_text(new)
    if check:
        print("Out of date: " + ", ".join(stale) if stale else "All hand-edited pages match shell.py.")
        sys.exit(1 if stale else 0)
    print("Updated: " + ", ".join(stale) if stale else "Hand-edited pages already matched shell.py.")
    for script in COURSES.values():
        runpy.run_path(str(HERE / script), run_name="__main__")


if __name__ == "__main__":
    main()
