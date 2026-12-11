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
    "At 3 bits, which leaves less error below 1 kHz: dither alone, or dither with noise shaping? Why?",
    "Dither with noise shaping, by about 7 dB in the demo. It feeds each rounding error back and subtracts it from the next sample, "
    "which pushes the error spectrum toward high frequencies. The total error power is actually larger (overall SNR about 3 dB worse), "
    "but much less of it lands below 1 kHz. Plain rounding also leaves little error there, but that error is distortion (harmonics), not benign noise."),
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
    "A symmetric (linear-phase) filter with N taps delays all frequencies by the same (N − 1)/2 samples.",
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


ML = {
  "loss": (
    "Learning means choosing, from a family of models, the one that minimizes a loss on the data. "
    "The loss encodes what counts as a mistake: squared error punishes large errors heavily, so a few outliers can drag the fit, while absolute and Huber losses are robust to them.",
    "Residuals of 1, 1, and 10: what do they contribute to the squared-error loss, and to the absolute-error loss?",
    "Squared: 1 + 1 + 100 = 102, so the single outlier contributes 98% of the loss. Absolute: 1 + 1 + 10 = 12, where it contributes 83%. "
    "Minimizing squared error therefore bends the fit toward the outlier much more."),
  "gd": (
    "Gradient descent repeatedly steps downhill, against the gradient. Too small a learning rate crawls; above 2/λmax, where λmax is the loss's steepest curvature, every step overshoots and training diverges. "
    "When curvatures differ a lot (an ill-conditioned problem), progress along the flat direction is slow.",
    "The loss surface has curvatures 10 and 0.1 along its two axes. What is the largest stable learning rate, and why is training slow?",
    "Stability requires a learning rate below 2/10 = 0.2. At that rate, the flat direction shrinks its error by only about 1 − 0.2·0.1 = 2% per step, so it takes hundreds of steps. "
    "Standardizing features, or momentum, makes the curvatures more equal."),
  "polyfit": (
    "Training error always falls as a model gets more flexible, but test error falls and then rises: a flexible model starts fitting the noise in its particular training set. "
    "Only error on data the model has never seen measures how well it generalizes.",
    "A degree-9 polynomial fits 10 noisy points with zero training error. What test error do you expect, compared with the noise level?",
    "Much larger than the noise level. Ten coefficients can pass through all ten points exactly, so the fit memorizes the noise and swings wildly between and beyond the points."),
  "cv": (
    "Cross-validation estimates test error without wasting data: split the data into k folds, train on k − 1, validate on the one left out, and rotate. "
    "Its estimate is itself noisy, so prefer the simplest model whose error is within one standard error of the best.",
    "With 100 points, how many points train each model in 5-fold cross-validation, and how many models are fit in total?",
    "Each model trains on 80 points and is validated on 20; 5 models are fit per candidate setting. "
    "(Leave-one-out would fit 100 models, each on 99 points.)"),
  "ridge": (
    "Adding a penalty on the size of the weights trades a little bias for a big drop in variance. "
    "Ridge (L2) shrinks all coefficients smoothly toward zero; lasso (L1) has a corner at zero, so it sets weak coefficients exactly to zero and selects features.",
    "As λ → ∞, what do the ridge and lasso coefficients approach? As λ → 0?",
    "As λ → ∞, both approach zero, and the model predicts the mean of the target. As λ → 0, both approach the ordinary least-squares solution."),
  "biasvar": (
    "Expected test error = bias² + variance + noise. Bias is how far the average fit is from the truth (too simple); variance is how much fits disagree across training sets (too flexible). "
    "The noise is a floor no model can beat.",
    "A model has bias² = 0.02, variance = 0.10, and the noise variance is 0.09. What is its expected test error, and how would you reduce it?",
    "0.02 + 0.10 + 0.09 = 0.21. Variance dominates, so use a simpler model, add regularization, or collect more training data. Nothing can push the error below 0.09."),
  "logistic": (
    "Logistic regression passes a linear score through a sigmoid to get a probability, and is trained by minimizing cross-entropy, which is maximum likelihood. "
    "Its boundary is a straight line in the features it is given, so curved boundaries need nonlinear features.",
    "The model gives P(orange) = 0.9 for a point that is actually blue. What is that point's cross-entropy loss, compared with a correct 0.9 prediction?",
    "−ln(1 − 0.9) = −ln 0.1 ≈ 2.30, versus −ln 0.9 ≈ 0.105 for the correct prediction: about 22 times larger. Cross-entropy punishes confident mistakes severely."),
  "metrics": (
    "Accuracy hides which mistakes a classifier makes. Precision asks how many alarms are real; recall asks how many real events are caught. "
    "Moving the threshold trades one against the other, and when positives are rare, precision suffers even for a good detector.",
    "A detector catches 90% of seizures with a 5% false-alarm rate, and 1% of windows contain a seizure. What is its precision?",
    "Per 10,000 windows: 100 seizures, 90 caught; 9,900 non-seizures, 495 false alarms. Precision = 90 / (90 + 495) ≈ 15%. "
    "Most alarms are false despite a good ROC curve."),
  "gda": (
    "A generative classifier models how each class produces data, then uses Bayes' rule to classify. "
    "Gaussian classes with a shared covariance give LDA's straight boundaries; separate covariances give QDA's curves. Naive Bayes assumes features are independent within each class.",
    "In 2-D, how many covariance parameters do LDA and QDA estimate for two classes? In 64-D?",
    "Each covariance matrix has d(d + 1)/2 parameters. In 2-D: LDA 3, QDA 6. In 64-D: LDA 2,080, QDA 4,160. "
    "With limited data, QDA's extra parameters cause high variance, which is why LDA is so popular for EEG."),
  "bayesreg": (
    "Bayesian regression keeps a whole distribution over the weights instead of one best fit. "
    "The posterior mean equals ridge regression, and the posterior spread gives prediction intervals that are narrow near the data and widen where the model has seen nothing.",
    "With a Gaussian prior of precision α and noise variance σ², what ridge penalty λ gives the same answer as the posterior mean?",
    "λ = α·σ², so the penalty is the noise variance divided by the prior variance. A stronger prior, or noisier data, means more shrinkage."),
  "info": (
    "Entropy measures uncertainty in bits: the average number of yes/no questions needed to identify an outcome. "
    "Mutual information measures how much knowing one variable reduces uncertainty about another, and it captures any kind of dependence, not just linear correlation.",
    "What is the entropy of a fair coin, and of a coin that lands heads 90% of the time?",
    "Fair coin: 1 bit. Biased coin: −(0.9·log₂0.9 + 0.1·log₂0.1) ≈ 0.47 bits. The biased coin is more predictable, so each flip carries less than half the information."),
  "forest": (
    "A decision tree asks a sequence of yes/no questions, each chosen to gain the most information about the label. "
    "Deep trees fit training data perfectly but vary wildly; a random forest averages many trees grown on bootstrap samples with random features, which cuts variance without adding much bias.",
    "A node holds 50 orange and 50 blue points. A split sends 40 orange + 10 blue left and 10 orange + 40 blue right. What is the information gain?",
    "Parent entropy: 1 bit. Each child has proportions 0.8/0.2, with entropy ≈ 0.72 bits. Gain = 1 − 0.72 ≈ 0.28 bits."),
  "knn": (
    "k-nearest neighbors predicts by majority vote among the k closest training examples. There is no training step; k controls smoothness. "
    "Small k follows every noisy point (high variance), large k blurs real structure (high bias), and in high dimensions, distances become less meaningful.",
    "Why is the training error of 1-nearest neighbor always zero, and why does that say nothing about its test error?",
    "Each training point is its own nearest neighbor, so it always predicts its own label. That is pure memorization: test error depends on how well neighbors generalize to new points."),
  "kernel": (
    "A kernel measures similarity between two points, and corresponds to an inner product in a (possibly infinite) feature space. "
    "Any linear method written in terms of inner products can use a kernel to draw nonlinear boundaries. For the Gaussian kernel, γ sets how local each point's influence is.",
    "Points inside a circle vs. outside it: what single extra feature makes them linearly separable?",
    "The squared radius x₁² + x₂². In that coordinate, a threshold (a straight line in the new feature space) separates the classes exactly. A kernel does this kind of lifting implicitly."),
  "pca": (
    "PCA finds orthogonal directions of greatest variance: the eigenvectors of the covariance matrix. Keeping the top few gives the best low-dimensional approximation in squared error. "
    "When many channels record a few sources, the eigenvalues reveal the true dimension.",
    "The eigenvalues of a 4-channel covariance matrix are 6, 3, 0.6, and 0.4. What fraction of the variance do the first two components keep?",
    "(6 + 3) / (6 + 3 + 0.6 + 0.4) = 9 / 10 = 90%."),
  "ica": (
    "ICA unmixes linear mixtures of independent sources. After whitening, any rotation leaves the data uncorrelated, so PCA cannot find the right one; "
    "ICA picks the rotation that makes the outputs as non-Gaussian as possible, since mixing makes signals more Gaussian (central limit theorem).",
    "Why can ICA recover sources only up to order, sign, and scale?",
    "Scaling a source by c and its mixing column by 1/c gives exactly the same recordings, and so does swapping two sources with their columns. "
    "Nothing in the data can distinguish these, so the sources are recovered up to those ambiguities."),
  "kmeans": (
    "k-means alternates two steps: assign each point to its nearest center, then move each center to the mean of its points. Each step can only lower the within-cluster sum of squares, so it converges, "
    "but possibly to a local minimum that depends on where it started.",
    "Can k-means with k = 3 ever reach a lower within-cluster sum of squares than with k = 4 (both at their best)?",
    "No. With an extra center you can always do at least as well, so the best cost never increases with k. That is why you look for an elbow, rather than the minimum."),
  "gmm": (
    "A Gaussian mixture models data as coming from several Gaussians with their own means, shapes, and weights. "
    "EM alternates soft assignment (each point's responsibility to each component) with refitting each component, and no iteration can lower the likelihood.",
    "How does k-means relate to a Gaussian mixture?",
    "k-means is the limit of EM for a mixture with equal weights and equal, round covariances shrinking to zero. Soft assignments become hard, and the M-step becomes taking means."),
  "mlp": (
    "Each hidden unit computes a weighted sum and a nonlinearity, giving one soft boundary; the output layer combines them into curved shapes. "
    "Backpropagation applies the chain rule to compute all gradients in one backward pass, at about the cost of a forward pass.",
    "A network has 2 inputs, 8 hidden units, and 1 output. How many weights and biases does it have?",
    "Hidden layer: 2 × 8 weights + 8 biases = 24. Output: 8 weights + 1 bias = 9. Total 33 parameters."),
  "training": (
    "A flexible network keeps lowering its training loss long after it has learned the real pattern; validation loss then starts rising as it fits noise. "
    "Early stopping keeps the weights from the best validation epoch; weight decay penalizes large weights, and more data helps most of all.",
    "Training loss is still falling while validation loss rose for the last 300 epochs. Name three fixes.",
    "Stop early, at the epoch with the lowest validation loss; add regularization (weight decay, dropout, or a smaller network); collect or augment more training data."),
  "features": (
    "A good feature keeps what differs between classes and discards what doesn't. A rhythm with a random phase changes every individual sample unpredictably, "
    "but its band power is stable. Domain knowledge often matters more than model complexity.",
    "Why does a linear classifier on raw EEG samples fail to detect an alpha rhythm with a random phase, even though the rhythm is clearly present?",
    "At any fixed sample, the rhythm adds a positive or a negative value with equal probability, so the class average is the same as with no rhythm. "
    "The difference is in the variance, or power, which a linear function of raw samples cannot measure."),
  "conv1d": (
    "A convolution layer slides the same small filter across the whole signal, so it can detect a pattern wherever it occurs. "
    "Its weights are an FIR filter learned from data; trained to detect a known shape in white noise, it learns a filter close to the matched filter.",
    "A 1-D CNN has 3 layers, each with kernel length 9 and no pooling or dilation. How many input samples does one output depend on (its receptive field)?",
    "Each layer adds 8 samples: 1 + 3 × 8 = 25 samples."),
  "forecast": (
    "An autoregressive model predicts the next sample as a weighted sum of the last p samples: linear regression on the past. "
    "One-step forecasts can be accurate, but multi-step forecasts feed predictions back in, so errors compound, and for chaotic signals they grow exponentially.",
    "Why must time-series models be tested on data that comes after the training data?",
    "Neighboring samples are correlated. A random split puts near-duplicates of test samples in the training set, so the model effectively sees the answers, and the reported error is far too optimistic."),
  "leakage": (
    "Any step that uses the test data, such as feature selection, normalization, or hyperparameter tuning, leaks information and inflates performance. "
    "With many features and few samples, leakage can produce impressive accuracy on pure noise. Every data-dependent step belongs inside the cross-validation loop.",
    "You normalize each feature using the mean and standard deviation of the whole dataset, then cross-validate. Is that leakage? How do you fix it?",
    "Yes, mildly: the test folds influenced the normalization. Fit the normalization on each training fold and apply it to that fold's test data, for example with a scikit-learn Pipeline."),
}


