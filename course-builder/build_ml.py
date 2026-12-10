"""Build docs/ml.html (Interactive Machine Learning for Signals, Information and Data syllabus). Run from anywhere: python3 course-builder/build_ml.py"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from ml_weeks import WEEKS  # noqa: E402
from ideas import ML, attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive Machine Learning for Signals, Information and Data syllabus"
DESC = ("A 12-week machine learning course with two classes per week, each built around an interactive browser demo: "
        "regression, generalization, classification, probabilistic models, information, kernels, dimensionality reduction, clustering, "
        "neural networks, and learning from signals.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/ml.html", "ml.js", "ml-syllabus-classes")
attach(WEEKS, ML)

build(DOCS, "ml.html", head, foot, WEEKS,
  h1="Machine learning for signals, information and data, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave="M0 18 L16 17 L32 16 L48 14 L64 15 L80 12 L96 13 L112 10 L128 11 L144 8 L160 9 L176 7 L192 8 L208 6 L224 7 L240 6 L256 6",
  about="""Machine learning finds patterns in data and uses them to predict, classify, and discover structure.
    This course builds it from the ground up, with an eye on the signals engineers and scientists actually work with:
    fitting models by optimization, testing them honestly, probabilistic and information-theoretic thinking, finding structure without labels,
    and neural networks that learn filters from raw time series.
    Every class is built around a hands-on demo, so you can see each idea working, and failing, before working through the math.
    It builds on my <a href="dsp.html">DSP</a> and <a href="rsn.html">random signals and noise</a> courses, and examples throughout come from EEG, eye tracking, and other neural recordings, drawing on my <a href="research.html">research</a>.""",
  meta=[("Audience", "Advanced undergraduates and first-year graduate students in electrical, biomedical, or computer engineering"),
        ("Prerequisites", "Linear algebra, probability, and signals and systems; Python programming"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, scikit-learn, and PyTorch")],
  outcomes=["Frame prediction problems as minimizing a loss, and fit models by least squares and gradient descent.",
            "Evaluate and select models honestly with held-out data, cross-validation, and metrics suited to the problem, and avoid data leakage.",
            "Build, compare, and interpret classifiers and probabilistic models, from logistic regression to kernels and decision trees.",
            "Discover structure in unlabeled data with information measures, dimensionality reduction, source separation, and clustering.",
            "Design features and neural networks for time series, and connect what they learn to signal processing."],
  readings=['C. M. Bishop, <a href="https://www.microsoft.com/en-us/research/people/cmbishop/prml-book/"><em>Pattern Recognition and Machine Learning</em></a> (main text, free PDF)',
            'T. Hastie, R. Tibshirani &amp; J. Friedman, <a href="https://hastie.su.domains/ElemStatLearn/"><em>The Elements of Statistical Learning</em></a> (free PDF)',
            'K. P. Murphy, <a href="https://probml.github.io/pml-book/book1.html"><em>Probabilistic Machine Learning: An Introduction</em></a> (free PDF)',
            'I. Goodfellow, Y. Bengio &amp; A. Courville, <a href="https://www.deeplearningbook.org/"><em>Deep Learning</em></a> (neural networks, free online)'],
  project=dict(
    goal="Train and honestly evaluate a model that solves a real prediction or discovery problem on signals or data.",
    about="""Students pick a dataset they care about, write a one-page proposal in week 12, use the week 13 classes as supervised work sessions,
    and present their results in week 14. The report should compare against a simple baseline, use an evaluation that cannot leak test information,
    and explain what the model learned, not just how well it scored.""",
    ideas=["Decode which of two talkers a listener attends to from open EEG data, comparing linear decoders with a small CNN.",
           "Classify motor imagery from an open brain–computer interface dataset, evaluating across subjects as well as within them.",
           "Sort spikes from a public extracellular recording with PCA and Gaussian mixtures, and assess cluster quality.",
           "Detect sleep stages or seizures from EEG, with a threshold chosen for the costs of each kind of error.",
           'Predict where people look in images from eye-tracking data, such as data recorded with my <a href="eyetracking.html">webcam eye tracker</a>.']),
  rubric_rows=[("Problem and baseline", "20%", "The prediction task, data, and success criterion are stated clearly, and the model is compared with a simple baseline."),
               ("Methods", "25%", "Features, model, and training choices are justified and implemented correctly."),
               ("Evaluation", "30%", "Train, validation, and test data are separated with no leakage; metrics fit the problem and carry uncertainty."),
               ("Communication", "25%", "Figures have labeled axes and make one point each; the talk and report explain what the model learned, and where it fails.")])
