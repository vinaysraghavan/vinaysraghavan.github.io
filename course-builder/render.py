"""Shared renderer for the interactive course pages (docs/dsp.html, docs/rsn.html).

Each course script (build_dsp.py, build_rsn.py) defines its content as data and calls build().
The output is plain static HTML; the demos themselves live in docs/course.js + docs/<course>.js.

Every class follows the same evidence-based structure:
  goal (measurable) → key idea (plain language) → demo → predict-then-explore prompts
  → check your understanding (retrieval with feedback) → topics and lesson plan.
"""
import pathlib
import re

SLOTS = ["10 min", "25 min", "30 min", "10 min"]
LABELS = ["Warm-up", "Mini-lecture", "Demo lab", "Exit ticket"]


def C(title, tool, goal, topics, plan, tryit):
    """One class. plan = [warm-up, mini-lecture, demo lab, (unused)]; the exit ticket is the class's check question."""
    return dict(title=title, tool=tool, goal=goal, topics=topics, plan=plan, tryit=tryit)


def li(items, indent=10):
    return "\n".join(" " * indent + f"<li>{t}</li>" for t in items)


def make_head(docs, title, desc, url, script, progress_key):
    teaching = (docs / "teaching.html").read_text()
    head = teaching[:teaching.index("<main")]
    foot = teaching[teaching.index("</main>"):].replace("</main>\n", "", 1)
    head = re.sub(r"<title>.*?</title>", f"<title>{title} · Vinay Raghavan</title>", head)
    for prop in ['name="description"', 'property="og:description"']:
        head = re.sub(rf'(<meta {prop} content=")[^"]*', r"\g<1>" + desc, head)
    head = re.sub(r'(<meta property="og:title" content=")[^"]*', r"\g<1>" + f"{title} · Vinay Raghavan", head)
    head = head.replace("https://vinaysraghavan.github.io/teaching.html", url)
    course = script.removesuffix(".js")
    head = head.replace("/img/share.jpg", f"/img/share-{course}.jpg")
    head = head.replace('<link rel="stylesheet" href="style.css">',
                        '<link rel="stylesheet" href="style.css">\n  <link rel="stylesheet" href="dsp.css">\n'
                        f'  <script src="course.js" defer></script>\n  <script src="{script}" defer></script>')
    head = head.replace("<body>", f'<body class="wide" data-progress="{progress_key}">')
    assert script in head and url in head and "data-progress" in head and f"share-{course}.jpg" in head
    return head, foot


def class_html(wn, cn, c, review):
    q, a = c["check"]
    plan_items = c["plan"][:3] + [f"{q} Collect answers to plan the next warm-up."]
    plan = "\n".join(f'            <li><span class="mins">{SLOTS[j]}</span><span><b>{LABELS[j]}:</b> {p}</span></li>'
                     for j, p in enumerate(plan_items))
    if review:
        rw, rc, rt = review
        plan += (f'\n            <li class="review"><span class="mins">↺</span><span><b>Spaced review:</b> open the warm-up with the check question from '
                 f'<a href="#week-{rw}-class-{rc}">class {rw}.{rc}</a> ({rt}).</span></li>')
    return f"""
      <section class="class" id="week-{wn}-class-{cn}" aria-labelledby="week-{wn}-class-{cn}-title">
        <div class="class-head"><span class="num">Class {wn}.{cn}</span></div>
        <h3 class="class-title" id="week-{wn}-class-{cn}-title">{c['title']}</h3>
        <p class="goal"><b>Goal</b>By the end of this class, you can {c['goal'][0].lower() + c['goal'][1:]}</p>
        <div class="key-idea"><b>Key idea</b><p>{c['idea']}</p></div>
        <div class="tool" data-tool="{c['tool']}">
          <p class="nojs">This interactive demo needs JavaScript.</p>
        </div>
        <h4>Explore: predict first, then try</h4>
        <p class="try-note">Before each step, write down what you expect. Then test it in the demo, and explain any surprise.</p>
        <ol class="try">
{li(c['tryit'])}
        </ol>
        <div class="check">
          <h4>Check your understanding</h4>
          <p>{q}</p>
          <details><summary>Show answer</summary><p>{a}</p></details>
        </div>
        <div class="class-cols">
          <div>
            <h4>Topics</h4>
            <ul>
{li(c['topics'], 14)}
            </ul>
          </div>
          <div>
            <h4>Lesson plan (75 minutes)</h4>
            <ul class="plan">
{plan}
            </ul>
          </div>
        </div>
        <label class="done-box"><input type="checkbox" data-id="w{wn}c{cn}"> I've completed class {wn}.{cn}</label>
      </section>"""


