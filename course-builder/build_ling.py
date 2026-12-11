"""Build docs/ling.html (Interactive Computational Linguistics syllabus). Run from anywhere: python3 course-builder/build_ling.py"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from ling_weeks import WEEKS  # noqa: E402
from ideas import LING, attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive Introduction to Computational Linguistics syllabus"
DESC = ("A 12-week introduction to computational linguistics with two classes per week, each built around an interactive browser demo: "
        "word statistics and tokenization, language models and smoothing, tagging and parsing, word embeddings and attention, "
        "and how models of language connect to reading, listening, and the brain.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/ling.html", "ling.js", "ling-syllabus-classes")
attach(WEEKS, LING)

# The header wave: a line of "words" of different lengths, like text seen from far away.
WORDS = [9, 4, 14, 6, 11, 3, 16, 7, 5, 12, 8, 4, 13, 6, 10, 5, 15, 8]
x, segs = 0, []
for i, n in enumerate(WORDS):
    if x + n > 256:
        break
    y = 12 if i % 7 != 6 else 12
    segs.append(f"M{x} {y} L{x + n} {y}")
    x += n + 5
WAVE = " ".join(segs)

build(DOCS, "ling.html", head, foot, WEEKS,
  h1="Introduction to computational linguistics, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave=WAVE,
  about="""Language is structured, ambiguous, and full of patterns that can be counted. This course builds the computational tools for working with it,
    from counting words and predicting the next one, through tagging and parsing sentences, to learning what words mean from the company they keep.
    Every class is built around a hands-on demo, so you can see each method working, and failing, before working through the math.
    The last weeks turn to people: how readers and listeners process language, how the brain responds to predictable and surprising words,
    and how to evaluate language technology responsibly. It pairs with my <a href="ml.html">machine learning</a> and <a href="rsn.html">random signals</a> courses,
    and connects to my own <a href="research.html">research</a> on speech, reading, and EEG.""",
  meta=[("Audience", "Advanced undergraduates and first-year graduate students in computer science, engineering, linguistics, or cognitive science"),
        ("Prerequisites", "Basic probability and linear algebra, and some programming in Python. No linguistics background needed"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, scikit-learn, and NLTK or spaCy")],
  outcomes=["Describe the statistical structure of language, from word frequencies to the information carried by each letter and word, and explain what it means for models.",
            "Build and evaluate probabilistic models of language, from n-grams and naive Bayes to neural embeddings, and judge them on held-out data with the right metric.",
            "Implement the core algorithms of the field (edit distance, Viterbi and forward–backward, CKY, and transition-based parsing) and explain what each computes and what it costs.",
            "Represent word meanings as vectors learned from context, test what they capture, and measure the social biases they absorb from their text.",
            "Connect computational models to how people read, listen, and process language, including the brain’s response to word surprisal, and evaluate language technology responsibly."],
  readings=['D. Jurafsky &amp; J. H. Martin, <a href="https://web.stanford.edu/~jurafsky/slp3/"><em>Speech and Language Processing</em></a>, 3rd edition draft (main text, free online)',
            'J. Eisenstein, <em>Introduction to Natural Language Processing</em> (deeper treatment of the algorithms)',
            'S. Bird, E. Klein &amp; E. Loper, <a href="https://www.nltk.org/book/"><em>Natural Language Processing with Python</em></a> (free online, for the labs)',
            "Selected papers for weeks 4, 8, 11, and 12: surprisal and reading times, dependency length, speech and EEG, and bias in embeddings"],
  project=dict(
    goal="Use a computational model to answer a question about language, and test it honestly.",
    about="""Students pick a question and a public dataset, write a one-page proposal in week 11, use the week 13 classes as supervised work sessions,
    and present their results in week 14. The report should state the model and its assumptions, evaluate it on data it was not fitted to with a fair baseline,
    and say clearly what the results do and do not show about language.""",
    ideas=["Compare n-gram and neural language-model surprisal as predictors of reading times from an open eye-tracking corpus.",
           "Measure dependency length in treebanks from several languages, and test whether word order keeps dependencies shorter than chance.",
           "Train word embeddings on texts from different decades, and measure how gender or other associations have shifted.",
           "Build a tagger or a sentiment classifier for a language or dialect with little data, and analyze where it fails.",
           'Estimate the EEG response to word surprisal or lexical entropy from an open dataset of people listening to stories, or fixation-related responses to words with my <a href="frp.html">FRP tool</a>.'],
    ),
  rubric_rows=[("Question and model", "25%", "The question is clear, and the model’s assumptions about language are stated and justified."),
               ("Methods", "25%", "Data processing, modeling, and evaluation are implemented correctly, with choices explained."),
               ("Evaluation", "25%", "Results are measured on held-out data with an appropriate metric and baseline, with uncertainty and error analysis."),
               ("Communication", "25%", "Figures and examples make one point each; the talk and report say what the results show about language, and what they cannot.")])
