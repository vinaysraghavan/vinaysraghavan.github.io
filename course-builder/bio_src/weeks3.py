from render import C

WEEKS = [
  dict(outcomes=[3, 4], title="Muscle: the EMG",
    goal="Extract the envelope of the surface EMG, detect when a muscle turns on and off, and track muscle fatigue from the EMG spectrum.",
    hw="Problem set 9: rectification as demodulation, the delay of causal envelope filters, threshold onset detection, and mean and median frequency by hand. "
       "Lab: compute envelopes and onsets for surface EMG from the NinaPro database (or your own forearm, with a low-cost EMG board), then record a sustained grip held to exhaustion and track its median frequency.",
    classes=[
      C("EMG envelopes and onset detection", "emg",
        "Extract the envelope of a surface EMG by rectifying and smoothing it, and detect muscle onsets with a baseline threshold, trading delay against false alarms.",
        ["The surface EMG: an interference pattern of motor-unit action potentials", "Envelopes: rectify and low-pass, moving RMS, and the Teager–Kaiser operator", "Onset detection: baseline mean + k standard deviations (SD), held for a minimum time"],
        ["A muscle contracts for half a second. Why does the raw EMG look like noise, and what would you track instead?",
         "Motor units and the interference pattern; surface EMG amplitude (up to a few mV) and band (about 20–450 Hz); full-wave rectification as demodulation; the delay of causal envelope filters; movement artifacts below 20 Hz; threshold onset detection (Hodges & Bui 1996).",
         "Pairs measure the onset errors of each envelope method at several cutoffs, and find the settings with no false onsets and the least delay.",
         "Why is a zero-phase envelope fine for gait analysis but useless for controlling a prosthesis in real time?"],
        ["With the defaults (causal low-pass at 6 Hz), how late are the onsets? Predict what happens at 2 Hz and at 20 Hz, then check. Look at the offsets too.",
         "Turn off the 20 Hz high-pass. How many false onsets appear, and where? Then turn it back on and switch to the zero-phase low-pass: what sign do the onset errors have now, and why?",
         "Set k to 1. How many false onsets appear? Now set k to 8: which burst’s onset is delayed most, and why that one?"]),
      C("Muscle fatigue in the EMG spectrum", "fatigue",
        "Compute the mean and median frequency of the EMG in sliding windows, and measure their decline during a sustained contraction.",
        ["Conduction velocity and the compression of the EMG spectrum", "Mean frequency (MNF) and median frequency (MDF) of a power spectrum", "Window length, regression slopes, and the bias from interference"],
        ["Hold a heavy bag at arm’s length for a minute (a sustained isometric contraction: force held, joint not moving). What changes in your muscle, and what might change in its electrical signal?",
         "Why fatigue slows conduction along muscle fibers (metabolites, falling pH) and stretches each motor-unit potential; spectral scaling; mean frequency (MNF) and median frequency (MDF); the variance of short-window estimates; the MDF slope in %/min as a fatigue index; why it is cleanest in constant-force isometric contractions (in dynamic movement, force, joint angle, and electrode shift also move the spectrum); how mains interference and noise bias it (De Luca 1997).",
         "Pairs measure the MDF slope for several fatigue rates and window lengths, then add 60 Hz interference and noise and explain each bias.",
         "Why report the slope as a percentage of the initial MDF per minute, rather than in Hz per second?"],
        ["At the defaults, compare the initial MDF and the slope with the truth. Set fatigue to 0%/min: is the measured slope exactly zero? Compare it with the slope’s standard error in the readout: is it a real trend?",
         "Change the analysis window from 1.02 s to 0.26 s, then to 4.1 s. What happens to the scatter of the MDF estimates and to the slope?",
         "Add 0.4 mV of 60 Hz interference. Which way does the initial MDF move, and what happens to the slope? What would you do before tracking fatigue?"]),
    ]),
  dict(outcomes=[1, 4], title="Brain: the EEG",
    goal="Measure the power of EEG rhythms in the standard bands, and detect a small steady-state brain response by its spectral signal-to-noise ratio.",
    hw="Problem set 10: Welch’s method, absolute and relative band power, the 1/f background, and the statistics of spectral SNR. "
       "Lab: compute band powers in the eyes-open and eyes-closed baseline runs of the EEG Motor Movement/Imagery Dataset on PhysioNet and map the alpha ratio over the scalp; then detect the steady-state responses in a public SSVEP dataset (such as the Tsinghua benchmark) and plot accuracy against trial length.",
    classes=[
      C("EEG rhythms and band power", "bands",
        "Estimate the EEG power spectrum with Welch’s method, compute absolute and relative band powers, and measure how alpha changes when the eyes close.",
        ["Where the scalp EEG comes from, and why it is only tens of µV", "Delta, theta, alpha, and beta bands on a 1/f background", "Welch spectra, band power, and the Berger effect"],
        ["Close your eyes. In 1929 Hans Berger saw the EEG over the back of the head change when people did this. What would you expect to see?",
         "Synchronized postsynaptic currents in cortex and their attenuation by skull and scalp; the bands delta 1–4, theta 4–8, alpha 8–13, and beta 13–30 Hz (edges differ by about 1 Hz between labs); Welch’s method and its frequency resolution; absolute versus relative band power; the aperiodic background, falling roughly as 1/f<sup>χ</sup> with χ often between 1 and 2; peak alpha frequency.",
         "Pairs measure band powers with the eyes open and closed, vary the alpha frequency and the other rhythms, and decide which measures are robust.",
         "Why can relative alpha power fall when absolute alpha power has not changed?"],
        ["At the defaults, what is the alpha power ratio closed/open? Check it against the spectra: about how many dB apart are the two curves at 10 Hz?",
         "Set the alpha frequency to 8 Hz. Where does the alpha power go in the band table? What does that say about fixed band edges?",
         "Set theta to 20 µV RMS. What happens to relative alpha power with the eyes closed, and to absolute alpha power? The alpha rhythm itself did not change."]),
      C("Steady-state responses and spectral SNR", "ssvep",
        "Detect a steady-state visual response by its spectral signal-to-noise ratio, and explain how trial length and averaging make a brain–computer interface more accurate but slower.",
        ["Steady-state responses at the stimulus frequency and its harmonics", "Spectral SNR, frequency resolution 1/T, and a detection threshold", "Choosing among targets: accuracy and information transfer rate"],
        ["A light flickers at 12 Hz. The visual cortex follows it with an oscillation of 2 µV, inside about 20 µV of EEG. How could you find it?",
         "Steady-state visual and auditory responses; the DFT bin at the stimulus frequency; SNR against neighboring bins and its F-test; resolution 1/T; averaging phase-locked trials; SSVEP brain–computer interfaces and Wolpaw’s information transfer rate.",
         "Pairs find the shortest trial that reaches 90% accuracy, then compare long single trials with averages of short ones.",
         "Why are the neighboring bins a good estimate of the noise in the target bin?"],
        ["At the defaults (12 Hz, 2 s, 1 trial), does the response clear the 5.4 dB threshold? Predict the SNR for an 8 s trial, then check.",
         "Back at 2 s, average 4 trials. Compare the SNR and the accuracy with one 8 s trial, which uses the same amount of data.",
         "Compare the bits per minute at 2 s and at 8 s (1 trial). Why can a faster, less accurate setting communicate more?"]),
    ]),
  dict(outcomes=[3, 4], title="Wearable sensing",
    goal="Turn hip and wrist accelerometer signals into steps and activity intensity, and use an accelerometer to cancel motion artifacts in a wearable PPG.",
    hw="Problem set 11: gravity and body acceleration, ENMO and epoch summaries, peak-picking step counters, and the LMS algorithm, its time constant, and its stability bound. "
       "Lab: record walking with your phone in a pocket and on your wrist, and compare step counts and cadence with the movement analysis tool; then cancel motion artifacts in wrist PPG from the IEEE Signal Processing Cup 2015 or PPG-DaLiA datasets, using the accelerometer as the reference, and score heart rate against the ECG. "
       "Project proposal due: one page with the question, data, methods, and how you will validate the result.",
    classes=[
      C("Movement from accelerometers", "accel",
        "Separate gravity from body acceleration, compute ENMO and minutes of activity by intensity, count steps by peak picking, and explain how sensor placement changes each.",
        ["What an accelerometer measures: gravity plus body acceleration, in g (1 mg = 0.001 g)", "ENMO (Euclidean norm minus one), epochs, and published intensity thresholds", "Step detection by peak picking, and where it fails"],
        ["A phone lies still on a table. What does its accelerometer read, and why is it not zero?",
         "MEMS accelerometers and specific force; orientation from gravity; separating gravity with a low-pass filter; vector magnitude, ENMO, and epoch summaries (and the older activity counts); intensity thresholds (Hildebrand et al. 2014, calibrated in adults on one device, so they shift with age group, device, and placement); step counting by band-pass filtering and peak picking; hip versus wrist.",
         "Pairs tune the step threshold at the hip and the wrist, and compare the ENMO of walking and running, and the minutes of moderate and vigorous activity, between placements.",
         "Why does ENMO barely change when you slowly rotate your wrist, while each axis changes a lot?"],
        ["At the hip, move the step threshold from 30 to 300 mg. Over what range does the count stay right? At 400 mg, which activity loses its steps?",
         "Switch to the wrist. Where do the false steps come from? Raise the threshold to 300 mg: what happens to the walking cadence, and why?",
         "At the hip, set the gravity cutoff to 3 Hz, then to 0.1 Hz. Which one lets the steps leak into the gravity estimate, and which is too slow for the posture changes at rest?"]),
      C("Adaptive noise cancellation", "lms",
        "Cancel motion artifacts in a wearable PPG with an LMS adaptive filter driven by an accelerometer, and choose its step size and order for speed, accuracy, and stability.",
        ["Why fixed filters fail when the artifact and the signal share a band", "The adaptive noise canceller and the LMS update w ← w + µ·e·x", "Step size: convergence, misadjustment (extra error from weights that keep jittering), stability, and normalized LMS"],
        ["Your arm swings 1.5 times a second while your heart beats 1.2 times a second. Can a band-pass filter keep the pulse and remove the swing?",
         "Widrow’s adaptive noise canceller: a primary input (signal + artifact) and a reference correlated only with the artifact; minimizing the output power; least mean squares (LMS) as stochastic gradient descent; its time constant of about 1/(2µλ) samples for an eigenvalue λ of the reference correlation matrix; misadjustment; stability: the mean weights converge for µ < 2/λmax, and since λmax ≤ M·Pr (M taps, reference power Pr), µ < 2/(M·Pr) is a safe version of that rule, while bounded error power needs a smaller µ (a common sufficient condition is µ < 2/(3·M·Pr)); normalized LMS; motion cancellation in wrist heart-rate monitors (Widrow et al. 1975).",
         "Pairs map the SNR improvement against step size and order, find where LMS diverges, and test normalized LMS at the same settings.",
         "Why must the reference contain no trace of the pulse?"],
        ["With LMS, set µ to 0.005, then 0.02, then 0.2. How do the time to cut the artifact by 10 dB, the final residual, and the overall improvement change? Which µ is best, and why is it in the middle?",
         "Predict: is any µ below the bound 2/(M·Pr) shown in the readout safe? Set µ to 0.5, then 1 (just below the bound). Does LMS stay stable? Switch to normalized LMS at µ = 1: is it stable, and is it accurate?",
         "With LMS and µ = 0.02, set the order to 1 tap, then 10, then 32. Which does best? Why does a longer filter not always help, when the true path is 10 taps long?"]),
    ]),
  dict(outcomes=[5], title="From signals to decisions",
    goal="Turn a biosignal feature into a decision and measure its accuracy with sensitivity, specificity, and the ROC curve, and validate a wearable against a reference with Bland–Altman analysis.",
    hw="Problem set 12: sensitivity, specificity, positive predictive value and prevalence, ROC curves and AUC, sample entropy, and Bland–Altman limits of agreement with their confidence intervals. "
       "Lab: detect atrial fibrillation from RR intervals in the PhysioNet/Computing in Cardiology Challenge 2017 data (or the MIT-BIH Atrial Fibrillation Database), then compare wrist-PPG heart rate with the ECG in PPG-DaLiA using Bland–Altman analysis. "
       "In both labs, state before you look at the results what accuracy or agreement would count as good enough, and report the numbers with their uncertainty and the conditions where the method fails. "
       "Use the feedback on your proposal to start the project, and write its validation plan in the same way: reference method, acceptance criteria chosen in advance, and how you will report failures; weeks 13–14 are for the project.",
    classes=[
      C("Detecting atrial fibrillation", "afib",
        "Compute irregularity features of RR intervals, set a threshold that detects atrial fibrillation, and evaluate it with sensitivity, specificity, and the ROC curve.",
        ["Atrial fibrillation: an irregularly irregular rhythm", "Irregularity features: coefficient of variation (CV), normalized RMSSD, and the coefficient of sample entropy (COSEn)", "Thresholds, sensitivity and specificity, the ROC curve and AUC"],
        ["A watch says your heart rhythm is irregular. What could cause that besides atrial fibrillation?",
         "Atrial fibrillation and why screening for it matters (stroke risk); features of RR irregularity; sample entropy and COSEn (Lake & Moorman 2011; its published thresholds hold only for the same window length, tolerance rule, and units); the confusion matrix; sensitivity, specificity, and positive predictive value at low prevalence; ROC curves and AUC; the effect of window length and ectopic beats.",
         "Pairs compare the three features across window lengths and ectopic rates, choose an operating point for screening, and compute the positive predictive value it would have at 2% prevalence.",
         "If 2% of the people screened have AF, what share of alarms are real for a detector with 95% sensitivity and 95% specificity?"],
        ["Set ectopic beats to 0%. How well does RMSSD / mean RR separate the classes with 32-beat windows? Now set ectopic beats to 10%.",
         "Keep 10% ectopic beats and switch to COSEn. What happens to the AUC? Why might an entropy measure be less fooled by an isolated early beat than a measure of spread? This is a result of this simulation: would you trust it for frequent ectopy, such as every other beat (bigeminy)?",
         "With RMSSD / mean RR and 2% ectopic beats, compare windows of 8 and 128 beats. How do the histograms and the AUC change? What does a long window cost?"]),
      C("Agreement: validating a wearable against a reference", "bland",
        "Compare a wearable heart-rate monitor with an ECG reference using the Bland–Altman bias and limits of agreement, and explain why correlation is the wrong measure of agreement.",
        ["Correlation measures association, not agreement", "Bland–Altman plots: bias, 95% limits of agreement, and their confidence intervals", "Proportional error, outliers, and acceptance criteria such as a mean absolute percentage error (MAPE) below 10%"],
        ["Two thermometers correlate with r = 0.99, but one always reads 2 °C high. Do they agree?",
         "Paired measurements; why r depends on the range of values; the Bland–Altman plot (Bland & Altman 1986); limits of agreement and their confidence intervals; proportional error and log transforms; repeated readings from one person; mean absolute percentage error (MAPE) and the below-10% level that validation studies of consumer heart-rate monitors commonly cite from ANSI/CTA-2065; who is in the validation sample (activities, ages, skin tones), since a device can work for some groups and not others; choosing acceptable limits before the study; how every method in this course, from envelopes and step counts to AF detectors, needs this kind of validation in the final project.",
         "Pairs build a device with high correlation but unacceptable agreement, and another that passes overall but fails in one activity, then write the two-sentence result they would report for each, and the acceptance criterion and reference method they will use in their final project.",
         "Why should the acceptable limits of agreement be decided before the data are collected?"],
        ["At the defaults, compare r with the limits of agreement. Set the random error SD to 15 bpm: how much does r fall, and how much do the limits widen?",
         "Set outliers to 0% and the proportional error to 10%. What happens to the points on the Bland–Altman plot? Does the device still have a MAPE below 10% in every activity?",
         "Set the bias to 8 bpm, the random error to 1 bpm, and outliers to 0%. r is almost 1. Does the wearable agree with the ECG? Which activity has a MAPE above 10%, and why that one?"]),
    ]),
]

