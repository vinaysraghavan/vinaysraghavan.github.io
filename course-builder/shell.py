"""The shared page shell: <head> boilerplate, skip link, nav, and footer, defined once for every page.

To change the nav, footer, favicon, fonts, or any other shared markup, edit this file, then run
    python3 course-builder/build_site.py
which rewrites the shell of every page in docs/ and rebuilds the course pages.

Each page's own settings (title, description, share image, extra CSS/JS, body class) stay in that page's
file in docs/, so you edit them there as usual; build_site.py reads them back and keeps them.
"""

SITE = "https://vinaysraghavan.github.io/"
NAME = "Vinay Raghavan"

# (file, label) in nav order.
NAV = [("research.html", "research"), ("publications.html", "publications"), ("talks.html", "talks"),
       ("teaching.html", "teaching"), ("tools.html", "tools"), ("cv.html", "cv")]

# Pages that live under a nav section without being in the nav themselves.
SECTION = {"dsp.html": "teaching.html", "rsn.html": "teaching.html", "ml.html": "teaching.html", "neuro.html": "teaching.html", "ling.html": "teaching.html", "bio.html": "teaching.html",
           "eyetracking.html": "tools.html", "speech.html": "tools.html",
           "glimpse.html": "tools.html", "playground.html": "tools.html",
           "frp.html": "tools.html", "saliency.html": "tools.html", "movement.html": "tools.html", "brain.html": "tools.html"}

# (href, label) for the row of pill links in the footer; hrefs without a scheme are site paths.
FOOTER_LINKS = [("mailto:vinaysraghavan@gmail.com", "email"),
                ("https://scholar.google.com/citations?user=uYoQgFgAAAAJ", "google scholar"),
                ("https://orcid.org/0000-0002-4387-0781", "orcid"),
                ("https://github.com/vinaysraghavan", "github"),
                ("https://www.linkedin.com/in/vinaysraghavan", "linkedin"),
                ("Vinay_Raghavan_CV.pdf", "cv (pdf)")]

# Pages whose footer leaves out the pill links (the home page already shows them in its intro).
NO_FOOTER_LINKS = {"index.html"}

ICON = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' "
        "fill='%23b5562f'/%3E%3Ctext x='16' y='22.5' font-family='Georgia,serif' font-size='17' font-style='italic' fill='%23f7f1e8' "
        "text-anchor='middle'%3Evr%3C/text%3E%3C/svg%3E")
FONT_PRELOAD = "fonts/newsreader-normal-latin.woff2"


def full_title(title):
    """'Research' -> 'Research · Vinay Raghavan'; the home page passes None and gets just the name."""
    return f"{title} · {NAME}" if title else NAME


def shell(file, title, desc, *, og_type="website", image="share.jpg", extra_head="", body_attrs="", noindex=False):
    """Return (top, bottom): everything before <main id="main"> and everything after </main>.

    file       the page's file name in docs/, e.g. "research.html"
    title      the page title without the site name (None for the home page)
    desc       meta and Open Graph description
    image      share image under docs/img/
    extra_head page-specific lines for <head> (stylesheets, scripts, JSON-LD), already indented
    body_attrs attributes for <body>, e.g. 'class="et-page"'
    noindex    keep the page out of search results (the 404 page); it then gets no canonical link
    """
    # The 404 page is served at any missing URL, so its links must be absolute.
    root = "/" if file == "404.html" else ""
    url = SITE if file == "index.html" else SITE + file
    t = full_title(title)
    current = file if any(f == file for f, _ in NAV) else SECTION.get(file)

    head = [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="utf-8">',
        '  <meta name="viewport" content="width=device-width, initial-scale=1">',
        f'  <title>{t}</title>',
        f'  <meta name="description" content="{desc}">',
        '  <meta name="robots" content="noindex">' if noindex else f'  <link rel="canonical" href="{url}">',
        f'  <meta property="og:type" content="{og_type}">',
        f'  <meta property="og:title" content="{t}">',
        f'  <meta property="og:description" content="{desc}">',
        f'  <meta property="og:url" content="{url}">',
        f'  <meta property="og:image" content="{SITE}img/{image}">',
        '  <meta name="twitter:card" content="summary_large_image">',
        f'  <link rel="icon" href="{ICON}">',
        f'  <link rel="preload" href="{root}{FONT_PRELOAD}" as="font" type="font/woff2" crossorigin>',
        f'  <link rel="stylesheet" href="{root}style.css">',
    ]
    if extra_head.strip():
        head.append(extra_head.rstrip("\n"))
    head += ['</head>', f'<body{" " + body_attrs if body_attrs else ""}>', '<a class="skip" href="#main">Skip to content</a>', '']

    nav = ['<nav class="nav">', '  <div class="nav-inner">', f'    <a class="home" href="{root or "./"}">{NAME}</a>', '    <ul>']
    for f, label in NAV:
        cur = ' aria-current="page"' if f == current else ""
        nav.append(f'      <li><a href="{root}{f}"{cur}>{label}</a></li>')
    nav += ['    </ul>', '  </div>', '</nav>', '', '']

    foot = ['<footer>', f'  {NAME} · Dept. of Biomedical Engineering, City College of New York']
    if file not in NO_FOOTER_LINKS:
        foot.append('  <ul class="links">')
        for href, label in FOOTER_LINKS:
            local = ":" not in href
            foot.append(f'      <li><a href="{root if local else ""}{href}">{label}</a></li>')
        foot.append('    </ul>')
    foot.append('</footer>')

    return "\n".join(head + nav), "\n".join(foot)
