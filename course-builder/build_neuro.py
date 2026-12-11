"""Build docs/neuro.html (Interactive Computational Neuroscience syllabus). Run from anywhere: python3 course-builder/build_neuro.py"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from render import make_head, build  # noqa: E402
from neuro_weeks import WEEKS  # noqa: E402
from ideas import NEURO, attach  # noqa: E402

DOCS = HERE.parent / "docs"
TITLE = "Interactive Introduction to Computational Neuroscience syllabus"
DESC = ("A 12-week introduction to computational neuroscience with two classes per week, each built around an interactive browser demo: "
        "how neurons fire, how spike trains carry information, and how we read that information from recordings, "
        "from the Hodgkin–Huxley model through tuning curves, encoding models, and population decoding to spike sorting, calcium imaging, and EEG.")
head, foot = make_head(DOCS, TITLE, DESC, "https://vinaysraghavan.github.io/neuro.html", "neuro.js", "neuro-syllabus-classes")
attach(WEEKS, NEURO)

build(DOCS, "neuro.html", head, foot, WEEKS,
  h1="Introduction to computational neuroscience, interactively",
  sub="A 12-week syllabus with two classes a week. Each class has one clear goal and its own demo to explore in the browser.",
  wave="M0 15 L22 15 L25 14 L27 3 L29 20 L32 16 L36 15 L70 15 L73 14 L75 4 L77 20 L80 16 L84 15 L94 15 L97 14 L99 5 L101 20 L104 16 L108 15 L150 15 L153 14 L155 3 L157 20 L160 16 L164 15 L200 15 L203 14 L205 4 L207 20 L210 16 L214 15 L222 15 L225 14 L227 5 L229 20 L232 16 L236 15 L256 15",
  about="""Neurons compute with electrical signals. This course follows those signals from start to finish:
    how ion channels make a neuron fire, how simple models capture what matters, how spike trains carry information about the world,
    and how we read that information back out of recordings, from single electrodes and calcium imaging to EEG.
    Every class is built around a hands-on demo, so you can see each idea working, and failing, before working through the math.
    It draws on my <a href="dsp.html">DSP</a>, <a href="rsn.html">random signals and noise</a>, and <a href="ml.html">machine learning</a> courses,
    and its last weeks lead into my own <a href="research.html">research</a> on EEG and eye movements.""",
  meta=[("Audience", "Advanced undergraduates and first-year graduate students in biomedical or electrical engineering, neuroscience, physics, or computer science"),
        ("Prerequisites", "Calculus and differential equations, linear algebra, and basic probability; some Python. No neuroscience background needed"),
        ("Format", "Two 75-minute classes per week, each built around an interactive demo, then a two-week final project"),
        ("Tools", "The browser demos on this page, plus Python with NumPy, SciPy, and Matplotlib")],
  outcomes=["Explain how ion gradients and voltage-gated channels produce the resting potential and the action potential, and simulate them.",
            "Build and analyze simplified models of neurons, synapses, dendrites, and networks, and predict how they turn input into spikes.",
            "Describe spike trains statistically, and quantify how firing rates and spike timing carry information about stimuli.",
            "Fit encoding models, from tuning curves to spike-triggered averages, GLMs, and temporal response functions, and test them on held-out data.",
            "Decode stimuli and behavior from populations of neurons and from real recordings (spikes, calcium imaging, field potentials, and EEG), and judge what each measurement can and cannot reveal."],
  readings=["P. Dayan &amp; L. F. Abbott, <em>Theoretical Neuroscience</em> (main text)",
            'W. Gerstner, W. M. Kistler, R. Naud &amp; L. Paninski, <a href="https://neuronaldynamics.epfl.ch/online/"><em>Neuronal Dynamics</em></a> (free online)',
            'Neuromatch Academy, <a href="https://compneuro.neuromatch.io/"><em>Computational Neuroscience</em> course materials</a> (free online, with Python notebooks)',
            "D. Sterratt, B. Graham, A. Gillies &amp; D. Willshaw, <em>Principles of Computational Modelling in Neuroscience</em> (neurons, synapses, and dendrites)"],
  project=dict(
    goal="Use a model to explain or decode real neural data, and test it honestly.",
    about="""Students pick a public dataset or a model they care about, write a one-page proposal in week 12, use the week 13 classes as supervised work sessions,
    and present their results in week 14. The report should state the model and its assumptions, test its predictions on data it was not fitted to,
    and say clearly what the data can and cannot tell us.""",
    ideas=["Fit integrate-and-fire and GLM models to recorded spike trains from the Allen Cell Types Database, and compare how well each predicts held-out spike times.",
           "Decode reach direction or hand velocity from a public motor-cortex dataset, and compare the population vector, a linear decoder, and a Bayesian decoder.",
           "Sort spikes from a public recording with ground truth, and measure how detection and sorting errors change your estimates of tuning.",
           "Infer spikes from a public calcium-imaging dataset with simultaneous electrophysiology, and test when deconvolution recovers single spikes.",
           'Estimate temporal response functions to speech from open EEG data, or fixation-related responses with my <a href="frp.html">FRP tool</a>, and test how much data they need.'],
    ),
  rubric_rows=[("Model and question", "25%", "The question is clear, and the model's assumptions are stated and justified from what is known about the neurons or the recording."),
               ("Methods", "25%", "Simulation, fitting, or decoding is implemented correctly, with parameters and choices explained."),
               ("Validation", "25%", "Predictions are tested on held-out data or against ground truth, with uncertainty, and compared with a simple baseline."),
               ("Communication", "25%", "Figures have labeled axes and units and make one point each; the talk and report say what the data show, and what they cannot.")])
