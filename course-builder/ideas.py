"""Key idea (plain-language takeaway) and check question with answer, for every class, keyed by demo name.

Key ideas lead with the conclusion in everyday words, then give the one equation that carries it.
Check questions are answerable without the demo, and the answers explain the reasoning, not just the result.
"""

DSP = {
  "sinusoid": (
    "Every sinusoid is fixed by three numbers: amplitude A, frequency f, and phase φ. Writing it as the real part of a spinning phasor, "
    "A·e<sup>j(2πft + φ)</sup>, turns trigonometry into simple arithmetic with complex numbers.",
    "x(t) = 3 cos(2π·50t − π/2). Give its amplitude, frequency, period, and phase. Which familiar function is it?",
    "A = 3, f = 50 Hz, period = 20 ms, φ = −90°. A cosine delayed by a quarter period is a sine, so x(t) = 3 sin(2π·50t)."),
  "phasorsum": (
    "Sinusoids at the same frequency add up to another sinusoid at that frequency: just add their phasors tip to tail. "
    "At nearby frequencies, the phasors slowly drift in and out of line, so the loudness throbs at the difference frequency.",
    "Tones at 440 Hz and 443 Hz play together. What beat rate do you hear, and at what pitch?",
    "3 beats per second (443 − 440), heard at the average pitch of 441.5 Hz."),
  "aliasing": (
    "Samples taken at rate f<sub>s</sub> cannot tell apart frequencies that differ by a multiple of f<sub>s</sub>. "
    "Any component above f<sub>s</sub>/2, the Nyquist frequency, masquerades as a lower one.",
    "A 7 kHz tone is sampled at 10 kHz. What frequency appears in the samples?",
    "3 kHz. The tone is above the 5 kHz Nyquist frequency, so it folds back to |7 − 10| = 3 kHz."),
  "reconstruct": (
    "If a signal was sampled above twice its highest frequency, its samples determine it exactly, and sinc interpolation rebuilds it perfectly. "
    "Practical systems approximate this with simpler interpolation followed by smoothing.",
    "Why can't a real system use perfect sinc interpolation?",
    "The sinc pulse extends forever in both directions, so perfect reconstruction would need infinitely many samples, including future ones. "
    "Real systems truncate or window the sinc, or interpolate simply and then lowpass filter, accepting a small error and delay."),
  "quantization": (
    "Rounding to 2<sup>B</sup> levels adds an error that behaves like noise. Each extra bit halves that error, "
    "improving the SNR by about 6 dB: SNR ≈ 6.02·B + 1.76 dB for a full-scale sine.",
    "How many bits do you need for an SNR of 80 dB with a full-scale sine?",
    "About 13, since (80 − 1.76)/6.02 ≈ 13.0. In practice you'd choose 14 or 16 bits to leave headroom."),
  "noiseshape": (
    "On simple or quiet signals, rounding error follows the signal and sounds like distortion. A little random dither turns it into steady, benign noise, "
    "and noise shaping pushes that noise toward frequencies where it matters less.",
    "Which gives the least noise below 1 kHz: plain rounding, dither, or noise shaping? Why?",
    "Noise shaping. It feeds the rounding error back through a filter that pushes the noise spectrum toward high frequencies. "
    "The total noise power is actually larger, but much less of it lands at low frequencies."),
  "lti": (
    "A system is linear if scaling and adding inputs scales and adds the outputs, and time-invariant if delaying the input simply delays the output. "
    "Together, these mean that one measurement, the impulse response, predicts the output for every input.",
    "Is y[n] = x[n] + x[n − 1] − 0.3 linear? Is it time-invariant?",
    "It is time-invariant but not linear. The constant −0.3 makes a zero input give a nonzero output, which no linear system can do."),
  "convolution": (
    "Any input is a sum of shifted, scaled impulses, so an LTI system's output is the same sum of shifted, scaled impulse responses. "
    "That sum is convolution: flip, slide, multiply, and add.",
    "Convolve [1, 2] with [1, 1, 1] by hand.",
    "[1, 3, 3, 2]. The output has 2 + 3 − 1 = 4 samples."),
  "diffeq": (
    "Feedback lets a system remember its past, because each output depends on earlier outputs. "
    "If the feedback is too strong, those echoes grow instead of fading, and the system is unstable.",
    "Is y[n] = x[n] + 1.1·y[n − 1] stable? Why?",
    "No. Its impulse response is h[n] = 1.1<sup>n</sup> for n ≥ 0, which grows without bound. Equivalently, its pole at z = 1.1 lies outside the unit circle."),
  "polezero": (
    "The frequency response is H(z) evaluated around the unit circle. Near a pole the response rises; near a zero it dips, "
    "and it reaches zero if the zero sits on the circle. Poles must stay inside the circle for stability.",
    "Where would you put the zeros and poles of a filter that removes 60 Hz hum from a signal sampled at 1000 Hz?",
    "Zeros on the unit circle at angle ±2π·60/1000 ≈ ±0.12π null 60 Hz exactly. Poles at the same angle just inside the circle (r ≈ 0.95–0.99) "
    "make the notch narrow, so other frequencies pass almost unchanged."),
  "fourier": (
    "Any periodic signal is a sum of harmonics at multiples of its fundamental frequency. Smooth signals need few harmonics; "
    "jumps need many, and truncating them leaves an overshoot of about 9% near each jump (the Gibbs phenomenon).",
    "Which converges faster, a square wave or a triangle wave? Why?",
    "The triangle wave. Because it is continuous, its harmonics fall off as 1/k², while the square wave's fall off only as 1/k because it jumps."),
  "dtft": (
    "Transform properties let you predict spectra without integrals: a delay changes only the phase, multiplying by a sinusoid shifts the spectrum, "
    "and stretching in time squeezes in frequency.",
    "A rectangular pulse becomes twice as wide. What happens to its spectrum?",
    "It becomes half as wide, with its first nulls at half the frequency, and twice as tall at zero frequency. Wider in time means narrower in frequency."),
  "dft": (
    "An N-point DFT measures how much of each of N equally spaced frequencies, k·f<sub>s</sub>/N, a finite signal contains. "
    "A tone that falls between bins spreads into its neighbors: this is leakage.",
    "With f<sub>s</sub> = 1000 Hz and N = 256, what frequency does bin 32 represent?",
    "32 × 1000/256 = 125 Hz. The bins are about 3.9 Hz apart."),
  "fftviz": (
    "The FFT computes exactly the same DFT, but by splitting it into half-size DFTs again and again. "
    "This cuts the work from about N² to (N/2)·log<sub>2</sub>N multiplications.",
    "Roughly how many complex multiplications does a 4096-point FFT need, compared with a direct DFT?",
    "About (4096/2) × 12 ≈ 24,600, versus 4096² ≈ 16.8 million for the direct DFT: roughly 680 times fewer."),
  "windows": (
    "Every window trades a narrow mainlobe, which resolves close frequencies, against low sidelobes, which reveal weak components "
    "next to strong ones. No window wins at both.",
    "Two equally strong tones are very close in frequency. Which window should you choose, and why?",
    "A rectangular window, or another with a narrow mainlobe. It separates close peaks best, and its high sidelobes don't matter when the tones are equally strong."),
  "welch": (
    "A single periodogram of noise never gets smoother, however long the recording: each bin stays as uncertain as its own value. "
    "Averaging the spectra of many shorter segments (Welch's method) reduces that variance, at the cost of frequency resolution.",
    "What do you give up by using shorter segments in Welch's method?",
    "Frequency resolution. Bins are f<sub>s</sub>/L apart for segments of length L, so shorter segments blur nearby peaks together. "
    "In return, there are more segments to average, so the estimate is smoother."),
  "fir": (
    "Truncating the ideal sinc response gives an FIR lowpass filter, and a window tapers the cut to control ripple. "
    "Longer filters have sharper transitions but more delay, and symmetric coefficients give exactly linear phase.",
    "What does doubling the number of taps do to the transition band and the delay?",
    "The transition band becomes about half as wide, and the delay of (N − 1)/2 samples roughly doubles. The stopband attenuation is set by the window, not the length."),
  "firshapes": (
    "Other filter shapes are built from lowpass prototypes: a highpass is an all-pass minus a lowpass, and a bandpass is the difference of two lowpasses. "
    "Every linear-phase filter delays all frequencies by the same (N − 1)/2 samples.",
    "A 101-tap linear-phase bandpass filter runs at f<sub>s</sub> = 1000 Hz. What is its delay?",
    "(101 − 1)/2 = 50 samples, which is 50 ms, at every frequency."),
  "iir": (
    "A biquad uses feedback, so just two poles and two zeros give a sharp response from five coefficients. "
    "The costs are a nonlinear phase response and the risk of instability.",
    "Give one advantage and one disadvantage of IIR filters compared with FIR filters.",
    "Advantage: much sharper responses with far fewer coefficients, less computation, and less delay. "
    "Disadvantage: nonlinear phase, so different frequencies are delayed differently; feedback can also make them unstable or sensitive to rounding."),
  "butter": (
    "A Butterworth filter is as flat as possible in its passband. Each extra order adds about 6 dB per octave of roll-off, "
    "and high orders are built as cascades of biquads for numerical stability.",
    "What do you gain and lose by going from a 4th-order to an 8th-order Butterworth lowpass?",
    "You gain twice the roll-off (about 48 instead of 24 dB per octave). You lose computation, and get more phase distortion and delay near the cutoff, "
    "and more ringing in the step response."),
  "stft": (
    "A spectrogram slides a window along the signal and takes a DFT of each piece. Short windows show when things happen; "
    "long windows show which frequencies are present. You cannot have both at once.",
    "What window length would you use to see a 5 Hz brain rhythm, and why?",
    "At least about 1 second, covering several cycles. Frequency resolution is roughly 1/(window length), "
    "so shorter windows cannot separate 5 Hz from neighboring rhythms. The cost is blurrier timing."),
  "wavelet": (
    "Morlet wavelets use a fixed number of cycles at every frequency, so they are short at high frequencies and long at low ones. "
    "That suits brain rhythms, where slow waves need long windows and fast ones need precise timing.",
    "How does the number of wavelet cycles trade time precision against frequency precision?",
    "More cycles make each wavelet longer: sharper in frequency but blurrier in time. Fewer cycles do the opposite. EEG analyses typically use about 3 to 10 cycles."),
  "eeg": (
    "Clean EEG step by step: a highpass filter for slow drift, a notch or lowpass filter for line noise, and attention to each filter's phase. "
    "Zero-phase (forward–backward) filtering avoids shifting the timing of the responses you want to measure.",
    "A reviewer asks why your ERP peaks shifted in time after filtering. What probably happened, and how would you fix it?",
    "A causal filter delayed the signal: an IIR filter, or an FIR filter whose delay wasn't compensated. "
    "Use zero-phase filtering, or correct for the known linear-phase delay, and avoid aggressive highpass cutoffs that distort slow components."),
  "erp": (
    "Averaging N trials keeps the response that is time-locked to the event, but shrinks random noise by a factor of √N. "
    "Halving the noise takes four times as many trials.",
    "The noise in your recordings doubles. How many more trials do you need for the same ERP quality?",
    "Four times as many. Noise in the average is σ/√N, so doubling σ means N must grow fourfold to compensate."),
}

