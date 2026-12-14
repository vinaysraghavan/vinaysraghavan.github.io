"""Build docs/bio.html (Interactive Biosignal Processing syllabus). Run from anywhere: python3 course-builder/build_bio.py"""
import math
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from bio_weeks import WEEKS, BIO  # noqa: E402
from ideas import attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive Introduction to Biosignal Processing syllabus"
DESC = ("A 12-week introduction to biosignal processing with two classes per week, each built around an interactive browser demo: "
        "where ECG, EMG, EEG, PPG, skin conductance, and breathing signals come from, how to record them cleanly, and how to filter, detect, "
        "measure, and validate what they tell us about the body.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/bio.html", "bio.js", "bio-syllabus-classes")
attach(WEEKS, BIO)
assert len(WEEKS) == 12, len(WEEKS)
# The demos live in bio_src/ (shared helpers in core.js, then one file per four weeks); join them into docs/bio.js.
import runpy  # noqa: E402
runpy.run_path(str(HERE / "bio_src" / "assemble.py"))

# The header wave: two heartbeats of an ECG trace.
def ecg_y(t):
    g = lambda m, s, a: a * math.exp(-0.5 * ((t - m) / s) ** 2)
    return g(-0.17, 0.025, 0.12) + g(-0.022, 0.01, -0.12) + g(0, 0.01, 1) + g(0.024, 0.01, -0.25) + g(0.25, 0.045, 0.3)
pts = []
for i in range(129):
    x = i * 2; t = (x % 128) / 128 * 1.0 - 0.45
    pts.append(f"{'M' if i == 0 else 'L'}{x} {12 - 9 * ecg_y(t):.1f}")
WAVE = " ".join(pts)

build(DOCS, "bio.html", head, foot, WEEKS,
  h1="Introduction to biosignal processing, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave=WAVE,
  about="""The body is constantly broadcasting: the heart’s electrical wave, the pulse in a fingertip, the chatter of muscles and the rhythms of the brain,
    the sweat glands of the skin, the rise and fall of breathing. This course is about recording those signals well and turning them into trustworthy measurements.
    Each class pairs a physiological question with a processing method and a hands-on demo built on realistic simulated signals, so you can see where the method works,
    where it fails, and how to tell. We start with where each signal comes from and how amplifiers and sampling shape it, then build the standard pipelines for the ECG,
    heart rate variability, pulse oximetry, skin conductance, EMG, and EEG, and finish with wearable sensors and how to validate a device against a reference.
    It builds on my <a href="dsp.html">digital signal processing</a> course and pairs with <a href="rsn.html">random signals</a> and <a href="neuro.html">computational neuroscience</a>.""",
  meta=[("Audience", "Undergraduates in biomedical, electrical, or computer engineering, and first-year graduate students moving into physiological measurement"),
        ("Prerequisites", "Signals and systems (convolution, the Fourier transform, filters) and some programming in Python or MATLAB. Basic physiology is taught as needed"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, SciPy, and open data from PhysioNet")],
  outcomes=["Explain where the main biosignals come from (ECG, EMG, EEG, PPG, skin conductance, breathing, and movement) and their typical amplitudes, frequency content, and sources of noise.",
            "Design an acquisition chain (electrodes, differential amplifier, filters, and sampling) suited to a biosignal, and predict how interference and artifacts enter it.",
            "Choose filters and detectors that preserve the features that matter, and implement standard algorithms such as QRS detection, envelope extraction, and adaptive noise cancellation.",
            "Compute and interpret standard physiological measures (heart rate and its variability, ECG intervals, SpO₂, breathing rate, skin conductance responses, muscle fatigue, and EEG band power), stating the assumptions behind each.",
            "Evaluate a measurement or algorithm against a reference with the right statistics (sensitivity, positive predictive value, and Bland–Altman agreement), and report its limits honestly."],
  readings=['R. M. Rangayyan, <em>Biomedical Signal Analysis</em>, 2nd edition (main text)',
            'J. G. Webster (ed.), <em>Medical Instrumentation: Application and Design</em>, 4th edition (sensors, electrodes, and amplifiers)',
            'G. D. Clifford, F. Azuaje &amp; P. McSharry (eds.), <em>Advanced Methods and Tools for ECG Data Analysis</em> (for the ECG and HRV weeks)',
            'Open data and software from <a href="https://physionet.org/">PhysioNet</a> (A. L. Goldberger et al., 2000, <em>Circulation</em>) for the labs',
            "Selected papers. Week 5: J. Pan &amp; W. J. Tompkins (1985), “A real-time QRS detection algorithm”. "
            "Week 6: Task Force of the European Society of Cardiology and the North American Society of Pacing and Electrophysiology (1996), “Heart rate variability: standards of measurement, physiological interpretation, and clinical use”; F. Shaffer &amp; J. P. Ginsberg (2017), “An overview of heart rate variability metrics and norms”. "
            "Week 7: J. Allen (2007), “Photoplethysmography and its application in clinical physiological measurement”; M. W. Sjoding et al. (2020), “Racial bias in pulse oximetry measurement”. "
            "Week 8: M. Benedek &amp; C. Kaernbach (2010), “A continuous measure of phasic electrodermal activity”. "
            "Week 9: C. J. De Luca (1997), “The use of surface electromyography in biomechanics”. "
            "Week 10: A. M. Norcia et al. (2015), “The steady-state visual evoked potential in vision research: a review”. "
            "Week 11: B. Widrow et al. (1975), “Adaptive noise cancelling: principles and applications”. "
            "Week 12: J. M. Bland &amp; D. G. Altman (1986), “Statistical methods for assessing agreement between two methods of clinical measurement”"],
  project=dict(
    goal="Turn a real biosignal into a trustworthy measurement, and show how trustworthy it is.",
    about="""Students pick a physiological question and a public dataset (or record their own with a consumer device or a phone), write a one-page proposal in week 11,
    use the week 13 classes as supervised work sessions, and present their results in week 14. The report should describe the acquisition and its limits,
    justify each processing step, compare the result with a reference or ground truth using the right statistics, and say clearly where the method fails.
    Consumer devices and course-built pipelines are not medical devices: present results as measurements with known error, not as diagnoses, and record other people
    only with their informed consent (and your institution’s approval where it is required), keeping the data de-identified.""",
    ideas=["Implement a QRS detector and test it on the MIT-BIH Arrhythmia Database, reporting sensitivity and positive predictive value by noise level and beat type.",
           "Compare heart rate variability from a chest-strap ECG and a wrist PPG during rest, paced breathing, and light exercise, with Bland–Altman analysis.",
           "Estimate breathing rate from the ECG or PPG alone, and validate it against a respiration belt from an open dataset.",
           "Track muscle fatigue from the EMG median frequency during a sustained contraction, and relate it to endurance time.",
           'Record walking or sit-to-stand tests with a phone using my <a href="movement.html">movement analysis tool</a>, and test how phone placement changes step counts and cadence.'],
    ),
  rubric_rows=[("Question and data", "25%", "The physiological question is clear, and the data, how they were recorded, and their limits are described."),
               ("Methods", "25%", "Each processing step is implemented correctly and justified by the signal’s properties, not by trial and error."),
               ("Validation", "25%", "Results are compared with a reference or ground truth using appropriate statistics, with uncertainty, failure cases, and who the method was and was not tested on."),
               ("Communication", "25%", "Figures make one point each; the talk and report say what the measurement can and cannot tell us about the body.")])
