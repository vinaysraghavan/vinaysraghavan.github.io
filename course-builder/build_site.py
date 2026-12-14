"""Apply the shared shell (shell.py) to every page in docs/, then rebuild the course pages.

Run from anywhere:  python3 course-builder/build_site.py
Add --check to only report which pages are out of date, without writing anything.

For each hand-edited page, this reads the page's own settings back from its current file (title, description,
og:type, share image, extra <head> lines, <body> attributes, whether it is noindex), keeps everything inside
<main> and any scripts after the footer exactly as they are, and regenerates the rest from shell.py.
The course pages (dsp, rsn, ml, neuro, ling, bio) are rebuilt from their own scripts, which use the same shell.
Finally it writes docs/sitemap.xml, with each page's last-changed date kept in course-builder/lastmod.json,
and regenerates the structured data (JSON-LD) for the papers listed in publications.html.
"""
import datetime
import hashlib
import html
import json
import pathlib
import re
import runpy
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from shell import NAME, SITE, shell  # noqa: E402

DOCS = HERE.parent / "docs"
COURSES = {"dsp.html": "build_dsp.py", "rsn.html": "build_rsn.py", "ml.html": "build_ml.py", "neuro.html": "build_neuro.py", "ling.html": "build_ling.py", "bio.html": "build_bio.py"}

# Sitemap order; pages not listed here are added after these, alphabetically. 404.html is never listed.
SITEMAP_ORDER = ["index.html", "research.html", "publications.html", "talks.html", "teaching.html", "cv.html",
                 "dsp.html", "rsn.html", "ml.html", "neuro.html", "ling.html", "bio.html", "tools.html", "eyetracking.html", "speech.html",
                 "glimpse.html", "playground.html", "frp.html", "saliency.html", "movement.html", "brain.html"]
# Remembers each page's content hash and the date it last changed, for the sitemap's <lastmod>.
LASTMOD = HERE / "lastmod.json"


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
    if page == "publications.html":
        extra = re.sub(r'  <script type="application/ld\+json">.*?</script>\n', "", extra, flags=re.S) + publications_ld(text)

    start = text.index('<main id="main">')
    end = text.index("</main>") + len("</main>")
    main = text[start:end]
    after_footer = text[text.index("</footer>") + len("</footer>"):]
    tail = after_footer[: after_footer.rindex("</body>")]

    top, bottom = shell(page, title, desc, og_type=og_type, image=image, extra_head=extra,
                        body_attrs=body_attrs, noindex=noindex)
    return top + main + "\n\n" + bottom + tail + "</body>\n</html>\n"


def strip_tags(fragment):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", fragment)).split())


def publications_ld(text):
    """schema.org ScholarlyArticle data for every paper in publications.html, so search engines can read the list.
    Generated from the page itself, so it never goes stale: edit the list, rebuild, and this follows."""
    articles = []
    for li in re.findall(r'<ol class="pubs">(.*?)</ol>', text, re.S):
        for item in re.findall(r"<li>(.*?)</li>", li, re.S):
            href, title = re.search(r'<a class="title" href="([^"]+)">(.*?)</a>', item, re.S).groups()
            authors = strip_tags(re.search(r'<span class="authors">(.*?)</span><br>', item, re.S).group(1))
            venue = strip_tags(re.search(r'<span class="venue"><em>(.*?)</em>', item, re.S).group(1))
            year = re.search(r'<span class="year">(\d{4})</span>', item).group(1)
            a = {"@type": "ScholarlyArticle", "headline": strip_tags(title), "url": href,
                 "author": [{"@type": "Person", "name": n.strip()} for n in authors.split(",")],
                 "datePublished": year, "isPartOf": {"@type": "Periodical", "name": venue}}
            if "doi.org/" in href:
                a["identifier"] = {"@type": "PropertyValue", "propertyID": "DOI", "value": href.split("doi.org/", 1)[1]}
            articles.append(a)
    data = json.dumps({"@context": "https://schema.org", "@graph": articles}, ensure_ascii=False, separators=(",", ":"))
    return f'  <script type="application/ld+json">\n  {data}\n  </script>\n'


def git_date(path):
    """The date of the last commit that touched path (used once, to seed lastmod.json)."""
    out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", str(path)], cwd=HERE.parent,
                         capture_output=True, text=True).stdout.strip()
    return out or datetime.date.today().isoformat()


def sitemap(check):
    """Write docs/sitemap.xml with a <lastmod> per page. A page's date moves to today only when its HTML changes,
    so rebuilding an unchanged site changes nothing (and committing doesn't make the sitemap stale)."""
    known = json.loads(LASTMOD.read_text()) if LASTMOD.exists() else {}
    pages = [p.name for p in DOCS.glob("*.html") if p.name != "404.html"]
    pages = [p for p in SITEMAP_ORDER if p in pages] + sorted(set(pages) - set(SITEMAP_ORDER))
    today = datetime.date.today().isoformat()
    record = {}
    for page in pages:
        sha = hashlib.sha256((DOCS / page).read_bytes()).hexdigest()[:16]
        old = known.get(page)
        date = old["date"] if old and old["sha"] == sha else (git_date(DOCS / page) if not old else today)
        record[page] = {"sha": sha, "date": date}
    urls = "".join(f"  <url><loc>{SITE if p == 'index.html' else SITE + p}</loc><lastmod>{record[p]['date']}</lastmod></url>\n"
                   for p in pages)
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           + urls + "</urlset>\n")
    rec = json.dumps(record, indent=1) + "\n"
    changed = [f for f, new in ((DOCS / "sitemap.xml", xml), (LASTMOD, rec)) if not f.exists() or f.read_text() != new]
    if not check:
        for f, new in ((DOCS / "sitemap.xml", xml), (LASTMOD, rec)):
            f.write_text(new)
    return [f.name for f in changed]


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
        stale += sitemap(check=True)
        print("Out of date: " + ", ".join(stale) if stale else "All hand-edited pages and the sitemap match.")
        sys.exit(1 if stale else 0)
    print("Updated: " + ", ".join(stale) if stale else "Hand-edited pages already matched shell.py.")
    for script in COURSES.values():
        runpy.run_path(str(HERE / script), run_name="__main__")
    changed = sitemap(check=False)
    if changed:
        print("Updated: " + ", ".join(changed))


if __name__ == "__main__":
    main()
