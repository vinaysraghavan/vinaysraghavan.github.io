"""Build docs/dsp.html (Interactive DSP syllabus). Run from anywhere: python3 course-builder/build_dsp.py"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from dsp_weeks import WEEKS  # noqa: E402
from ideas import DSP, attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive DSP syllabus"
DESC = ("A 12-week digital signal processing course with two classes per week, each built around an interactive browser demo: "
        "sampling, convolution, the DFT and FFT, filter design, spectrograms, wavelets, and EEG.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/dsp.html", "dsp.js", "dsp-syllabus-classes")
attach(WEEKS, DSP)

build(DOCS, "dsp.html", head, foot, WEEKS,
  h1="Digital signal processing, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave="M0 12 H40 L46 6 L52 18 L58 3 L64 21 L70 8 L76 15 L82 12 H120 L124 9 L128 15 L132 10 L136 13 L140 12 H180 L186 4 L192 20 L198 7 L204 17 L210 12 H256",
  about="""Signals are everywhere: in speech, music, images, and the electrical activity of the brain.
    This course builds the core ideas of digital signal processing from the ground up: how signals are sampled,
    how systems transform them, how to see their frequency content, and how to design filters.
    Every class is built around a hands-on demo, so you can build intuition before working through the math.
    The last week applies everything to EEG, drawing on my <a href="research.html">research</a>.
    For noise, estimation, and detection, see the companion course on <a href="rsn.html">random signals and noise</a>; for learning from data, see <a href="ml.html">machine learning for signals, information and data</a>.""",
  meta=[("Audience", "Undergraduates in electrical, biomedical, or computer engineering"),
        ("Prerequisites", "Calculus, complex numbers, and some programming (Python preferred)"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, SciPy, and Matplotlib")],
  outcomes=["Sample, reconstruct, and quantize signals without losing the information they need, and spot aliasing when it happens.",
            "Analyze linear time-invariant systems using convolution, difference equations, the z-transform, and pole-zero plots.",
            "Compute and interpret DFTs, power spectra, spectrograms, and scalograms, choosing windows and resolutions appropriately.",
            "Design FIR and IIR filters to specification and explain their trade-offs.",
            "Build and justify a complete processing pipeline for a real biomedical or audio signal."],
  readings=["A. V. Oppenheim &amp; R. W. Schafer, <em>Discrete-Time Signal Processing</em> (main text)",
            'S. W. Smith, <a href="https://www.dspguide.com/"><em>The Scientist and Engineer\'s Guide to Digital Signal Processing</em></a> (free online)',
            'J. O. Smith III, <a href="https://ccrma.stanford.edu/~jos/">online books on DSP for audio</a>, CCRMA, Stanford (free online)'],
  project=dict(
    goal="Apply at least three techniques from the course to a real signal, and explain every design choice.",
    about="""Students pick a signal they care about, write a one-page proposal in week 12, use the week 13 classes as supervised work sessions,
    and present their pipeline and results in week 14. The report should explain what each processing step does in both the time and frequency domains, and why it was chosen.""",
    ideas=["Remove line noise and eye-blink artifacts from an open EEG dataset, then measure the alpha rhythm with eyes open vs. closed.",
           "Extract an event-related potential from a public dataset and show how its quality grows with the number of trials.",
           "Detect heartbeats in an ECG recording and estimate heart-rate variability.",
           "Build a guitar tuner or pitch tracker that runs on live microphone input.",
           "Classify activities (walking, running, sitting) from phone accelerometer data using spectral features."]),
  rubric_rows=[("Technical correctness", "30%", "Methods are implemented correctly, and parameters (sample rates, filter specs, window lengths) are stated and appropriate."),
               ("Justification", "25%", "Every processing step is motivated by the signal's properties and shown in both the time and frequency domains."),
               ("Validation", "20%", "Results are checked: on synthetic signals with known answers, against alternatives, or by showing what each step changed."),
               ("Communication", "25%", "Figures have labeled axes and units and make one point each; the talk and report tell a clear story a classmate can follow.")])