def outcome_links(nums):
    return ", ".join(f'<a href="#outcome-{n}">{n}</a>' for n in nums)


def week_html(i, w, weeks, flat):
    n = i + 1
    prev_link = f'<a href="#week-{n-1}">← Week {n-1}</a>' if n > 1 else "<span></span>"
    next_link = f'<a href="#week-{n+1}">Week {n+1} →</a>' if n < len(weeks) else '<a href="#project">Final project →</a>'
    parts = []
    for j, c in enumerate(w["classes"]):
        idx = 2 * i + j
        review = None
        if idx >= 3:  # revisit a class from about a week and a half earlier (spaced retrieval)
            rw, rc, rcls = flat[idx - 3]
            review = (rw, rc, rcls["title"])
        parts.append(class_html(n, j + 1, c, review))
    plural = "s" if len(w["outcomes"]) > 1 else ""
    return f"""
    <article class="week" id="week-{n}" aria-labelledby="week-{n}-title">
      <div class="week-head"><span class="num">Week {n}</span><span class="outcomes">Course outcome{plural} {outcome_links(w['outcomes'])}</span></div>
      <h2 class="week-title" id="week-{n}-title">{w['title']}</h2>
      <p class="week-goal">{w['goal']}</p>
      <ol class="week-toc">
        <li><a href="#week-{n}-class-1">Class {n}.1: {w['classes'][0]['title']}</a></li>
        <li><a href="#week-{n}-class-2">Class {n}.2: {w['classes'][1]['title']}</a></li>
      </ol>
{''.join(parts)}
      <section class="assignment">
        <h3>This week's assignment</h3>
        <p>{w['hw']} As in every problem set, one problem revisits an earlier week.</p>
      </section>
      <nav class="week-nav" aria-label="Week navigation">{prev_link}{next_link}</nav>
    </article>"""


HOW = """
    <h3>How each class runs</h3>
    <p>Every class follows the same rhythm, built on what research shows helps people learn: active engagement,
    prediction before observation, and frequent retrieval with feedback.</p>
    <ol class="rhythm">
      <li><b>Warm-up (10 min).</b> A question that brings back what students already know, often a check question from an earlier class (spaced review).</li>
      <li><b>Mini-lecture (25 min).</b> One key idea, shown in pictures before equations.</li>
      <li><b>Demo lab (30 min).</b> Students work in pairs on the class's demo. For each prompt, they predict what will happen, test it, and explain any surprise.</li>
      <li><b>Exit ticket (10 min).</b> The class's "Check your understanding" question, which shows whether the goal was met and shapes the next class.</li>
    </ol>
    <div class="callout self-study">
      <b>Learning on your own?</b> For each class, read the goal and key idea, work through the prompts in the demo
      (predict first), answer the check question before opening the answer, and tick the box to track your progress.
      Your progress is saved in this browser only.
    </div>"""

ASSESS = """
    <h3>Assessment</h3>
    <p>Most assessment is frequent and low-stakes, so that mistakes become feedback rather than penalties.</p>
    <ul>
      <li>Weekly problem sets: 30%. Each includes one problem from an earlier week. One resubmission per problem set is allowed.</li>
      <li>Weekly labs (Python notebooks): 25%</li>
      <li>Exit tickets and participation: 10%, graded on completion, not correctness</li>
      <li>Final project (proposal, report, and presentation): 35%, graded with the rubric below</li>
    </ul>"""

ACCESS = """
    <h3>Accessibility</h3>
    <p>Every demo can be operated from the keyboard, each plot has a text description, and a live readout states the key numbers in words.
    The pages follow your device's light or dark setting and can be printed.
    If anything here doesn't work for you, please <a href="mailto:vinaysraghavan@gmail.com">let me know</a>.</p>"""


