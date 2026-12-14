from render import C

WEEKS = [
  dict(outcomes=[3, 5], title="Analyzing the ECG",
    goal="Detect heartbeats in a noisy ECG, score the detector against reference beats, and measure ECG intervals on an averaged beat.",
    hw="Problem set 5: the Pan–Tompkins stages by hand, sensitivity and positive predictive value, noise in an ensemble average, and QT correction formulas. "
       "Lab: run a QRS detector (your own Pan–Tompkins or an open implementation) on records of the MIT-BIH Arrhythmia Database on PhysioNet, score it against the reference annotations with the 150 ms matching window of the AAMI EC57 standard, "
       "and explain the records where it fails. Then average the normal beats of one record and measure PR, QRS, and QT.",
    classes=[
      C("Detecting heartbeats: the Pan–Tompkins algorithm", "qrs",
        "Detect QRS complexes with the Pan–Tompkins stages and an adaptive threshold, and report sensitivity and positive predictive value against true beats.",
        ["Band-pass, derivative, squaring, and moving-window integration", "Adaptive thresholds, the refractory period, and search-back", "Scoring a detector: sensitivity, positive predictive value, and a matching window"],
        ["Heart rate is just counting R peaks. Why not take every sample above 0.6 mV?",
         "The four Pan–Tompkins stages and what each one removes or emphasizes; the signal and noise peak estimates and the threshold a quarter of the way between them; the 200 ms refractory period, search-back, and T-wave check (Pan & Tompkins 1985). "
         "Scoring against annotations: true positives within a tolerance window, sensitivity = TP/(TP + FN), positive predictive value = TP/(TP + FP). The AAMI EC57 standard counts a detection within 150 ms of a reference beat as a match; the demo uses a stricter ±50 ms.",
         "Pairs step through the stages, then push the noise, wander, and window until the detector fails, and write down which error type each change causes.",
         "Why does a detector need both sensitivity and positive predictive value, not just one?"],
        ["At the defaults, step through Show stage from 0 to 4. At which stage do the P and T waves almost vanish? Why does squaring help the QRS stand out?",
         "Predict whether more noise will cause missed beats or false ones. Raise the muscle noise to 0.4 mV and read the sensitivity, the positive predictive value, and the error counts.",
         "Set baseline wander to 1.5 mV (muscle noise 0.1 mV). Does wander cause any errors? Now set the integration window to 400 ms. What kind of error appears, and why?"]),
      C("Averaging beats and measuring intervals", "beats",
        "Average aligned beats to reduce noise, measure PR, QRS, and QT on the average, and correct QT for heart rate with Bazett’s and Fridericia’s formulas.",
        ["Ensemble averaging: aligned signal adds, independent noise falls as 1/√N", "Onset and offset rules; the tangent and threshold methods for the end of the T wave", "QT and heart rate: Bazett, Fridericia, and why correction matters"],
        ["A single beat is noisy. If you average 100 beats, how much quieter is the average?",
         "Aligning on R peaks; why noise falls as 1/√N and what jitter in alignment does to the QRS; measuring onsets and offsets with amplitude and slope thresholds; the tangent method for T end. "
         "QT shortens as heart rate rises; Bazett’s QTc = QT/√RR and Fridericia’s QTc = QT/∛RR, with RR in seconds; Bazett over-corrects at fast rates (QTc too long) and under-corrects at slow rates (QTc too short); linear corrections such as Framingham’s (Sagie et al. 1992) fit population data better.",
         "Pairs find how many beats they need for stable intervals, compare the two T-end methods, and plot QTc against heart rate for both formulas.",
         "Why can averaging not remove a noise source that is locked to the heartbeat?"],
        ["Set noise to 100 µV. Predict how many beats you need to bring the residual noise to about 20 µV. Then set beats averaged N to 1, 4, 16, and 32. Does the residual noise follow 1/√N? From which N are PR and QRS within about 10 ms of the truth?",
         "At N = 64, switch the T-wave end between tangent and threshold. Which gives the shorter QT, and which is closer to the truth? Now set N = 1. Which method does noise hurt more?",
         "Choose the threshold method and N = 64. Predict which formula is closer to the true QTc of 400 ms at 100 bpm and at 40 bpm. Then check both rates. Is either formula right at every heart rate?"]),
    ]),
  dict(outcomes=[4], title="Heart rate variability",
    goal="Compute time- and frequency-domain heart rate variability from RR intervals, and state what each measure can and cannot tell you.",
    hw="Problem set 6: RMSSD, SDNN, and pNN50 by hand, Poincaré SD1 and SD2, frequency resolution, and the LF/HF ratio under slow breathing. "
       "Lab: compute HRV from the Fantasia Database on PhysioNet (healthy young and elderly people at rest) and compare the age groups. Then record five minutes of your own RR intervals (a chest strap or an app that exports them) while breathing at 15 and at 6 breaths per minute, and compare RMSSD, SDNN, and the spectra.",
    classes=[
      C("Heart rate variability in time", "hrv",
        "Compute mean heart rate, SDNN, RMSSD, and pNN50 from RR intervals, read a Poincaré plot, and correct ectopic beats before interpreting the numbers.",
        ["The tachogram: RR intervals against time", "SDNN, RMSSD, pNN50, and the Poincaré plot (SD1, SD2)", "Ectopic beats, artifact correction, and recording length"],
        ["Is a perfectly regular heartbeat a sign of good health?",
         "Normal-to-normal (NN) intervals; SDNN (standard deviation of NN intervals) as overall variability; RMSSD (root mean square of successive differences) and pNN50 (percentage of successive differences above 50 ms) as beat-to-beat (mostly vagal) variability; the Poincaré plot, where SD1 (spread across the identity line) ≈ RMSSD/√2 and SD2 (spread along it) reflects slower swings. "
         "Why ectopic beats must be removed or interpolated; why SDNN depends on recording length; norms that fall with age (Task Force 1996; Shaffer & Ginsberg 2017).",
         "Pairs compare the four scenarios, predict each measure before looking, and measure how much a few ectopic beats inflate RMSSD.",
         "Why is RMSSD less affected than SDNN by a slow drift in heart rate?"],
        ["In Rest, note RMSSD and SDNN. Switch to slow paced breathing at 6/min. Which measure grows more, and why?",
         "Switch to mental stress. What happens to heart rate, RMSSD, and the size of the Poincaré cloud?",
         "Choose rest with ectopic beats. How many ectopic beats are there, and how much do they inflate RMSSD? Tick Correct ectopic beats and compare."]),
      C("HRV in frequency: LF, HF, and breathing", "hrvpsd",
        "Estimate the power spectrum of unevenly sampled RR intervals, measure LF and HF power, and explain why slow breathing makes the LF/HF ratio misleading.",
        ["Uneven sampling: resample at 4 Hz, or use the Lomb–Scargle periodogram", "The VLF (below 0.04 Hz), LF (0.04–0.15 Hz), and HF (0.15–0.40 Hz) bands (Task Force 1996)", "Breathing, RSA, and the trouble with LF/HF"],
        ["RR intervals arrive once per beat, not at a fixed rate. Can you take their FFT directly?",
         "Interpolating RR intervals (linear or cubic spline) and resampling at 4 Hz before Welch’s method; the Lomb–Scargle periodogram for uneven samples; frequency resolution ≈ 1/(segment length). "
         "Respiratory sinus arrhythmia appears at the breathing frequency, which lies in HF only when breathing is 9–24 per minute; LF mixes sympathetic, vagal, and baroreflex effects, so LF/HF is not a clean “sympathovagal balance” (Billman 2013).",
         "Pairs move the breathing rate across the LF–HF boundary and record LF/HF, then shorten the recording and compare the two spectral methods.",
         "A study reports higher LF/HF during a slow-breathing exercise and calls it stress. What is the simpler explanation?"],
        ["At 15 breaths/min, where is the HF peak? Lower the breathing rate one step at a time to 8/min. At what rate does the peak cross into LF, and what happens to LF/HF?",
         "Set recording length to 1 min with cubic spline + Welch. How wide do the peaks get, and how many segments are averaged? Compare with Lomb–Scargle at 1 min.",
         "At 6 breaths/min, LF/HF is far above 1. Is this person under sympathetic stress? What would you report instead?"]),
    ]),
  dict(outcomes=[1, 4], title="The pulse: PPG and blood oxygen",
    goal="Explain how a pulse oximeter turns red and infrared light into SpO₂ (its estimate of arterial oxygen saturation, SaO₂), and measure pulse arrival time and its limits as a blood-pressure surrogate.",
    hw="Problem set 7: the Beer–Lambert law, the ratio of ratios, calibration and its validation across skin tones, pulse wave velocity, and the parts of pulse arrival time. "
       "Lab: with the BIDMC PPG and Respiration Dataset on PhysioNet (ECG and finger PPG from ICU patients), detect R peaks and PPG feet, compute pulse arrival time for every beat, and compare two foot definitions. "
       "The dataset has a single PPG wavelength, so instead of recomputing SpO₂, compare your pulse rate with the monitor’s reference values.",
    classes=[
      C("Photoplethysmography and pulse oximetry", "ppg",
        "Estimate SpO₂ from red and infrared PPG with the ratio of ratios, and explain how low perfusion, motion, and calibration limit its accuracy.",
        ["Where the PPG comes from: pulsatile (AC) and steady (DC) absorption", "Oxygenated and deoxygenated hemoglobin at red and infrared; the ratio of ratios R", "Empirical calibration, perfusion, motion, and accuracy across skin tones"],
        ["A clip on your finger reports 97% oxygen without drawing blood. What could it be measuring?",
         "Light absorption by tissue and blood; AC/DC normalization removes LED brightness and skin thickness; R = (AC/DC)red ÷ (AC/DC)infrared rises as saturation falls; device-specific empirical calibration from volunteers breathing low-oxygen mixtures. "
         "SaO₂ (arterial saturation from a blood sample) against SpO₂ (the oximeter’s estimate). Error sources: low perfusion, motion (which drives R toward 1, about 85% on a typical curve), ambient light. Skin tone: in paired measurements, Sjoding et al. (2020, NEJM) found occult hypoxemia (SaO₂ below 88% while SpO₂ read 92–96%) in 11.7% of readings from Black patients against 3.6% from White patients, about three times as often.",
         "Pairs vary saturation, perfusion, and motion, record the estimated SpO₂ error, and find the combinations where the reading cannot be trusted.",
         "Why does dividing AC by DC in each channel make R independent of how bright the LEDs are?"],
        ["Lower true SaO₂ from 97% to 80%. How does the red pulse change relative to the infrared, and what happens to R?",
         "With SaO₂ at 97%, add motion of 1% of the light. Predict whether the reading goes up or down. Then set SaO₂ to 80% and repeat. Where does motion push the reading in both cases?",
         "Set perfusion index to 0.5% and motion to 0.5%. Predict whether the error will be larger or smaller than with the same motion at a perfusion index of 2%, then compare both. Why does a cold finger make motion worse?"]),
      C("Pulse arrival time", "pat",
        "Measure pulse arrival time (PAT) from the ECG and a finger PPG, convert it to pulse wave velocity, and explain why blood pressure from PAT needs per-person calibration.",
        ["Pulse arrival time (PAT) = pre-ejection period (PEP) + pulse transit time (PTT)", "Arterial stiffness, pulse wave velocity (PWV), and blood pressure", "Foot detection, calibration, and drift"],
        ["Smartwatches promise blood pressure without a cuff. What could they be timing?",
         "PAT from the R peak to the PPG foot; the PPG foot by minimum, maximum slope, or intersecting tangents; pulse wave velocity rises with pressure because arteries stiffen (the Moens–Korteweg equation). "
         "PAT includes the pre-ejection period, which changes with contractility and sympathetic drive; per-person calibration against a cuff, and why it drifts (Mukkamala et al. 2015).",
         "Pairs calibrate on the first half of the recording, test on the second, and find which changes break the calibration.",
         "Why does a cuffless device need a cuff from time to time?"],
        ["Switch PPG foot between minimum, intersecting tangents, and maximum slope. How much does mean PAT change? Which foot gives the steadiest BP estimate, and why does a constant offset not matter after calibration?",
         "Set the change in pre-ejection period to −30 ms, as can happen with exercise or strong mental stress, with blood pressure (BP) unchanged. Predict the error in the BP estimate, then check.",
         "Set the test-period BP to 170 mmHg. Why does the estimate fall short? Then return it to 130 mmHg, raise PPG noise to 10%, and compare the minimum foot with intersecting tangents."]),
    ]),
  dict(outcomes=[3, 4], title="Breathing and skin",
    goal="Estimate breathing rate from the ECG, and separate skin conductance into a tonic level and phasic responses to events.",
    hw="Problem set 8: breathing surrogates and beat sampling, aliasing, the shape of a skin conductance response, overlap, and detection thresholds. "
       "Lab: estimate breathing rate from the ECG and PPG of the CapnoBase respiratory-rate benchmark (or the BIDMC PPG and Respiration Dataset) and compare with the reference: report the mean difference and the range that holds 95% of the differences (week 12 turns this into a Bland–Altman analysis). "
       "Then use the WESAD dataset (chest and wrist sensors during baseline, stress, and amusement) to count skin conductance responses per minute in each condition with two methods.",
    classes=[
      C("Breathing from the heartbeat", "edr",
        "Estimate breathing rate from three ECG-derived signals (R amplitude, baseline, and RR intervals), compare each with the true rate, and explain when beat sampling makes it impossible.",
        ["How breathing modulates the ECG: amplitude, baseline, and respiratory sinus arrhythmia", "From beat-by-beat values to a breathing signal: interpolate, band-pass, then find the rate", "Beat sampling, the Nyquist limit at half the heart rate, and fusing surrogates"],
        ["Your ECG patch has no breathing sensor, yet the app reports your breathing rate. How?",
         "Chest movement changes the heart’s electrical axis and the electrode contact (amplitude and baseline); RSA changes RR intervals; each surrogate is sampled once per beat, interpolated, band-passed to 0.1–0.7 Hz, and its rate found by a spectral peak or by counting breaths (Charlton et al. 2018). "
         "Beat sampling has a Nyquist limit of half the heart rate, and in practice a surrogate needs well over two beats per breath.",
         "Pairs find where each surrogate fails as breathing speeds up, noise rises, and breathing turns irregular.",
         "At 50 bpm, what is the fastest breathing rate any ECG-derived surrogate can follow?"],
        ["At 15 breaths/min, do all three surrogates find the rate? Which follows the breathing waveform most closely (highest r)?",
         "Raise the breathing rate to 40/min with the heart rate at 66 bpm. What rate do the surrogates report? Predict it from aliasing before you look. Then raise the heart rate to 100 bpm.",
         "Set ECG muscle noise to 0.5 mV. Which surrogate suffers most? Switch the rate method to Counting breaths. Does it cope as well as the spectral peak?"]),
      C("Skin conductance: tonic level and phasic responses", "eda",
        "Separate skin conductance into a tonic level and phasic responses, detect event-related responses, and explain why overlapping responses bias trough-to-peak amplitudes.",
        ["Sweat glands, skin conductance level (SCL), and responses (SCRs)", "Event-related and non-specific responses; latency windows and amplitude thresholds", "Trough-to-peak against deconvolution (continuous decomposition analysis)"],
        ["Skin conductance rises a few seconds after a loud noise. Why the delay, and why does it fall so slowly?",
         "Sympathetic activation of eccrine sweat glands; conductance in µS; an SCR begins 1–3 s after a stimulus (many labs score onsets in a 1–3 s or 1–4 s window), rises in 1–3 s, and recovers over several seconds; non-specific SCRs come without a stimulus; tonic level and drift; minimum-amplitude thresholds of 0.01–0.05 µS (Boucsein 2012). "
         "Trough-to-peak scoring, why overlapping responses make it underestimate, and deconvolution with a bi-exponential (Bateman) response (Benedek & Kaernbach 2010).",
         "Pairs vary the recovery time and threshold, compare the two methods against the simulated truth, and decide which to report.",
         "Two SCRs 4 s apart: which one does trough-to-peak get wrong, and in which direction?"],
        ["With trough-to-peak, set the recovery time constant to 2 s, then to 15 s. How does the amplitude bias change, and why?",
         "Keep 15 s and switch to deconvolution. What is the bias now? What does the phasic plot show about the tonic estimate?",
         "With deconvolution, lower the detection threshold to 0.01 µS. How many non-specific SCRs are counted, against the true number? Then set event SCR size to 0.05 µS and threshold 0.05 µS. How many event responses are found?"]),
    ]),
]

