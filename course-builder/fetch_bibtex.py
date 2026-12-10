"""Add a "bibtex" link to every paper in docs/publications.html.

Run from anywhere after adding a paper:  python3 course-builder/fetch_bibtex.py

For each paper whose title links to a DOI, this fetches its BibTeX from doi.org (once; existing files are kept,
so you can hand-edit them), saves it as docs/papers/bib/<doi>.bib, adds a "bibtex" link to the paper's links,
and writes docs/papers/raghavan.bib with every entry, linked from the top of the page.
It needs an internet connection; build_site.py does not, so the GitHub check never calls this.
"""
import pathlib
import re
import sys
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
DOCS = HERE.parent / "docs"
PAGE = DOCS / "publications.html"
BIB = DOCS / "papers" / "bib"
ALL = DOCS / "papers" / "raghavan.bib"


def fetch(doi):
    req = urllib.request.Request(f"https://doi.org/{doi}", headers={"Accept": "application/x-bibtex; charset=utf-8",
                                                                     "User-Agent": "publications-bibtex/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        text = r.read().decode("utf-8").strip()
    if not text.startswith("@"):
        raise ValueError("not BibTeX")
    # One field per line, which reads better than doi.org's single line.
    text = re.sub(r",\s*(\w+)\s*=\s*", r",\n  \1 = ", text, count=0)
    text = re.sub(r"\s*\}\s*$", "\n}", text) + "\n"
    # BibTeX month macros are three lowercase letters (jun), not June or Nov.
    text = re.sub(r"month = ([A-Za-z]+)", lambda m: f"month = {m.group(1)[:3].lower()}", text)
    # A unique, readable key: first author's surname + year + first long title word, e.g. Raghavan2023Distinct.
    surname = re.search(r"author = \{([^,}]+)", text).group(1).split()[-1]
    year = re.search(r"year = \{(\d{4})\}", text).group(1)
    word = next((w for w in re.findall(r"[A-Za-z]+", re.search(r"title = \{(.*?)\},\n", text).group(1)) if len(w) > 3), "")
    key = re.sub(r"[^A-Za-z0-9]", "", surname + year + word.capitalize())
    return re.sub(r"^@(\w+)\{[^,]*,", rf"@\1{{{key},", text, count=1)


def main():
    BIB.mkdir(parents=True, exist_ok=True)
    page = PAGE.read_text()
    entries, failed = [], []

    def add_link(m):
        item = m.group(0)
        href = re.search(r'<a class="title" href="([^"]+)"', item).group(1)
        if "doi.org/" not in href:
            return item
        doi = href.split("doi.org/", 1)[1]
        name = re.sub(r"[^A-Za-z0-9._-]", "-", doi) + ".bib"
        path = BIB / name
        if not path.exists():
            try:
                path.write_text(fetch(doi))
                print(f"fetched {doi}")
            except Exception as e:  # noqa: BLE001
                failed.append(f"{doi}: {e}")
                return item
        entries.append(path.read_text().strip())
        link = f'<a href="papers/bib/{name}">bibtex</a>'
        if link in item:
            return item
        if '<span class="extras">' in item:
            return re.sub(r'(<span class="extras">.*?)(</span>\s*</li>)', r"\1" + link + r"\2", item, count=1, flags=re.S)
        return re.sub(r"(\s*</li>)$", f'<br><span class="extras">{link}</span>' + r"\1", item, count=1)

    page = re.sub(r"<li>\s*<a class=\"title\".*?</li>", add_link, page, flags=re.S)
    PAGE.write_text(page)
    ALL.write_text("\n\n".join(entries) + "\n")
    print(f"{len(entries)} papers have BibTeX; all of them are in {ALL.relative_to(HERE.parent)}")
    if failed:
        print("Couldn't fetch:\n  " + "\n  ".join(failed))
        sys.exit(1)


if __name__ == "__main__":
    main()
