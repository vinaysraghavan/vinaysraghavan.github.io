from render import C

WEEKS = [
  dict(outcomes=[1], title="Where biosignals come from",
    goal="Describe the main biosignals by their source, amplitude, and frequency band, and explain the ECG as the projection of a moving cardiac dipole.",
    hw="Problem set 1: amplitudes and bands of biosignals in decibels, Nyquist rates, and projections of the cardiac vector on the limb leads. "
       "Lab: load ECG records from the PhysioNet PTB Diagnostic ECG Database and an EMG record from PhysioNet’s Examples of Electromyograms (recorded with a needle electrode, so expect more high-frequency content than surface EMG), plot their Welch spectra on log axes, and estimate the mean QRS axis of each ECG from leads I and aVF. Report one sentence per record on whether the axis is normal.",
    classes=[
      C("A tour of biosignals", "sources",
        "Describe where seven common biosignals come from, and state their typical amplitudes, frequency bands, and main sources of noise.",
        ["Electrical signals: ECG, EMG, and EEG", "Optical, chemical, and mechanical signals: PPG, skin conductance, breathing, and movement", "Orders of magnitude in amplitude and frequency, and why they set the recording chain"],
        ["Which is larger at the skin: the electrical signal of the heart or of the brain? By how much?",
         "Each signal’s physiological source; typical amplitudes (µV EEG, mV ECG and EMG, µS skin conductance); frequency bands from below 0.1 Hz to 450 Hz; the noise each one picks up; root-mean-square (RMS) amplitude, the square root of the mean squared value, as the usual measure of a noise’s size; decibels (dB: 10·log₁₀ of a power ratio, 20·log₁₀ of an amplitude ratio, so a 10× larger voltage is +20 dB); signal-to-noise ratio (SNR) in dB; the Nyquist rule (sample faster than twice the highest frequency present); the Welch spectrum on log axes.",
         "Pairs fill a table of amplitude, band, and main noise for all seven signals from the demo, then predict which pairs of signals a single filter could separate.",
         "Why does a 20 Hz high-pass filter reduce ECG crosstalk in an EMG recording, while no filter can remove EMG from an ECG without also cutting the QRS?"],
        ["Start with the ECG and compare its spectrum with surface EMG. Predict first: below what frequency does 90% of each signal’s power lie? Then check the readout. Would a 20 Hz high-pass remove all of the ECG from an EMG recording on the trunk? (How much of the ECG’s power lies above 20 Hz?)",
         "Switch to EEG and compare it with the ECG. Predict which is larger and by how much; both are voltages at the skin: by what factor do their typical amplitudes differ, and what does that mean for the amplifier gain?",
         "Choose skin conductance and compare it with breathing. Predict which is slower, then check. Why do such signals need minutes of recording, not seconds, to estimate their spectra?"]),
      C("The ECG as a moving dipole", "dipole",
        "Explain each limb lead as the projection of the heart’s dipole on a lead axis, verify Einthoven’s law, and determine the mean QRS axis from leads I and aVF.",
        ["The heart as a current dipole: the vectorcardiogram and its P, QRS, and T loops", "Einthoven’s triangle, the hexaxial reference system, and the augmented leads", "The mean QRS axis: normal, left, and right axis deviation"],
        ["Why does the same heartbeat look different in lead I and lead III?",
         "Depolarization fronts as a dipole; projecting a vector on a lead axis; leads I, II, III and aVR, aVL, aVF; Einthoven’s law II = I + III; finding the axis from the flattest lead or from the net QRS in I and aVF.",
         "Pairs set an axis, predict the sign of the QRS in each limb lead, then check in the demo; then the class reads the axis of three printed ECGs.",
         "If lead I and lead aVF are both positive, in which range is the axis?"],
        ["Tick “Show augmented leads”. At the default axis (+60°), predict which of the six limb leads is flattest and which is tallest, then check. Move the axis to 0°: which lead is flat now, and why is it always the lead perpendicular to the axis?",
         "Set the axis to −45°. Predict the sign of the net QRS in leads I, aVF, and II before looking. Lead I positive with aVF negative puts the axis between 0° and −90°; why does lead II decide whether this is left axis deviation? Then try +120°: which signs do I and aVF have now?",
         "Move the time to the T wave (about 550 ms) and check I + III against II. Does Einthoven’s law hold at every instant, or only at the R peak? Why? (Hint: write each lead as a difference of two electrode potentials.)"]),
    ]),
  dict(outcomes=[2], title="Recording biosignals",
    goal="Design an acquisition chain for a biosignal: predict mains interference from the amplifier’s CMRR and the electrode impedances, and choose the gain, sampling rate, resolution, and anti-aliasing filter.",
    hw="Problem set 2: common-mode rejection, the potential-divider effect of electrode impedances, and sampling and quantization budgets. "
       "Lab: record your own ECG or EMG with a low-cost board (such as OpenBCI or BITalino), or use a record from the PhysioNet MIT-BIH Arrhythmia Database (360 Hz, 11 bits over 10 mV); measure the mains hum, then decimate the record to find the lowest sampling rate that still keeps the QRS complex.",
    classes=[
      C("Differential amplifiers and common-mode rejection", "cmrr",
        "Predict the mains hum left by a differential amplifier from its CMRR, its input impedance, and the electrode impedance mismatch, and choose the fix that helps most.",
        ["Common-mode and differential voltages: how the body picks up mains", "CMRR, and how unequal electrode impedances turn common mode into a difference", "Fixes: skin preparation, high input impedance, and the right-leg drive"],
        ["You touch an oscilloscope probe and see a large 60 Hz wave. Where does it come from?",
         "Capacitive coupling of the body to the mains; common-mode voltage (shared by both electrodes) versus differential voltage (their difference); CMRR = differential gain / common-mode gain, in dB as 20·log₁₀ of that ratio; the instrumentation amplifier; residual hum Vcm/CMRR from the amplifier and Vcm·ΔZ/Zin from the potential divider; why a better amplifier cannot fix poor electrodes; the right-leg drive as negative feedback on the body’s potential.",
         "Pairs are given a hum budget of 10 µV (a class working target, about 1% of a 1 mV R wave, not a published standard) and find two different sets of settings that meet it, then explain which settings matter most.",
         "Which matters more for hum with wet gel electrodes on prepared skin: the CMRR or the input impedance?"],
        ["At the defaults (316 mV common mode, CMRR 90 dB, 20 kΩ mismatch, 10 MΩ input impedance), predict which term dominates the hum. Then raise the CMRR to 140 dB: will a 50 dB better amplifier cut the hum 300-fold? How much does it actually fall, and why?",
         "Return the CMRR to 90 dB and set the input impedance to 1 GΩ. Which term dominates now, and is the hum below 10 µV? Then turn on the right-leg drive: how small does the hum become, and why does lowering the common mode shrink both terms at once?",
         "Set the mismatch to 0 kΩ and the CMRR to 60 dB. How large is the hum? Why is 60 dB of rejection not enough for an ECG?"]),
      C("Sampling and quantizing biosignals", "adc",
        "Choose the sampling rate, ADC resolution, gain, and anti-aliasing filter for an ECG or EMG, and predict aliasing, clipping, and quantization noise.",
        ["Bandwidth and sampling rate for ECG and EMG; the anti-aliasing filter", "Gain, input range, and clipping", "Bits, the quantization step referred to the input, and quantization noise"],
        ["An ECG is sampled at 100 Hz. Will you see the QRS complex? Will you see the mains hum?",
         "The Nyquist rule applied to real signals with hum harmonics and muscle noise; where aliases land (|f − k·fs|); the step 2·range/2^B divided by the gain; quantization noise q/√12 and the SNR in dB it allows; common practice: 500 Hz or more for diagnostic ECG (to keep a 150 Hz bandwidth), about 250 Hz for rhythm monitoring, 1000 Hz or more for surface EMG.",
         "Pairs pick settings for an ECG patch and an EMG sleeve under a limit on bits and samples per second, and defend their choices with the demo’s numbers.",
         "Why do modern 24-bit biosignal converters often use a low gain?"],
        ["At the defaults (ECG, 250 Hz, no anti-aliasing filter), predict where the 180 Hz and 300 Hz hum harmonics appear in the digitized spectrum (use |f − k·fs|), then check. Turn on the anti-aliasing filter: what happens to them?",
         "Raise the gain to 2000, then 5000. A higher gain gives a finer step; predict whether that helps. What fraction of samples clip, and which part of the ECG is lost? Is the finer quantization step worth it?",
         "Switch to surface EMG at 250 Hz. Predict, then read: what share of its power lies above fs/2? Try 500 Hz and 1000 Hz: which is the lowest rate that keeps nearly all of it?"]),
    ]),
  dict(outcomes=[2, 3], title="Noise, interference, and artifacts",
    goal="Remove baseline wander and mains hum without distorting the ST segment, and flag stretches of signal too corrupted to use.",
    hw="Problem set 3: phase distortion of high-pass filters, notch filter bandwidth and Q, and the sensitivity and specificity of a quality flag. "
       "Lab: add the baseline wander, muscle artifact, and electrode motion records of the PhysioNet MIT-BIH Noise Stress Test Database to clean ECGs at several signal-to-noise ratios; remove wander and hum, measure the ST level before and after, and test a signal-quality index against the known noisy segments.",
    classes=[
      C("Baseline wander and mains hum", "baseline",
        "Remove baseline wander and mains hum from an ECG, and measure how the choice of high-pass filter changes the ST segment.",
        ["Sources of baseline wander and mains hum, and their frequencies", "High-pass filters for wander: causal versus zero-phase, and the 0.05 Hz and 0.67 Hz standards", "Notch filters: Q, bandwidth, and harmonics"],
        ["A high-pass filter at 1 Hz removes the wander beautifully. What could be wrong with it?",
         "Frequency content of wander, ST segment, and T wave; how a causal high-pass leaves an undershoot after each QRS; causal filters (use only past samples, so they run in real time) versus zero-phase filters (run forward then backward over a stored record, so phase shifts cancel); the AHA recommendations for diagnostic ECG (Kligfield et al., 2007: 0.05 Hz for ordinary filters, up to 0.67 Hz for zero-phase ones); ST criteria (0.05 mV depression, 0.1 mV elevation in most leads); notch width f₀/Q; why harmonics need their own notches.",
         "Pairs find the highest high-pass cutoff that keeps the ST error under 0.05 mV, first causal, then zero-phase, and report the wander left in each case.",
         "Why can a bedside monitor not use the zero-phase filter that an offline analysis can?"],
        ["With the causal high-pass at 0.5 Hz (the default), how large is the ST error compared with the 0.05 mV that counts as ST depression? Predict what doubling the cutoff to 1 Hz does, then try it: does the ST level move toward or away from values that look ischemic?",
         "Now switch to the zero-phase filter at 1 Hz. Predict whether it removes more or less wander than the causal filter at 0.5 Hz, and whether the ST error grows. Why can a bedside monitor still not use it?",
         "Set the notch Q to 0 (off), then back to 30, then 5. How much hum does the notch remove? What is left, and why does a single notch not remove it? What does a wide notch (Q = 5) cost?"]),
      C("Artifacts and signal quality", "sqi",
        "Compute signal-quality indices on short windows of ECG, flag corrupted windows with a threshold, and measure the flag’s sensitivity and specificity against known artifacts.",
        ["Motion artifacts, electrode pops, lead-off, and muscle noise", "Quality indices: kurtosis, detector agreement, and spectral power ratios", "Thresholds, sensitivity, and specificity of a quality flag"],
        ["A wearable reports a heart rate of 190 bpm while its wearer is asleep. What might have happened?",
         "What each artifact looks like in time and frequency; kurtosis (kSQI), agreement of two QRS detectors (bSQI), QRS-band power ratio (pSQI), and baseline power (basSQI) after Li and Clifford (2008); scoring a flag against labeled windows: sensitivity (share of corrupted windows flagged) and specificity (share of clean windows passed).",
         "Pairs find which index catches each artifact type, then propose a rule that combines two indices and test it in the demo.",
         "Why is it better to discard a window than to report a heart rate from it?"],
        ["With kurtosis and its default threshold (10), predict which artifact types are caught and which are missed, then check. Find the lead-off windows in the lower plot: why is their kurtosis so high?",
         "Switch to the QRS power ratio (pSQI). Which artifact type does it catch best, and which does it miss entirely? Where do the motion windows sit compared with the clean ones?",
         "Choose beat-detector agreement (bSQI). At artifact size 0.25×, which artifacts still fool the detectors? At 2×?",
         "Back on kurtosis at size 1×, raise the threshold step by step toward 18. Predict how specificity changes. Why does it stay at 100% and then collapse within one step? Would real clean ECG, which varies more from window to window than this simulation, behave the same way?"]),
    ]),
  dict(outcomes=[3], title="Filters that keep the waveform",
    goal="Choose filters that preserve the features you will measure: compare causal, linear-phase, and zero-phase filters, and differentiate noisy signals with Savitzky–Golay filters.",
    hw="Problem set 4: phase and group delay, linear-phase FIR filters, and the frequency response of differentiators. "
       "Lab: filter ECG beats from the PhysioNet QT Database with causal Butterworth, linear-phase FIR, and zero-phase filters and measure how each changes the R amplitude, QRS width, and ST level; then compute the velocity and acceleration of PPG pulses from the PhysioNet BIDMC PPG and Respiration Dataset with scipy.signal.savgol_filter.",
    classes=[
      C("Phase, delay, and waveform distortion", "morph",
        "Explain how a filter’s phase response changes a waveform’s shape, and choose among causal, linear-phase, and zero-phase filters for a measurement.",
        ["Phase response and group delay", "Linear-phase FIR filters: constant delay, no distortion", "Zero-phase forward–backward filtering, and when it is allowed"],
        ["Two filters have the same gain at every frequency. Can they still give differently shaped outputs?",
         "Phase response φ(ω); group delay −dφ/dω, the delay each frequency component suffers, and what it does to a pulse; FIR (a weighted sum of N input samples, its ‘taps’) versus IIR (recursive) filters; why symmetric FIR filters have delay (N − 1)/2; Butterworth phase near the cutoff and ringing; filtfilt squares the gain and needs the whole record; real-time versus offline analysis.",
         "Pairs measure delay, R amplitude, and ST shift for each filter at two cutoffs, then choose a filter for a bedside monitor and for an offline ST study.",
         "Which filter would you use to time R peaks to the millisecond in real time, and what must you correct for?"],
        ["Low-pass at 20 Hz, order 4 (the defaults): predict which filter delays the R peak most, then read the R-peak delay of each filter. Tick “Shift the FIR output back by its delay”: how closely does the FIR beat now match the zero-phase one?",
         "Raise the Butterworth order to 8. A steeper filter sounds better; predict what happens to its delay and to the dip after the R wave. Look at the group-delay plot near 20 Hz.",
         "Switch to high-pass with the cutoff at 0.5 Hz and order 8. How much does the causal filter shift the ST level, compared with the FIR and zero-phase filters? Why is the FIR impractical here, and why can the zero-phase filter not run on a bedside monitor?"]),
      C("Smoothing and differentiating noisy signals", "savgol",
        "Differentiate a noisy biosignal with a central difference, a smoothed difference, and a Savitzky–Golay filter, and choose a window length that trades noise against peak flattening.",
        ["Why differentiation amplifies noise: gain 2πf", "Moving average then difference", "Savitzky–Golay filters: local least-squares polynomials"],
        ["You differentiate a PPG to find its steepest upslope, and the result is all noise. Why?",
         "Frequency response of the central difference and the ideal differentiator; noise gain fs/√2 for white noise; the moving average’s sinc response; Savitzky–Golay coefficients from a polynomial fit, and why even orders add nothing to the slope; uses in PPG velocity and in QRS detection.",
         "Pairs find the window and order that minimize the derivative error at 2% and at 5% noise, and explain the result with the gain plot.",
         "Why does a Savitzky–Golay filter flatten peaks less than a moving average of the same length?"],
        ["At the defaults (2% noise, 21-sample window, order 3), predict which derivative is most accurate, then compare the RMS errors. Why is the central difference the worst, even though it is the ‘exact’ formula?",
         "Lengthen the window to 51 samples. Predict whether more smoothing always lowers the error. How much does the moving average flatten the peak upslope, and how much does Savitzky–Golay? Use the gain plot to explain why.",
         "Set the window to 5 samples. Which method is best now, and why does Savitzky–Golay amplify the noise even more than the central difference?"]),
    ]),
]

