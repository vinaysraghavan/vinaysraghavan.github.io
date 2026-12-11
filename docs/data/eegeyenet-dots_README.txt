EEGEyeNet dots task excerpt, used by frp.html

Source: OpenNeuro ds007338, "EEGEyeNet Dataset" (one participant, sub-EP10, task "dots"),
doi:10.18112/openneuro.ds007338.v1.0.0, license CC0. A BIDS version of one subject from
EEGEyeNet (https://osf.io/ktv7m/).

Please cite: Kastrati, A., Płomecka, M. B., Pascual, D., Wolf, L., Gillioz, V., Wattenhofer, R.,
& Langer, N. (2021). EEGEyeNet: A Simultaneous Electroencephalography and Eye-tracking Dataset
and Benchmark for Eye Movement Prediction. arXiv. https://doi.org/10.48550/arXiv.2111.05100

eegeyenet-dots.edf: 324 s of EEG, 33 of 129 EGI HydroCel channels (the electrode nearest each
standard 10-10 position, from the digitized CapTrak coordinates; labels are the 10-10 names,
and the original electrode is in each channel's transducer field). Average reference over all
129 channels, zero-phase 0.1 Hz high-pass, 40 Hz low-pass, resampled from 500 to 100 Hz, 16-bit.
No artifact correction: eye-movement and blink artifacts remain.

eegeyenet-dots_events.tsv: onset (s, from the start of the EEG), type (dot = target onset
trigger; fixation = EyeLink parser fixation), saccade_amp_deg (amplitude of the saccade ending
at that fixation, degrees, from gaze positions with the published screen geometry),
fixation_ms (fixation duration).

Made with course-builder/make_frp_sample.py.