RSN = {
  "lln": (
    "A probability is what the relative frequency of an outcome settles to over many repetitions. "
    "After N trials, the typical error is √(p(1 − p)/N), so it shrinks slowly: 100 times more trials buy only 10 times more accuracy.",
    "About how many flips do you need to estimate P(heads) ≈ 0.5 with a typical error of ±0.01?",
    "Solve √(0.25/N) = 0.01 to get N = 2,500 flips. For ±0.01 with 95% confidence (about two typical errors), you'd need about 10,000."),
  "bayes": (
    "The chance you are sick given a positive test depends on how common the condition is, not just on the test's accuracy. "
    "When a condition is rare, false positives from the many healthy people can outnumber true positives from the few sick ones.",
    "A test with 95% sensitivity and 95% specificity is used where 1% of people are sick. What fraction of positive results are truly sick?",
    "About 16%. Of 1,000 people, 10 are sick and about 9.5 of them test positive, but so do 5% of the 990 healthy people (about 49.5). "
    "9.5/(9.5 + 49.5) ≈ 16%."),
  "pdf": (
    "The CDF, F(x) = P(X ≤ x), completely describes any random variable, and the PDF is its slope. "
    "A histogram of samples approximates the PDF, and the sorted samples trace out the CDF. Both converge as data accumulate.",
    "How do you read P(X ≤ 1) off a CDF plot? Off a PDF plot?",
    "On the CDF, it is simply the height of the curve at x = 1. On the PDF, it is the area under the curve to the left of 1. That's why probabilities are easier to read from the CDF."),
  "transform": (
    "When Y = g(X), probability is conserved: where g is steep, the density of Y spreads out, and where g is flat, it piles up. "
    "Passing uniform random numbers through an inverse CDF produces any distribution you want.",
    "X is uniform on (0, 1). What is the density of Y = X²?",
    "p<sub>Y</sub>(y) = 1/(2√y) for 0 < y < 1, from F<sub>Y</sub>(y) = P(X ≤ √y) = √y. The density blows up near 0, where squaring squeezes values together."),
  "moments": (
    "The mean locates a distribution and the variance measures its spread. Chebyshev's inequality, P(|X − μ| ≥ kσ) ≤ 1/k², "
    "holds for every distribution: a loose but universal guarantee.",
    "For a Gaussian, compare P(|X − μ| ≥ 2σ) with Chebyshev's bound.",
    "The Gaussian tail is about 4.6%, while the bound is 1/4 = 25%. The bound must hold for every distribution, so for any particular one it is usually loose."),
  "estimators": (
    "An estimator is itself a random variable. Judge it by its bias (is it right on average?) and its variance (how much does it scatter?). "
    "The sample mean scatters by σ/√n.",
    "Why does dividing by n underestimate the variance?",
    "The deviations are measured from the sample mean, which is fitted to the same data, so it sits closer to the samples than the true mean does. "
    "On average the sum of squared deviations is (n − 1)σ², so dividing by n − 1 removes the bias."),
  "bivariate": (
    "The correlation ρ, from −1 to +1, measures how closely two variables move together along a line. "
    "It sets the tilt of the scatter cloud and the variance of sums: Var(X + Y) = σ<sub>x</sub>² + σ<sub>y</sub>² + 2ρσ<sub>x</sub>σ<sub>y</sub>.",
    "If ρ = −1 and σ<sub>x</sub> = σ<sub>y</sub> = σ, what is Var(X + Y)?",
    "Zero: σ² + σ² − 2σ² = 0. With ρ = −1 and equal spreads, Y = −X exactly (around their means), so the sum never varies."),
  "predict": (
    "The conditional mean E[Y | X] is the best possible predictor in mean squared error. The best straight line captures only the linear part of a relationship, "
    "so zero correlation does not mean no relationship.",
    "Give an example of two variables that are uncorrelated but dependent.",
    "Let X be Gaussian with mean 0 and Y = X². Y is completely determined by X, yet their covariance is E[X³] = 0, so they are uncorrelated."),
  "clt": (
    "Add up many independent random terms, and the standardized sum approaches a Gaussian, whatever the shape of the terms. "
    "Skewed terms need more of them, because the leftover skewness shrinks only like 1/√n.",
    "Of the distributions in the demo, which needs the most terms before its sum looks Gaussian? Why?",
    "The exponential, the most skewed (skewness 2). Asymmetry fades only as 1/√n, while symmetric distributions like the uniform look Gaussian after just a few terms."),
  "ci": (
    "A 95% confidence interval comes from a procedure that captures the true mean in 95% of repeated experiments. "
    "Its width shrinks like 1/√n, and with small, skewed samples the real coverage can fall short.",
    "You've computed a 95% interval from your data. Is there a 95% chance that it contains the true mean?",
    "Not in the usual (frequentist) sense. The true mean is fixed, so this interval either contains it or doesn't. "
    "The 95% describes the procedure: over many repeated experiments, 95% of the intervals it produces contain the true mean."),
  "ensemble": (
    "A random process is a whole family of possible signals, and its statistics at each moment are taken across that family. "
    "If those statistics don't change over time, the process is stationary.",
    "Is a random walk stationary? Justify your answer using its variance.",
    "No. After n steps of variance σ², its variance is nσ², which grows with time, so its statistics depend on when you look."),
  "ergodic": (
    "A process is ergodic if one long recording is enough: its time averages converge to the ensemble averages. "
    "A process can be stationary yet not ergodic, if each realization keeps its own fixed character.",
    "Give a real-world process that is stationary but not ergodic.",
    "For example, electrode offsets across recording sessions, where each session has a random but constant offset. "
    "Averaging one long session gives that session's offset, never the average across sessions."),
  "autocorr": (
    "The autocorrelation R[k] measures how similar a signal is to itself k samples later. "
    "How fast it decays tells you how long the signal remembers its past, and periodic components keep it oscillating.",
    "Sketch R[k] for a signal that flips sign every sample: +1, −1, +1, −1, …",
    "R[k] alternates: +1 at even lags and −1 at odd lags, so R[k] = (−1)<sup>k</sup>. Each sample is perfectly anti-correlated with its neighbors."),
  "xcorr": (
    "Cross-correlating two sensors gives a peak at the delay between them, even when each sensor is dominated by noise. "
    "Broadband sources give a sharp, unambiguous peak.",
    "Why do narrowband sources make delays hard to estimate?",
    "A narrowband signal is nearly periodic, so its cross-correlation oscillates with many peaks of almost equal height, one per period. "
    "A little noise can make the wrong peak the tallest."),
  "wk": (
    "A random signal's power spectral density is the Fourier transform of its autocorrelation (the Wiener–Khinchin theorem). "
    "Slowly decaying correlation means power concentrated in a narrow band of frequencies.",
    "Which has the wider PSD: a signal whose R[k] decays slowly, or one whose R[k] decays quickly?",
    "The quickly decaying one. A narrow autocorrelation transforms into a wide spectrum. In the extreme, white noise has R[k] = 0 for all k ≠ 0 and a flat PSD."),
  "colored": (
    "Noise colors are named by their spectral slope: white is flat, pink falls as 1/f, and brown as 1/f². Steeper slopes give smoother, slowly wandering waveforms. "
    "Spectra close to 1/f appear in electronics, heartbeats, and the brain's background activity.",
    "What does brown noise look like, and why?",
    "A smooth, slowly wandering waveform, like a random walk. Its power is concentrated at low frequencies (1/f²), which is exactly the spectrum of integrated white noise."),
  "ltipsd": (
    "Filtering random noise shapes its spectrum by the filter's power response: S<sub>y</sub>(f) = |H(f)|²·S<sub>x</sub>(f). "
    "The output variance is the area under that shaped spectrum.",
    "A filter has a passband gain of 2. By how much does the output PSD grow in the passband?",
    "By a factor of 4, since |H|² = 4. That's +6 dB."),
  "ar2": (
    "Many rhythms, like the EEG alpha rhythm, behave like white noise driving a resonant filter. An AR(2) model captures this with two poles: "
    "their angle sets the rhythm's frequency, and their distance from the origin its sharpness. The Yule–Walker equations estimate them from the autocorrelation.",
    "For a sharp 20 Hz rhythm sampled at 250 Hz, where should the AR(2) poles be?",
    "At angles ±2π·20/250 ≈ ±0.16π, with radius close to 1 (say 0.97 to 0.99). The closer to the unit circle, the sharper the spectral peak."),
  "poisson": (
    "Independent random arrivals form a Poisson process: the gaps between them are exponential, and the count in a window has variance equal to its mean. "
    "Relative fluctuations therefore fall as 1/√(mean count). This is shot noise.",
    "If you double the counting window, how does the relative noise (standard deviation ÷ mean) change?",
    "It falls by a factor of √2, about 29%. The mean count doubles, but the standard deviation grows only by √2."),
  "noisechain": (
    "Every resistor generates thermal noise of √(4kTRB) volts rms. In a chain of amplifiers, the first stage's noise counts fully, "
    "but each later stage's noise is divided by the gain ahead of it (the Friis formula).",
    "Why should the lowest-noise amplifier come first in a chain?",
    "Its noise adds directly to the signal, while every later stage's noise is divided by the gain ahead of it. "
    "A low-noise, high-gain first stage makes everything after it nearly irrelevant."),
  "roc": (
    "Every detector compares the evidence with a threshold, trading misses against false alarms. The ROC curve shows every possible trade-off, "
    "and only better separation between signal and noise (a larger d′) improves both at once.",
    "What does an ROC curve lying along the diagonal mean?",
    "The detector is no better than guessing: at every threshold, its detection rate equals its false-alarm rate. Its AUC is 0.5 and d′ = 0."),
  "matched": (
    "To detect a known pulse in white noise, correlate the data with the pulse itself. This matched filter gives the highest possible output SNR, "
    "the pulse energy divided by the noise variance, whatever the pulse's shape.",
    "Why does the matched filter's peak SNR depend only on the pulse energy, not its shape?",
    "The peak output is the pulse correlated with itself, which equals its energy E, while the output noise variance is σ²·E. "
    "So the SNR is E²/(σ²E) = E/σ², however that energy is arranged in time."),
  "wiener": (
    "The Wiener filter weighs each frequency by the fraction of it that is signal, S/(S + N). It keeps frequencies where signal dominates "
    "and suppresses those where noise dominates, and no linear filter has lower mean squared error.",
    "At what frequency does the Wiener filter's gain fall to 1/2?",
    "Where the signal and noise spectra are equal, S = N, so that S/(S + N) = 1/2."),
  "kalman": (
    "A Kalman filter alternates two steps: predict where the target should be from a motion model, then correct that prediction with each measurement, "
    "weighted by the Kalman gain. The gain balances trust in the model against trust in the data.",
    "What happens to the Kalman gain when the measurements get noisier?",
    "It decreases. The filter trusts each measurement less and leans more on its prediction, so the estimate is smoother but responds more slowly to real changes."),
}


def attach(weeks, table):
    used = set()
    for w in weeks:
        for c in w["classes"]:
            idea, q, a = table[c["tool"]]
            c["idea"], c["check"] = idea, (q, a)
            used.add(c["tool"])
    assert used == set(table), set(table) ^ used
