"""Build docs/rsn.html (Interactive Random Signals and Noise syllabus). Run from anywhere: python3 course-builder/build_rsn.py"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from rsn_weeks import WEEKS  # noqa: E402
from ideas import RSN, attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive Random Signals and Noise syllabus"
DESC = ("A 12-week course on random signals and noise with two classes per week, each built around an interactive browser demo: "
        "probability, random variables, limit theorems, random processes, power spectra, noise, detection, and Wiener and Kalman filtering.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/rsn.html", "rsn.js", "rsn-syllabus-classes")
attach(WEEKS, RSN)

build(DOCS, "rsn.html", head, foot, WEEKS,
  h1="Random signals and noise, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave="M0 12 L6 9 L10 15 L15 7 L19 16 L24 11 L28 13 L33 5 L37 18 L42 10 L46 14 L51 8 L55 17 L60 12 L64 11 L69 15 L73 6 L78 19 L82 12 L87 9 L91 14 L96 10 L100 16 L105 7 L109 13 L114 12 L118 15 L123 4 L127 18 L132 11 L136 13 L141 9 L145 16 L150 12 L154 8 L159 17 L163 10 L168 14 L172 6 L177 19 L181 12 L186 10 L190 15 L195 8 L199 14 L204 11 L208 16 L213 5 L217 17 L222 12 L226 10 L231 14 L235 9 L240 15 L244 12 L249 13 L256 12",
  about="""Every real measurement is noisy, and many of the signals we care about, from speech to brain activity, are best described statistically.
    This course builds the tools to reason about uncertainty: probability and random variables, estimation, random processes and their power spectra,
    the physical origins of noise, and how to detect and recover signals buried in it.
    Every class is built around a hands-on demo, so you can build intuition before working through the math.
    It is a natural companion to my <a href="dsp.html">interactive DSP course</a> and leads into my <a href="ml.html">machine learning course</a>, and examples throughout come from EEG and other neural recordings, drawing on my <a href="research.html">research</a>.""",
  meta=[("Audience", "Advanced undergraduates and first-year graduate students in electrical, biomedical, or computer engineering"),
        ("Prerequisites", "Calculus, linear algebra, and signals and systems (convolution and Fourier transforms); some Python"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, SciPy, and Matplotlib")],
  outcomes=["Model uncertain quantities with probability distributions, and reason correctly with conditional probability and Bayes' rule.",
            "Estimate parameters from data, quantify their uncertainty, and explain why Gaussians appear so often.",
            "Characterize random processes by their stationarity, correlation functions, and power spectral densities.",
            "Predict how noise passes through linear systems, and explain where noise in real measurements comes from.",
            "Design detectors and optimal filters (matched, Wiener, and Kalman) to find and recover signals in noise."],
  readings=["A. Papoulis &amp; S. U. Pillai, <em>Probability, Random Variables, and Stochastic Processes</em> (main text)",
            "D. P. Bertsekas &amp; J. N. Tsitsiklis, <em>Introduction to Probability</em> (probability review)",
            'J. K. Blitzstein &amp; J. Hwang, <a href="https://stat110.net/"><em>Introduction to Probability</em> and Stat 110 lectures</a>, Harvard (free online)',
            "S. M. Kay, <em>Fundamentals of Statistical Signal Processing</em>, vols. I and II (estimation and detection)"],
  project=dict(
    goal="Model the noise in a real measurement, and use that model to detect, estimate, or recover a signal.",
    about="""Students pick a dataset they care about, write a one-page proposal in week 12, use the week 13 classes as supervised work sessions,
    and present their results in week 14. The report should state the statistical model behind each step, check that model against the data, and quantify the uncertainty in every result.""",
    ideas=["Characterize the noise floor and 1/f background of an open EEG dataset, then detect alpha bursts with a calibrated false-alarm rate.",
           "Model spike trains from a public neural recording as Poisson processes, and test where the model breaks down.",
           "Localize a sound source from two or more microphones using cross-correlation, and report the uncertainty of the estimate.",
           "Denoise speech or an ECG recording with a Wiener filter, and compare it with simpler filters.",
           "Track a moving object or a phone's position from noisy sensor data with a Kalman filter."]),
  rubric_rows=[("Statistical model", "30%", "The noise and signal models are stated explicitly, and checked against the data (histograms, spectra, autocorrelations)."),
               ("Methods", "25%", "Detection, estimation, or filtering methods follow from the model and are implemented correctly."),
               ("Uncertainty", "20%", "Every result carries an honest measure of uncertainty: confidence intervals, error rates, or ROC curves."),
               ("Communication", "25%", "Figures have labeled axes and units and make one point each; the talk and report tell a clear story a classmate can follow.")])