BIO = {
  "emg": (
    "Surface EMG is the sum of many motor-unit action potentials, so it looks like noise whose size follows the muscle’s activation: the information is in its envelope. "
    "Rectifying and low-pass filtering (or a moving root-mean-square, RMS) recovers the envelope; more smoothing gives a cleaner envelope, but a causal filter also makes it later: a second-order 6 Hz low-pass delays it by about 40 ms. "
    "Onset detection compares the envelope with the resting baseline (mean + k·SD, held for a minimum time). The simulated EMG here is band-limited noise shaped by a known activation.",
    "A causal second-order Butterworth low-pass with a 5 Hz cutoff smooths an EMG envelope. About how much does it delay the envelope, and what changes at a 10 Hz cutoff?",
    "At low frequencies a second-order Butterworth filter delays signals by √2/(2π·fc) ≈ 0.225/fc: about 45 ms at 5 Hz, and half that, about 22 ms, at 10 Hz. "
    "The price of the shorter delay is a noisier envelope, since twice the bandwidth of the rectified noise gets through."),
  "fatigue": (
    "As a muscle fatigues, action potentials travel more slowly along its fibers, so each motor-unit potential lasts longer and the whole EMG spectrum shifts to lower frequencies. "
    "The median frequency (MDF, which splits the power in half) and the mean frequency (MNF) track this shift (in the demo, from about 86 Hz downward), and their slope during a sustained contraction is a standard fatigue index. "
    "In this simulation the spectrum is compressed in exact proportion to conduction velocity; in real muscle, changes in recruitment and synchronization also shape it, and the index is reliable mainly for sustained isometric contractions.",
    "During a 60 s contraction, the median frequency falls from 90 Hz to 72 Hz. What is the slope in %/min? If the spectrum simply scales with conduction velocity, by how much did conduction velocity fall?",
    "(72 − 90)/90 = −20% over one minute, so the slope is −20%/min. With pure spectral scaling, conduction velocity fell by the same 20% (for example, from 4.0 to 3.2 m/s)."),
  "bands": (
    "The scalp EEG is the summed postsynaptic current of millions of aligned cortical neurons, weakened by the skull to tens of microvolts. "
    "Its spectrum is a falling 1/f background with rhythmic peaks; band power integrates the spectrum over a band, and relative power divides it by the total. "
    "The alpha rhythm (8–13 Hz) over the back of the head grows when the eyes close and is blocked when they open (the Berger effect): alpha power often rises several-fold, about 10 dB in this demo.",
    "With the eyes closed, alpha power is 240 µV² and total 1–30 Hz power is 340 µV². With the eyes open, alpha falls to 24 µV² and nothing else changes. What is the relative alpha power in each case, and the closed/open ratio in dB?",
    "Eyes closed: 240/340 = 71%. Eyes open, the total falls to 340 − 216 = 124 µV², so alpha is 24/124 = 19%. The ratio is 240/24 = 10, or 10 dB."),
  "ssvep": (
    "A light flickering at a fixed rate drives a small brain response at exactly that frequency and its harmonics. "
    "In a T-second recording, the DFT puts the whole response into one bin of width 1/T, while the background EEG spreads its power over all bins, so the response stands out more as T grows; averaging phase-locked trials helps in the same way. "
    "The spectral signal-to-noise ratio (SNR) compares the target bin with its neighbors (a 2 µV response inside 20 µV of EEG can stand out in a few seconds), and a brain–computer interface picks the flicker the user is looking at by the largest SNR.",
    "With a 4 s trial, the SNR at 12 Hz (power in the target bin ÷ mean power of the neighboring bins) is 3 dB. If the response and the background stay the same, what SNR do you expect with an 8 s trial?",
    "3 dB is a ratio of 2: the target bin holds the response plus one bin’s worth of background, so the response power equals the background per bin. "
    "Doubling T halves the background per bin, so the response is now 2 times the background and the ratio is (2 + 1)/1 = 3, or 4.8 dB: less than +3 dB, because the target bin always contains background too."),
  "accel": (
    "An accelerometer measures gravity plus the body’s own acceleration, in units of g. "
    "The vector magnitude minus 1 g, with negative values set to zero (ENMO, in mg = 0.001 g), ignores orientation and estimates movement intensity; published thresholds (for adults wearing an ActiGraph: about 69 mg at the hip and 101 mg at the non-dominant wrist for moderate activity) turn it into minutes of moderate or vigorous activity; steps appear as peaks in the band-passed magnitude. "
    "The same movement looks different at the hip and the wrist, so thresholds and detectors hold only for the placement they were built for. "
    "To analyze your own recordings, try the <a href=\"movement.html\">movement analysis tool</a>.",
    "A hip sensor reads (0.10, −0.05, 1.18) g at one sample and (0.02, 0.01, 0.93) g at the next. What is ENMO at each sample, in mg?",
    "The magnitudes are √(0.01 + 0.0025 + 1.3924) = 1.185 g and √(0.0004 + 0.0001 + 0.8649) = 0.930 g. "
    "ENMO is 1.185 − 1 = 185 mg at the first sample, and 0 mg at the second, because 0.930 − 1 is negative and is set to zero."),
  "lms": (
    "When a motion artifact overlaps the pulse in frequency, no fixed filter can remove it, but a second sensor that sees only the motion can. "
    "An adaptive filter learns, sample by sample, how the accelerometer signal turns into the artifact, and subtracts its prediction; the least-mean-squares (LMS) rule nudges each weight by µ·e·x, the step size times the output error times the reference sample. "
    "Small µ learns slowly but precisely, large µ adapts fast but jitters, and as µ approaches 2/(M·Pr) (M taps, reference power Pr) the filter can diverge, here already at about half that bound; normalized LMS avoids this by dividing µ by the reference power.",
    "An LMS canceller has 10 taps and a reference with power 0.2 g². What is the bound 2/(M·Pr) on µ? If the reference becomes 4 times more powerful during vigorous movement, what happens to the bound, and how does normalized LMS cope?",
    "2/(10 × 0.2) = 1. With 4 times the power the bound falls to 2/(10 × 0.8) = 0.25, so µ = 0.2, comfortably small before, is now close to the edge, and µ = 0.5 is twice the new bound and diverges. "
    "Normalized LMS divides the step by the tap power ‖x‖², which also grows 4 times, so the effective step stays the same."),
  "afib": (
    "In atrial fibrillation the ventricles are driven by chaotic atrial activity, so RR intervals become irregularly irregular. "
    "A detector computes an irregularity feature over a window of beats (such as RMSSD, the root mean square of successive RR differences, divided by the mean RR) and calls AF above a threshold; moving the threshold trades sensitivity against specificity, and the ROC curve shows every trade-off at once (the AUC summarizes it). "
    "Short windows and ectopic beats cause most false alarms. The AF here is simulated as random RR intervals, a simplification of real AF.",
    "Of 200 AF windows, 190 exceed the threshold; of 800 sinus-rhythm windows, 40 exceed it. What are the sensitivity, the specificity, and the positive predictive value?",
    "Sensitivity = 190/200 = 95%. Specificity = (800 − 40)/800 = 95%. Positive predictive value = 190/(190 + 40) = 83%: about one alarm in six is false. That is at 20% prevalence (200 of 1000 windows). At 2% prevalence, per 1000 windows 20 × 0.95 = 19 true alarms and 980 × 0.05 = 49 false ones, so the positive predictive value falls to 19/68 = 28%."),
  "bland": (
    "Two methods can correlate almost perfectly and still disagree, because correlation only asks whether they rise and fall together. "
    "Bland–Altman analysis plots the difference between the methods against their mean: the mean difference is the bias, and bias ± 1.96 SD of the differences gives the 95% limits of agreement, the range that holds most individual differences. "
    "Whether those limits are acceptable is a judgment made before the study; validation studies of consumer heart-rate monitors commonly cite a mean absolute percentage error (MAPE) below 10%, from the ANSI/CTA-2065 standard.",
    "Over 100 pairs, the differences (wearable − ECG) have mean +2 bpm and SD 5 bpm. What are the 95% limits of agreement, and roughly how precise is each limit?",
    "The limits are 2 ± 1.96 × 5 = −7.8 to +11.8 bpm. The standard error of each limit is about √(3·SD²/n) = √(75/100) = 0.87 bpm, so each limit has a 95% confidence interval of about ±1.7 bpm."),
}