def rubric(rows):
    body = "\n".join(f"        <tr><th scope=\"row\">{c}</th><td>{w}</td><td>{d}</td></tr>" for c, w, d in rows)
    return f"""
    <h3>How projects are graded</h3>
    <table class="rubric">
      <thead><tr><th scope="col">Criterion</th><th scope="col">Weight</th><th scope="col">What excellent work looks like</th></tr></thead>
      <tbody>
{body}
      </tbody>
    </table>
    <h3>Milestones</h3>
    <ul>
      <li><b>Week 12:</b> one-page proposal (question, data, planned methods), with written feedback within a week.</li>
      <li><b>Week 13:</b> in-class work sessions and a short check-in on a first result.</li>
      <li><b>Week 14:</b> a 10-minute presentation to the class, then a written report.</li>
    </ul>"""


def build(docs, fname, head, foot, weeks, *, h1, sub, wave, about, meta, outcomes, readings, project, rubric_rows):
    flat = [(i + 1, j + 1, c) for i, w in enumerate(weeks) for j, c in enumerate(w["classes"])]
    # every class must have its key idea and check; every outcome must be taught in some week
    for _, _, c in flat:
        assert c.get("idea") and c.get("check"), c["title"]
    covered = {n for w in weeks for n in w["outcomes"]}
    assert covered == set(range(1, len(outcomes) + 1)), covered

    rows = "\n".join(
        f'        <tr data-week="week-{i+1}"><td>Week {i+1}</td><td><a href="#week-{i+1}">{w["title"]}</a>'
        f'<ul class="sched-classes">'
        + "".join(f'<li data-class="w{i+1}c{j+1}"><a href="#week-{i+1}-class-{j+1}">{i+1}.{j+1} {c["title"]}</a></li>' for j, c in enumerate(w["classes"]))
        + f'</ul></td><td class="sched-outcomes">{outcome_links(w["outcomes"])}</td></tr>'
        for i, w in enumerate(weeks))
    outcome_list = "\n".join(f'      <li id="outcome-{k+1}">{o}</li>' for k, o in enumerate(outcomes))
    meta_html = "\n".join(f"      <div><b>{k}</b>{v}</div>" for k, v in meta)
    read_html = "\n".join(f"      <li>{r}</li>" for r in readings)
    ideas = "\n".join(f"      <li>{x}</li>" for x in project["ideas"])

    body = f"""<main id="main">
  <header class="page-head">
    <h1>{h1}</h1>
    <p>{sub}</p>
    <svg class="wave" viewBox="0 0 256 24" fill="none" aria-hidden="true">
      <path d="{wave}"
            stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </header>

  <section id="overview">
    <h2>About the course</h2>
    <p>{about}</p>

    <div class="course-meta">
{meta_html}
    </div>

    <h3>Learning outcomes</h3>
    <p>By the end of the course, students will be able to:</p>
    <ol class="outcomes-list">
{outcome_list}
    </ol>
    <p class="note">Each week lists the outcomes it builds toward, and the weekly problem sets, labs, and final project assess them.</p>
{HOW}
{ASSESS}

    <h3>Readings</h3>
    <ul class="sources">
{read_html}
    </ul>
{ACCESS}
  </section>

  <section id="schedule">
    <h2>Schedule</h2>
    <table class="schedule">
      <thead><tr><th scope="col">Week</th><th scope="col">Topic and classes</th><th scope="col">Outcomes</th></tr></thead>
      <tbody>
{rows}
        <tr><td>Weeks 13–14</td><td><a href="#project">Final project</a><ul class="sched-classes"><li>Work sessions, then presentations</li></ul></td><td class="sched-outcomes">all</td></tr>
      </tbody>
    </table>
    <div class="progress" aria-live="polite"><div class="track"><div id="progress-bar"></div></div><span id="progress-text"></span></div>
    <div class="toolbar"><button type="button" id="show-all" aria-pressed="false">Show all weeks</button></div>
  </section>

  <div id="weeks">{''.join(week_html(i, w, weeks, flat) for i, w in enumerate(weeks))}
  </div>

  <section id="project">
    <h2>Final project (weeks 13–14)</h2>
    <p class="goal"><b>Goal</b>{project['goal']}</p>
    <p>{project['about']}</p>
    <h3>Project ideas</h3>
    <ul>
{ideas}
    </ul>
{rubric(rubric_rows)}
  </section>
</main>
"""
    (docs / fname).write_text(head + body + "\n" + foot)
    tools = re.findall(r'data-tool="(\w+)"', body)
    print(fname, "ok:", len(tools), "demos,", len(set(tools)), "unique")