BIO = {
  "sources": (
    "Biosignals differ by orders of magnitude. EEG is tens of microvolts, the ECG about a millivolt, and surface EMG up to a few millivolts; skin conductance and breathing change over seconds (below 1 Hz), while EMG spans 20–450 Hz. "
    "These numbers decide the whole recording chain: the amplifier gain, the sampling rate (by the Nyquist rule, more than twice the highest frequency present), and which filters can separate a signal from its noise.",
    "Surface EMG has content up to about 450 Hz, and skin conductance up to about 1 Hz. What is the lowest sampling rate for each by the Nyquist rule, and how many times more samples per second does EMG need?",
    "Twice the highest frequency: 2 × 450 = 900 Hz for EMG (1000 Hz or more in practice) and 2 × 1 = 2 Hz for skin conductance (in practice a few to a few tens of hertz). EMG needs 900/2 = 450 times as many samples per second."),
  "dipole": (
    "At each instant, the heart’s electrical activity is well approximated by a single current dipole (a current source and sink close together, described by one vector): the vector traces loops (P, QRS, T) during each beat. "
    "Each limb lead records the projection of that vector on its own axis, so leads I, II, and III are three views of one vector, and II = I + III at every instant (Einthoven’s law). The mean QRS axis is the direction of the average QRS vector; in adults it is normally between −30° and +90°.",
    "The net QRS is +0.8 mV in lead I and −0.8 mV in lead III. What is it in lead II, and what is the mean QRS axis?",
    "By Einthoven’s law, II = I + III = 0.8 − 0.8 = 0 mV, so the axis is perpendicular to lead II (+60°): either −30° or +150°. Lead I is positive, so the axis points to the patient’s left: −30°, the border between a normal axis and left axis deviation."),
  "cmrr": (
    "A differential amplifier records the difference between two electrodes (the differential voltage), so the large mains voltage shared by both (the common-mode voltage, Vcm) mostly cancels, but not perfectly. "
    "Some leaks through the amplifier’s finite common-mode rejection ratio (CMRR, differential gain ÷ common-mode gain; 100 dB means 10⁵, so 0.5 V of common mode leaks as 5 µV), and more is turned into a real difference by unequal electrode impedances, which form potential dividers with the amplifier’s input impedance (Vcm·ΔZ/Zin). Skin preparation, high input impedance, and a right-leg drive attack these terms.",
    "The body sits at 0.5 V of 60 Hz relative to amplifier ground. The amplifier has a CMRR of 100 dB and a common-mode input impedance of 100 MΩ, and the electrode impedances differ by 50 kΩ. How large is each hum term, and which dominates?",
    "CMRR term: 0.5 V / 10^(100/20) = 0.5 V / 100,000 = 5 µV. Mismatch term: 0.5 V × 50 kΩ / 100 MΩ = 0.5 V × 0.0005 = 250 µV. The mismatch dominates by 50 times, so a better amplifier CMRR would not help; better electrodes or a higher input impedance would."),
  "adc": (
    "Choosing acquisition settings is a budget. The analog-to-digital converter (ADC) can only represent frequencies below half the sampling rate (the Nyquist frequency, fs/2); anything above folds back as a false lower frequency (an alias, at |f − k·fs|), so an anti-aliasing low-pass filter must come before it. "
    "The gain should make the signal use most of the ADC range without clipping; the quantization step referred to the input is the ADC span divided by 2^bits and by the gain. Each extra bit improves the signal-to-noise ratio (SNR, 20·log₁₀ of signal RMS ÷ noise RMS) by about 6 dB.",
    "An ADC spans ±2.5 V with 16 bits, after an amplifier gain of 500. What is the quantization step referred to the input, and what is the largest signal it can record without clipping?",
    "Step = 5 V / 2^16 / 500 = 5 V / 65,536 / 500 ≈ 76.3 µV / 500 ≈ 0.15 µV. The input range is ±2.5 V / 500 = ±5 mV, enough for an ECG with some baseline wander."),
  "baseline": (
    "Baseline wander from breathing and movement lies below about 1 Hz, and mains hum at 50 or 60 Hz plus harmonics. A high-pass filter removes wander, but the ST segment and T wave also contain low frequencies: a causal filter (one that uses only past samples, as a monitor must) with a cutoff above 0.05 Hz shifts them; in the demo a 0.5 Hz cutoff moves the ST level by about 0.05 mV, the size of the smallest ST depression that counts as abnormal. "
    "A zero-phase filter (run forward, then backward over the stored record, so the phase shifts cancel) allows cutoffs up to 0.67 Hz, but only offline. A notch removes one hum frequency; each harmonic needs its own.",
    "A single-pole causal high-pass has a cutoff of 0.5 Hz. What is its time constant, and why does it distort an ST segment that follows the QRS by about 0.1 s? How does this change at 0.05 Hz?",
    "τ = 1/(2πfc) = 1/(2π × 0.5) ≈ 0.32 s. After the sharp QRS, the filter’s output relaxes back over a few tenths of a second, the same time scale as the ST segment, so each QRS leaves an undershoot on the ST. At 0.05 Hz, τ ≈ 3.2 s and the undershoot is about ten times smaller."),
  "sqi": (
    "Real recordings contain stretches no algorithm should trust: motion artifacts, electrode pops, lead-off, and muscle noise. A signal-quality index (SQI) scores each short window, and windows below a threshold are flagged and skipped. "
    "Each index responds to some artifacts and is blind to others, so the threshold trades sensitivity (the share of corrupted windows flagged) against specificity (the share of clean windows passed), and practical systems combine several indices.",
    "Of 40 windows, 12 are truly corrupted. A quality flag marks 10 windows, 9 of which are corrupted. What are its sensitivity and specificity?",
    "Sensitivity = flagged corrupted / all corrupted = 9/12 = 75%. One clean window was flagged, so 28 − 1 = 27 of the 28 clean windows pass: specificity = 27/28 ≈ 96%."),
  "morph": (
    "A filter’s phase response decides whether it keeps a waveform’s shape; its group delay is how long each frequency component is delayed. A causal recursive (IIR) filter such as a Butterworth delays different frequencies by different amounts, so waves are smeared and ring. "
    "A symmetric (linear-phase) FIR filter, a weighted sum of N input samples, delays every frequency by the same (N − 1)/2 samples (101 taps at 250 Hz: 200 ms), so the shape is kept but arrives late. Filtering forward and then backward (zero-phase) cancels the delay, but needs the future, so it works only on stored data.",
    "A linear-phase FIR low-pass filter has 101 taps and runs at fs = 250 Hz. What is its delay? If it feeds a real-time QRS detector, how late is every detection?",
    "Delay = (N − 1)/2 = (101 − 1)/2 = 50 samples = 50/250 s = 200 ms. Every detection is 200 ms late (on top of any delay in the detector itself), the same for every beat, so it can be subtracted when timing beats but not avoided in real time."),
  "savgol": (
    "Differentiation multiplies the amplitude of each frequency component by 2πf (about 6 per second at 1 Hz, 314 per second at 50 Hz), so it amplifies high-frequency noise most, where the signal has least. Smoothing before (or while) differentiating cuts that gain. "
    "A Savitzky–Golay filter fits a polynomial to each window by least squares and takes its slope: it suppresses noise like a moving average but follows peaks much better. The window length trades noise against flattening of the fastest features.",
    "White noise with standard deviation 0.01 at fs = 250 Hz is differentiated with the central difference (x[n+1] − x[n−1]) × fs/2. What is the standard deviation of the noise in the derivative?",
    "The two samples are independent, so the variance is (fs/2)² × 2 × 0.01² and the standard deviation is fs × 0.01/√2 = 250 × 0.01 / 1.414 ≈ 1.77 per second, 177 times the original noise."),
}