NEURO = {
  "rc": (
    "The membrane is a capacitor (the thin lipid bilayer) in parallel with a resistor (the leak channels). "
    "Injected current charges it toward a steady change of I·R, exponentially, with time constant τ = RC. R sets how far the voltage goes; R and C together set how fast.",
    "A neuron has input resistance 200 MΩ and capacitance 100 pF. You inject 50 pA. What is the steady-state voltage change, and how long until it is 63% of the way there?",
    "ΔV = IR = 50 pA × 200 MΩ = 10 mV. τ = RC = 200 MΩ × 100 pF = 20 ms, which is when the voltage reaches 63% of the steady change."),
  "nernst": (
    "Each ion has an equilibrium potential where its electrical pull balances its diffusion down the concentration gradient: E = (RT/zF) ln([out]/[in]), "
    "about 61.5 mV per tenfold ratio at body temperature. The resting potential is a compromise between them, weighted by how permeable the membrane is to each ion; at rest that is mostly K⁺.",
    "[K⁺] is 140 mM inside and 5 mM outside, at 37 °C. What is E<sub>K</sub>?",
    "E<sub>K</sub> = 61.5 mV × log₁₀(5/140) = 61.5 × (−1.45) ≈ −89 mV."),
  "hhgates": (
    "Each gate relaxes toward an opening level x∞(V) that depends on voltage, with a voltage-dependent time constant τ<sub>x</sub>(V). "
    "Depolarization opens the sodium activation gate m within a fraction of a millisecond, but closes the inactivation gate h and opens the potassium gate n over milliseconds.",
    "During a voltage-clamp step to 0 mV, why does the Na⁺ conductance rise and then fall, while the K⁺ conductance rises and stays up?",
    "m opens within a fraction of a millisecond, so g<sub>Na</sub> = ḡm³h rises fast, but h closes over a few milliseconds and shuts it down (inactivation). "
    "The K⁺ channel has no inactivation gate: n opens over a few milliseconds and stays open as long as the step lasts."),
  "hh": (
    "Depolarization opens sodium channels, whose current depolarizes further: this positive feedback makes the upstroke all-or-none. "
    "Sodium inactivation and the slower opening of potassium channels then bring the voltage back down, and until they recover a second spike is impossible, then merely harder (the refractory period).",
    "Why can't a second action potential start during the falling phase of the first, however strong the stimulus?",
    "The sodium channels are inactivated (h is near 0), so there is too little sodium conductance to regenerate a spike, and the potassium conductance is still high. "
    "This absolute refractory period lasts until h recovers; after it, a stronger-than-usual stimulus can fire a spike (the relative refractory period)."),
  "lif": (
    "Below threshold, the integrate-and-fire neuron is just the RC membrane. When the voltage reaches threshold it records a spike and resets. "
    "With constant input it fires at a rate set by how long it takes to climb from reset to threshold; below the rheobase it never gets there, unless noise pushes it.",
    "An integrate-and-fire neuron with τ = 20 ms, threshold 20 mV above rest, reset to rest, and no refractory period gets a constant input that alone would hold it 40 mV above rest. What is its firing rate?",
    "The time to climb from reset to threshold is τ ln(RI/(RI − 20 mV)) = 20 ms × ln 2 ≈ 13.9 ms, so it fires at about 72 Hz."),
  "fhn": (
    "Two variables capture excitability: a fast voltage-like variable v and a slow recovery variable w. Rest is where their nullclines cross. "
    "A stable fixed point means rest, and a large enough kick sends the trajectory on a long loop: a spike. When input moves the fixed point onto the middle branch of the cubic, it becomes unstable and the trajectory circles forever: repetitive firing.",
    "The fixed point sits on the middle branch of the cubic v-nullcline and is unstable. What does the neuron do?",
    "It fires repetitively. Trajectories spiral away from the fixed point onto a limit cycle that runs along the outer branches of the cubic, and each loop is one spike."),
  "synapse": (
    "A synapse opens a conductance g(t), and its current is g(t)·(V − E<sub>syn</sub>). The reversal potential sets the sign, the conductance and the driving force set the size. "
    "Because each depolarization shrinks the driving force, inputs add up less than linearly. NMDA channels are blocked by Mg²⁺ at rest and open fully only when the cell is already depolarized.",
    "A GABA-A synapse with reversal potential −75 mV opens on a neuron at −65 mV, and on another at −80 mV. What does it do to each?",
    "At −65 mV it hyperpolarizes the cell toward −75 mV. At −80 mV it slightly depolarizes it toward −75 mV, but it still inhibits: it holds the voltage near −75 mV, far below threshold, and its extra conductance shunts other inputs."),
  "cable": (
    "Current flowing along a dendrite leaks out through the membrane, so a steady voltage decays with distance as e<sup>−x/λ</sup>, where λ = √(R<sub>m</sub>d / 4R<sub>i</sub>). "
    "Brief synaptic potentials fare worse: the membrane capacitance filters them, so they arrive at the soma smaller, later, and broader.",
    "A dendrite has λ = 800 µm. Roughly what fraction of a steady voltage at a synapse 800 µm away reaches the soma, in a long uniform cable? Would a brief synaptic potential do better or worse?",
    "About e<sup>−1</sup> ≈ 37%. A brief synaptic potential does worse: the capacitance absorbs its fast components, so far less of its peak survives and it arrives later and broader."),
  "poisson": (
    "In a Poisson process, spikes occur independently at a constant rate r. Counts in a window T are Poisson, with mean and variance both rT (Fano factor 1), and intervals are exponential (CV 1). "
    "Refractoriness removes the shortest intervals, making spike trains more regular when the refractory period is a sizable fraction of the mean interval.",
    "A Poisson neuron fires at 20 Hz. What is the probability that it fires no spikes in a 100-ms window?",
    "The expected count is 20 × 0.1 = 2, so P(0) = e<sup>−2</sup> ≈ 0.14."),
  "psth": (
    "A firing rate is an average: the expected number of spikes per second at each moment, estimated by averaging over trials. "
    "Wide bins or kernels average more spikes, so they are less noisy, but they blur fast changes. The best width balances the two, and shrinks as trials accumulate.",
    "With 20 trials and 10-ms bins, one bin holds 4 spikes. What rate does it estimate, and roughly how uncertain is it?",
    "4 / (20 × 0.01 s) = 20 Hz. A Poisson count of 4 has a standard deviation of 2, so the estimate is uncertain by about ±10 Hz, or 50%."),
  "tuning": (
    "A tuning curve is a neuron's mean firing rate as a function of a stimulus or movement. "
    "Cosine tuning, r = b₀ + b₁cos θ + b₂sin θ, is linear in its coefficients, so it can be fitted by least squares; the preferred direction is atan2(b₂, b₁). Its precision grows with the number of trials and the counting window.",
    "A cosine fit gives b₀ = 20, b₁ = 0, and b₂ = 10 Hz. What are the preferred direction and the highest and lowest rates?",
    "Preferred direction atan2(10, 0) = 90°, with a peak of 20 + 10 = 30 Hz there and a minimum of 10 Hz at 270°."),
  "info": (
    "Mutual information measures how much a response reduces uncertainty about the stimulus, in bits. With two equally likely stimuli, the most a response can carry is 1 bit. "
    "It depends on how much the response distributions overlap. Estimates from few trials are biased upward, because chance differences between sampled histograms look like information.",
    "Two equally likely stimuli produce spike-count distributions that never overlap. How much information does one response carry? What if the distributions are identical?",
    "1 bit: the response tells you the stimulus for certain, removing all of its 1 bit of uncertainty. Identical distributions carry 0 bits."),
  "sta": (
    "In a linear–nonlinear–Poisson model, a neuron filters the stimulus and fires at a rate set by a nonlinear function of the result. "
    "With white noise, the average stimulus before each spike, the spike-triggered average, recovers the filter's shape. Correlated stimuli smear it, unless you correct for the stimulus correlations, which costs more data.",
    "Why can't you just record responses to natural movies and take the spike-triggered average as the receptive field?",
    "Natural stimuli are strongly correlated in space and time, so the spike-triggered average is the true filter blurred by those correlations. "
    "You must correct with the inverse of the stimulus covariance (whitening, or regression), which needs more data and usually regularization."),
  "glm": (
    "A generalized linear model adds feedback from the neuron's own spikes: rate = exp(baseline + stimulus filter + spike-history filter). "
    "The history filter captures refractoriness, bursting, and adaptation. The model is fitted by maximizing the Poisson likelihood, which has a single maximum, and judged by the likelihood of held-out data, in bits per spike.",
    "A fitted history filter is strongly negative for 2 ms after each spike, then positive around 5–10 ms. What firing pattern does it describe?",
    "A refractory period followed by a rebound in excitability: bursting, with spikes in tight groups about 5–10 ms apart."),
  "ei": (
    "Excitation recruits inhibition, inhibition suppresses excitation, and that releases inhibition again. "
    "When this loop is strong and inhibition lags behind, the steady state becomes unstable and the network oscillates, at a frequency set by the loop's time constants. Many brain rhythms are thought to arise this way.",
    "An E–I network oscillates. You slow down its inhibitory synapses. What happens to the rhythm's frequency, and why?",
    "It falls. Each cycle has to wait for inhibition to build up and decay again, so slower inhibition lengthens the period."),
  "stdp": (
    "In spike-timing-dependent plasticity, a synapse strengthens when its input spike comes a few milliseconds before the neuron fires, and weakens when it comes after. "
    "Inputs that fire together tend to cause the output spikes, so they land on the strengthening side more often and win the competition, while uncorrelated inputs weaken if depression slightly outweighs potentiation.",
    "A presynaptic spike arrives 10 ms after the postsynaptic spike. With a time constant of 20 ms, how does the synapse change, relative to the largest possible change?",
    "It weakens, by A₋e<sup>−10/20</sup> ≈ 0.61 A₋: 61% of the largest depression."),
  "popvec": (
    "Each neuron votes for its preferred direction, weighted by how far its response is above baseline. The sum of the votes, the population vector, points near the true direction. "
    "With cosine tuning and evenly spread preferences it is unbiased, and its error shrinks as neurons and time accumulate. Uneven preferences bias it toward the crowded directions.",
    "Four cosine-tuned neurons prefer 0°, 90°, 180°, and 270°. The movement is at 45°. What are their votes (cos of the angle difference), and where does the population vector point?",
    "Votes 0.71, 0.71, −0.71, −0.71. Summing 0.71·(1, 0) + 0.71·(0, 1) − 0.71·(−1, 0) − 0.71·(0, −1) gives (1.41, 1.41), which points at 45°."),
  "bayesdec": (
    "If you know each neuron's tuning curve and its noise is Poisson, you can compute the likelihood of every possible stimulus from one trial's spike counts, and pick the most likely. "
    "No unbiased decoder can beat the Cramér–Rao bound, 1/√(Fisher information), and the Fisher information comes from neurons whose tuning curves are steep at the stimulus.",
    "Which neuron carries more Fisher information about a stimulus at 90°: one that prefers 90°, or one that prefers 60°?",
    "The one that prefers 60°. At its own preferred stimulus a tuning curve is flat (zero slope), so small changes barely change the rate; on the flank, the rate changes most with the stimulus."),
  "lindec": (
    "A linear decoder predicts behavior, such as hand velocity, as a weighted sum of recent spike counts, with weights fitted by least squares on training data. "
    "Accuracy improves with more neurons, which average out each other's noise. Too many weights for the data overfit, and the bin width trades temporal resolution against count noise.",
    "A decoder with 1 + 3 × 100 weights is trained on 200 bins. Training R² = 0.95, but held-out R² = 0.2. What happened, and what would you do?",
    "Overfitting: with 301 weights and only 200 samples, the decoder fits the noise. Use more training data, fewer neurons or past bins, or ridge regularization, chosen by cross-validation."),
  "pca": (
    "Many neurons are often driven by a few shared signals, so the population's activity moves within a low-dimensional space. "
    "PCA finds the directions of largest variance. Averaging trials removes noise that would otherwise spread variance across every dimension.",
    "PCA on 100 neurons finds that 3 components explain 90% of the trial-averaged variance. Does that mean only 3 neurons matter?",
    "No. Each component is a weighted combination of all the neurons. It means the neurons covary, so the population's activity moves mostly within a 3-dimensional subspace."),
  "sorting": (
    "Spikes are detected where the voltage crosses a threshold set at a few times the noise level, estimated robustly as median(|x|)/0.6745. "
    "Each neuron's spikes have a consistent shape, so waveform features such as principal components form clusters, one per neuron. Errors are misses, false detections, and spikes assigned to the wrong unit.",
    "Why estimate the noise as median(|x|)/0.6745 instead of using the recording's standard deviation?",
    "Large spikes inflate the standard deviation, especially when neurons fire a lot, which would push the threshold too high. The median is barely affected by them, and for Gaussian noise median(|x|) = 0.6745σ."),
  "calcium": (
    "Each spike makes the fluorescence jump and then decay slowly, so the trace is the spike train convolved with a decaying kernel, plus noise. "
    "Deconvolution undoes the convolution; for an exponential decay, s<sub>t</sub> = F<sub>t</sub> − γF<sub>t−1</sub> with γ = e<sup>−Δt/τ</sup>. It amplifies noise, so isolated spikes, exact timing, and high rates are hard to recover.",
    "An indicator decays with τ = 1 s and you image at 10 Hz. What is γ? If F = 1.9 on one frame and 1.0 on the frame before, how many spikes occurred?",
    "γ = e<sup>−0.1</sup> ≈ 0.905. s = 1.9 − 0.905 × 1.0 ≈ 1.0: one spike."),
  "lfp": (
    "A field potential is the sum of the synaptic currents of many neurons. Fluctuations that are independent across N neurons add up only as √N, but synchronized ones add up as N. "
    "So field potentials and EEG mostly reflect synchronized activity, seen in the spectrum as rhythmic peaks above an aperiodic background.",
    "10,000 neurons contribute equal-sized currents. How much larger is their summed signal if they are perfectly synchronized than if they are independent?",
    "Synchronized: 10,000 times one neuron's signal. Independent: √10,000 = 100 times. So it is 100 times larger in amplitude (40 dB in power)."),
  "trf": (
    "A temporal response function models EEG as a continuous stimulus feature, such as the speech envelope, convolved with a response, plus noise. "
    "It is estimated by ridge regression of the EEG on time-lagged copies of the stimulus and judged by how well it predicts held-out EEG. "
    "The same regression separates overlapping responses to eye movements in my <a href=\"frp.html\">fixation-related potentials tool</a>.",
    "Your TRF predicts held-out EEG with r = 0.08. A model with the true response function would reach r = 0.1. Is your model good?",
    "Yes. It captures (0.08/0.1)² ≈ 64% of the variance that can be explained at all. The low r reflects how noisy EEG is, not a poor model."),
}