BIO = {
  "qrs": (
    "Pan–Tompkins turns an ECG into a signal that peaks once per beat: a 5–15 Hz band-pass keeps the QRS and drops baseline wander and most muscle noise, the derivative and squaring favor steep slopes, and a moving-window integral about one QRS wide merges each complex into one hump. "
    "Adaptive estimates of the signal-peak and noise-peak levels set the threshold, and a 200 ms refractory period, search-back for missed beats, and a T-wave check catch the common errors. "
    "The demo simplifies the 1985 method: its filters are zero-phase and its window centered, while the original runs causally at 200 Hz.",
    "A 30-minute record has 2,100 true beats. A detector reports 2,080 beats, of which 2,060 match a true beat. What are its sensitivity and positive predictive value?",
    "Sensitivity = TP/(TP + FN) = 2,060/2,100 = 98.1% (40 missed). Positive predictive value = TP/(TP + FP) = 2,060/2,080 = 99.0% (20 false). "
    "You need both: a detector that fires on every sample has 100% sensitivity and a useless positive predictive value."),
  "beats": (
    "Lining up many beats on their R peaks and averaging keeps the repeating waveform and cancels noise that is independent from beat to beat: its RMS falls as 1/√N. "
    "Intervals are then measured on the clean average with onset and offset rules; the tangent method ends the T wave where its steepest down-slope meets the baseline, which is robust but reads QT a little short. "
    "QT shortens as heart rate rises. The simulated heart follows the Framingham relation QT = 400 ms − 154 ms × (1 − RR), so its true rate-corrected QT (QTc) is 400 ms at every rate. Bazett’s QT/√RR over-corrects at fast rates (437 ms at 100 bpm) and under-corrects at slow ones (389 ms at 40 bpm); Fridericia’s QT/∛RR is close at 100 bpm (401 ms) but reads high at 40 bpm (417 ms), so no single formula is right at every rate.",
    "Noise is 60 µV RMS in one beat. How many beats must you average to bring it below 10 µV? A QT of 320 ms is measured at 100 bpm: what are Bazett’s and Fridericia’s QTc?",
    "60/√N < 10 needs √N > 6, so N > 36: at least 37 beats (36 gives exactly 10 µV). At 100 bpm, RR = 0.6 s: Bazett gives 320/√0.6 = 320/0.775 = 413 ms; Fridericia gives 320/∛0.6 = 320/0.843 = 379 ms. "
    "The 34 ms gap is why the formula must be reported, especially at fast heart rates."),
  "hrv": (
    "Heart rate variability (HRV) describes how RR intervals between normal sinus beats (normal-to-normal or NN intervals) change from beat to beat. SDNN, the standard deviation of NN intervals, captures all variation in the recording; RMSSD (root mean square of successive differences) and pNN50 (percentage of successive differences above 50 ms) reflect fast, mostly vagal (respiratory) changes, as does SD1, the width of the Poincaré cloud across the identity line (SD2 is its length along it). "
    "A few ectopic beats create huge successive differences: in the demo, six of them triple RMSSD from about 40 to 126 ms, so they must be removed or interpolated first. SDNN grows with recording length and all measures fall with age, so compare like with like.",
    "Four RR intervals are 800, 820, 790, and 810 ms. What are RMSSD and pNN50?",
    "Successive differences are +20, −30, and +20 ms. Their squares are 400, 900, and 400, with mean 1,700/3 = 567 ms², so RMSSD = √567 = 23.8 ms. "
    "No difference exceeds 50 ms, so pNN50 = 0%."),
  "hrvpsd": (
    "RR intervals arrive once per beat, at uneven times, so you either interpolate them onto a regular 4 Hz grid before Welch’s method, or use the Lomb–Scargle periodogram, which works on uneven samples directly. "
    "Power is summed in bands: VLF (below 0.04 Hz), LF (0.04–0.15 Hz), and HF (0.15–0.40 Hz). Respiratory sinus arrhythmia sits at the breathing frequency, so HF reflects vagal activity only when breathing is between 9 and 24 per minute; "
    "slower breathing moves that vagal power into LF, which is one reason the LF/HF ratio is a poor index of “sympathovagal balance” (Billman 2013). The frequency resolution is about 1 divided by the segment length.",
    "Someone breathes at 7 breaths per minute. In which band does the respiratory peak fall, and what happens to LF/HF? What frequency resolution does a 64 s Welch segment give?",
    "7/60 = 0.117 Hz, inside LF (0.04–0.15 Hz). LF power and LF/HF rise sharply, though the change is vagal (RSA), not sympathetic. "
    "A 64 s segment gives bins 1/64 = 0.016 Hz apart; a Hann window smears each peak over a few bins, so a 0.117 Hz breathing peak and a 0.10 Hz Mayer-wave peak merge into one LF hump."),
  "ppg": (
    "A pulse oximeter shines red (about 660 nm) and infrared (about 940 nm) light through the finger. Each heartbeat adds arterial blood, so the detected light has a small pulsatile part (AC) on a large steady part (DC). "
    "Deoxygenated hemoglobin absorbs more red light than oxygenated hemoglobin, so the ratio of ratios R = (AC/DC)red ÷ (AC/DC)infrared rises as arterial saturation (SaO₂) falls. Each manufacturer fits its own empirical calibration curve from R to SpO₂, the oximeter’s estimate of SaO₂, using blood samples from volunteers; the line used here, 110 − 25·R, is illustrative only. "
    "Motion, low perfusion, and ambient light corrupt R, and skin tone matters: Sjoding et al. (2020, NEJM) found occult hypoxemia (SaO₂ below 88% while SpO₂ read 92–96%) about three times as often in Black as in White patients (11.7% vs 3.6% of paired readings); calibration studies with few darkly pigmented volunteers are one suspected cause.",
    "In one beat, red AC/DC is 1.2% and infrared AC/DC is 2.0%. What is R, and what SpO₂ does the illustrative calibration SpO₂ = 110 − 25·R give?",
    "R = 1.2/2.0 = 0.60, so SpO₂ = 110 − 25 × 0.60 = 110 − 15 = 95%. A real device would use its own calibration curve, so the same R could read a little differently on another oximeter."),
  "pat": (
    "Pulse arrival time (PAT) runs from the ECG R peak to the foot of the pulse at the finger. It is the pre-ejection period (PEP: the heart building pressure before the aortic valve opens) plus the pulse transit time along the arteries. "
    "Arteries stiffen as pressure rises, so the pulse wave travels faster and PAT shortens: about 2 ms per mmHg here, where pulse wave velocity (PWV) is modeled as 4.5 m/s × e^(0.01 × (BP − 120 mmHg)). "
    "The slope and offset differ between people and change with age, posture, and drugs, and the pre-ejection period changes on its own, so PAT-based blood pressure needs per-person calibration against a cuff and drifts between calibrations.",
    "PAT is 260 ms, the pre-ejection period is 90 ms, and the heart-to-finger path is 0.8 m. What is the pulse wave velocity? If the calibration slope is −1.8 ms per mmHg and the pre-ejection period then shortens by 18 ms with no change in blood pressure, what change will the device report?",
    "Transit time = 260 − 90 = 170 ms, so PWV = 0.8 m / 0.170 s = 4.7 m/s. "
    "PAT shortens by 18 ms, which the calibration reads as 18/1.8 = 10 mmHg higher pressure, although blood pressure did not change."),
  "edr": (
    "Breathing leaves three marks on the ECG: the R wave grows and shrinks as the chest moves the heart and electrodes, the baseline shifts, and the heart speeds up during inspiration (respiratory sinus arrhythmia). "
    "Each gives one value per beat; interpolating these, band-passing to 0.1–0.7 Hz, and taking the spectral peak or counting cycles gives the breathing rate. "
    "Because each surrogate is sampled once per beat, breathing faster than half the heart rate aliases to a slower, wrong rate. In this simplified model the modulations follow breathing exactly; in real recordings their size and phase vary between people and leads.",
    "Heart rate is 60 bpm and a patient breathes at 40 breaths per minute. What rate will a beat-sampled surrogate suggest?",
    "Beats sample at 1 Hz, so the Nyquist limit is 0.5 Hz (30 breaths/min). Breathing at 40/min = 0.667 Hz aliases to 1 − 0.667 = 0.333 Hz = 20 breaths/min, "
    "a believable but wrong value, so a fast-breathing patient could look normal."),
  "eda": (
    "Skin conductance, in microsiemens (µS), has a slowly drifting tonic level (SCL) and phasic skin conductance responses (SCRs) that start 1–3 s after a stimulus, rise in about 1–2 s, and recover over several seconds; some responses come without any stimulus (non-specific SCRs). Responses smaller than a minimum amplitude, commonly 0.01–0.05 µS, are not counted. "
    "When responses overlap, the next one starts on the falling tail of the last, so scoring from trough to peak underestimates its amplitude. "
    "Deconvolution, as in continuous decomposition analysis (CDA; Benedek & Kaernbach 2010), treats the signal as a driver convolved with a bi-exponential response and separates overlapping SCRs; here the response shape is known, while real analyses must fit it.",
    "An SCR of true amplitude 0.40 µS begins while the previous response is still falling at about 0.03 µS per second. It takes 2 s to peak. Roughly what amplitude does trough-to-peak report?",
    "The previous tail falls by about 0.03 × 2 = 0.06 µS during the rise, so trough-to-peak reads about 0.40 − 0.06 = 0.34 µS, 15% low. "
    "The faster the previous response is still falling, the larger the bias."),
}