LING = {
  "zipf": (
    "A few words are extremely common and most are rare: the r-th most frequent word occurs roughly 1/r as often as the most frequent (Zipf’s law). "
    "Vocabulary keeps growing as you read more (Heaps’ law), so any model will meet words it has never seen, and often half or more of the distinct words in a text occur only once.",
    "The most common word in a corpus occurs 60,000 times. Under Zipf’s law, about how often does the 10th most common word occur? And the 1,000th?",
    "f ∝ 1/r, so the 10th occurs about 60,000/10 = 6,000 times and the 1,000th about 60,000/1,000 = 60 times."),
  "bpe": (
    "Byte-pair encoding starts from single characters and repeatedly merges the most frequent adjacent pair into a new token. "
    "Common words end up as one token and rare words as a few familiar pieces, so the model never meets a truly unknown word. More merges mean a bigger vocabulary but shorter sequences.",
    "The corpus is “low low low lower newest newest”. With end-of-word marks _, which pair does BPE merge first?",
    "Counting pairs over all words: (l, o) and (o, w) occur 4 times each (three “low” plus “lower”); (w, _) and (w, e) 3 times each (“lower” once, “newest” twice); the other pairs in “newest” twice each. "
    "The first merge is l+o or o+w, a tie broken by a fixed rule (for example, alphabetical order picks l+o, giving the token “lo”)."),
  "editdist": (
    "The edit distance between two strings is the fewest insertions, deletions, and substitutions that turn one into the other. "
    "Dynamic programming finds it by filling a table where each cell, the distance between two prefixes, comes from its three neighbors, so the cost is the product of the lengths instead of exponential.",
    "What is the edit distance from “cat” to “cut”, and from “cat” to “act”, with all costs 1?",
    "“cat” → “cut” is 1 (substitute a with u). “cat” → “act” is 2: for example, substitute c→a and a→c. (Allowing a transposition as one edit would make it 1.)"),
  "spell": (
    "A noisy-channel corrector picks the word w that maximizes P(w) × P(typo | w): how common the word is, times how likely that typo is from it. "
    "Edit distance gives the candidates and a simple error model (in the demo, each edit multiplies the chance of the typo by 2 to the minus penalty); the frequency prior breaks ties, and the balance between them decides corrections that are close calls.",
    "“acress” is one edit from “actress”, “across”, “acres”, and “access”. If all edits are equally likely, which correction does the model choose, and what could change its mind?",
    "With equal error probabilities, the prior decides: the most frequent word, “across”. A better error model (some typos, such as dropping a letter or hitting a neighboring key, are much more common than others) or context (“the acress won an award”) could favor “actress”."),
  "ngram": (
    "An n-gram model predicts each word from the previous n − 1 words, estimating the probability by counting. "
    "Higher orders capture more context but see each context fewer times: on a small text they soon stop improving on new sentences, and their samples start copying the training text word for word.",
    "In a corpus, “the dog” occurs 20 times and “the dog barked” 5 times. What is the maximum-likelihood estimate of P(barked | the dog)? What does a perplexity of 100 mean?",
    "P = 5/20 = 0.25. A perplexity of 100 means the model is, on average, as uncertain as if it chose uniformly among 100 words at each step."),
  "smoothing": (
    "Maximum-likelihood estimates give zero probability to anything unseen, so a single new word pair makes the perplexity of a test text infinite. "
    "Smoothing moves some probability to unseen events: add-k is simple but crude, and interpolating with lower-order models often does better, especially for longer n-grams. The right amount depends on how much data you have.",
    "A bigram context “the cat” occurs 10 times, the vocabulary has 1,000 words, and “the cat sneezed” never occurs. What probability does add-one smoothing give “sneezed”?",
    "(0 + 1)/(10 + 1,000) ≈ 0.001. Add-one gives almost all the probability mass of a rare context to unseen words, which is why smaller k or interpolation works better."),
  "entropy": (
    "Entropy measures uncertainty in bits. With 26 letters and a space all equally likely, each letter would carry log₂ 27 ≈ 4.75 bits; real text needs far fewer because letters and words are predictable from context. "
    "Shannon (1951), using people as predictors, estimated roughly 0.6 to 1.3 bits per letter for English. "
    "Estimates made on the same text a model was fitted to are too low, because long contexts are mostly seen once; held-out text gives an honest estimate.",
    "A source emits A with probability 1/2 and B and C with probability 1/4 each. What is its entropy?",
    "H = ½·1 + ¼·2 + ¼·2 = 1.5 bits per symbol."),
  "surprisal": (
    "The surprisal of a word is −log₂ of its probability given the context: a word with probability 1/8 carries 3 bits. "
    "Reading times, eye fixations, and the N400 response in EEG all grow with surprisal, so language models give a way to predict how hard each word is to process. A bigram model, though, only sees one word back.",
    "A language model gives a word probability 1/1,024 in context. What is its surprisal? If reading time grows by 10 ms per bit, how much longer is it read than a word with probability 1/2?",
    "−log₂(1/1,024) = 10 bits, versus 1 bit for probability 1/2: 9 bits more, so about 90 ms longer."),
  "naivebayes": (
    "Naive Bayes classifies a document by adding up, word by word, the log-odds that each word comes from one class rather than the other, as if words were independent. "
    "It learns fast from little data and its features are easy to read, but a bag of words cannot see word order: “not good” counts as evidence for “good”. Word pairs fix some of this.",
    "In positive reviews “great” has probability 0.01 and in negative ones 0.001. Classes are equally common. What does one occurrence of “great” add to the log-odds (natural log) of positive?",
    "ln(0.01/0.001) = ln 10 ≈ 2.3, so “great” multiplies the odds of positive by 10."),
  "evalclf": (
    "Accuracy is misleading when classes are unbalanced: if 5% of messages are spam, flagging nothing is 95% accurate. "
    "Precision (how many flagged messages are spam) and recall (how much spam is caught) trade off as the threshold moves, and precision falls when the positive class gets rarer, even if the classifier is unchanged.",
    "Out of 10,000 messages, 100 are spam. A filter flags 120 messages, of which 90 are spam. What are its precision, recall, and accuracy?",
    "Precision 90/120 = 75%. Recall 90/100 = 90%. Errors: 30 false alarms + 10 misses = 40, so accuracy 99.6%."),
  "hmm": (
    "A hidden Markov model scores a tag sequence by the probability of each tag given the previous one times the probability of each word given its tag. "
    "The Viterbi algorithm finds the best sequence by keeping, for each word and tag, only the best path that ends there, which takes time proportional to the sentence length times the number of tags squared.",
    "With 7 tags and a 10-word sentence, how many tag sequences are there? About how many steps does Viterbi take?",
    "7¹⁰ ≈ 282 million sequences. Viterbi takes about 10 × 7 × 7 = 490 steps."),
  "fb": (
    "The forward–backward algorithm sums over all tag sequences instead of keeping the best one, giving the probability of each tag for each word. "
    "These probabilities show how sure the model is, and how much each word’s tag depends on its neighbors.",
    "In “I saw her duck”, why might a tagger be unsure about both “her” and “duck”, but sure that they go together?",
    "Either “her” is a determiner and “duck” a noun (her pet duck) or “her” is a pronoun and “duck” a verb (she ducked). Each word alone is ambiguous, but the two readings fix both tags together."),
  "cfg": (
    "A context-free grammar builds phrases from smaller phrases with rules such as NP → NP PP. "
    "The CKY algorithm finds every phrase that can cover every span of words, from short spans to the whole sentence. Prepositional phrases can attach in many places, so the number of parses grows very fast: 2, 5, 14, 42 for one to four phrases after the object (the Catalan numbers).",
    "“I saw the man with the telescope” has two parses. What does each one mean?",
    "Verb attachment: I used the telescope to see the man. Noun attachment: I saw the man who had the telescope."),
  "pcfg": (
    "A probabilistic grammar gives each rule a probability and each tree the product of its rules, so the parser can rank the parses. "
    "With rule probabilities alone, every sentence with the same structure gets the same attachment, whatever its words; deciding “with a fork” vs. “with the bones” needs information about the words themselves.",
    "In the demo grammar, verb attachment uses VP → VP PP (probability a) and noun attachment uses NP → NP PP (probability b); the other rules are shared. Which parse wins?",
    "The ratio of the two tree probabilities is a/b, so verb attachment wins exactly when a > b, for every sentence of this shape."),
  "depparse": (
    "A dependency tree links each word to its head. A transition-based parser builds it with a stack and a buffer, using three actions: shift a word, or attach the top two words left or right. "
    "Every word is shifted once and attached once, so parsing takes 2n steps; a trained classifier picks each action.",
    "In the arc-standard system, how many transitions does it take to parse a 6-word sentence?",
    "12: six SHIFTs, plus five arcs between words and one arc from ROOT."),
  "deplen": (
    "Each dependency must be held in memory from the first word until its partner arrives. "
    "Center-embedded sentences keep many dependencies open at once and make them long, which is why they are hard to read; languages tend to order words so that dependencies stay short.",
    "In “the rat the cat chased died”, which dependencies are open while reading “cat”?",
    "Three: “rat” is waiting for its verb (“died”), “cat” is waiting for its verb (“chased”), and the relative clause still has to attach back to “rat” (through “chased”). "
    "In the right-branching “the cat chased the rat that died”, no more than two are ever open."),
  "cooc": (
    "Words that appear in similar contexts tend to have similar meanings. Counting each word’s neighbors gives it a vector, and cosine similarity compares them. "
    "Raw counts are dominated by common words; positive pointwise mutual information keeps only contexts that occur more often than chance.",
    "“dog” and “barked” co-occur 50 times in a corpus of 1,000,000 word pairs, “dog” appears in 1,000 pairs and “barked” in 500. What is their PMI?",
    "P(dog, barked) = 50/10⁶; P(dog)P(barked) = 10⁻³ × 5·10⁻⁴ = 5·10⁻⁷. PMI = log₂(5·10⁻⁵ / 5·10⁻⁷) = log₂ 100 ≈ 6.6 bits."),
  "svd": (
    "The SVD compresses the sparse word–context matrix into a few dense dimensions that capture its main patterns. "
    "In the compressed space, differences between vectors can encode relations, so king − man + woman lands near queen when the text treats royalty and gender consistently.",
    "Why might king − man + woman land on “king” itself if it were not excluded?",
    "The offset woman − man is small compared with the vector for “king”, so the result is still closest to “king”. Analogy tests exclude the three input words, which makes them look better than the geometry alone would."),
  "w2v": (
    "Skip-gram learns word vectors by predicting each word’s neighbors, pushing real word–context pairs together and random pairs apart (negative sampling). "
    "At its optimum it implicitly factorizes a PMI matrix shifted by log 5 (Levy & Goldberg, 2014), so prediction and counting learn much the same thing.",
    "With 5 negative samples per true pair and a window of 2 on each side, how many dot products does skip-gram compute for each word in the text?",
    "4 context words × (1 true + 5 negative) = 24 dot products per word."),
  "attention": (
    "Attention lets each word build its representation from the others: its query is compared with every word’s key, a softmax turns the scores into weights, and the output is the weighted sum of their values. "
    "The weights depend on the content, so the same pronoun can attend to different words in different sentences.",
    "Scores for three words are 2, 1, and 0. What are the softmax weights? What happens if all scores are doubled?",
    "e², e¹, e⁰ normalized: about 0.67, 0.24, 0.09. Doubling gives 0.87, 0.12, 0.02: sharper. Dot products grow with the vector size d, so transformers divide them by √d to keep the softmax from becoming almost all-or-nothing."),
  "cohort": (
    "As a word is heard, the set of words that match it so far (the cohort) shrinks until only one is left at the uniqueness point. "
    "The entropy of the cohort measures how uncertain the listener is, and the surprisal of each sound measures how unexpected it is; both predict the brain’s response to speech. "
    "(Letters stand in for speech sounds here, and word frequencies are rough.)",
    "Four words match the input so far, with frequencies 8, 4, 2, and 2. What is the cohort entropy? If the next sound rules out all but the first, what is that sound’s surprisal?",
    "Probabilities 1/2, 1/4, 1/8, 1/8: H = 0.5 + 0.5 + 0.375 + 0.375 = 1.75 bits. The sound keeps half the probability mass, so its surprisal is −log₂ ½ = 1 bit."),
  "lingtrf": (
    "A temporal response function models EEG as the sum of responses to each word: a fixed response to every word onset, plus a response that scales with the word’s surprisal. "
    "Fitting both by ridge regression and testing on held-out data shows whether surprisal explains anything beyond the onsets, the way studies of the N400 and of listening to stories do. "
    "This links to my work on <a href=\"research.html\">speech and EEG</a>.",
    "A model with onsets only predicts held-out EEG with r = 0.10; adding surprisal gives r = 0.11. Is the surprisal response real?",
    "Possibly: small gains are typical for EEG. It needs a test, such as comparing across participants or against shuffled surprisal values, to show the gain is more than chance."),
  "bleu": (
    "BLEU compares a candidate with reference translations: for n = 1 to 4, the share of its n-word sequences found in a reference (clipped so that repeats cannot score twice), combined by a geometric mean and multiplied by a penalty for being too short. "
    "It rewards matching words and order, but not meaning: a good paraphrase can score low and a scrambled sentence can keep its single-word matches.",
    "The candidate “the the the the” is compared with the reference “the cat is on the mat”. What is its clipped 1-gram precision?",
    "“the” appears twice in the reference, so only 2 of the 4 candidate words count: 2/4 = 0.5."),
  "bias": (
    "Embeddings learn whatever associations their training text contains, including stereotypes: if a job is mostly written about with “she”, its vector moves toward “she”. "
    "Projecting out a gender direction removes the measured bias along that line, but the words can still cluster by stereotype in other directions.",
    "After hard debiasing, “nurse” and “engineer” are equally close to “he” and “she”. Can a classifier still guess which jobs were stereotyped as female? How?",
    "Often yes: the stereotyped words are still near each other, so their neighbors give them away (Gonen & Goldberg, 2019). Removing one direction does not remove the information."),
}


def attach(weeks, table):
    used = set()
    for w in weeks:
        for c in w["classes"]:
            idea, q, a = table[c["tool"]]
            c["idea"], c["check"] = idea, (q, a)
            used.add(c["tool"])
    assert used == set(table), set(table) ^ used
