/* Names, groupings and short descriptions for the brain viewer's atlases.
   Regions: Desikan–Killiany atlas (Desikan et al. 2006), in the order of docs/brain/colors.json. Networks: Yeo et al. (2011), 7-network solution. */

export const LOBES = [
  { key: 'frontal', name: 'Frontal lobe', color: [214, 120, 80], text: 'Planning, decisions, movement, speech production, and keeping goals in mind. Its back edge, the precentral gyrus, is the primary motor cortex.' },
  { key: 'parietal', name: 'Parietal lobe', color: [96, 160, 200], text: 'Touch and body position, attention to space, reaching and grasping, and numbers. Its front edge, the postcentral gyrus, is the primary touch (somatosensory) cortex.' },
  { key: 'temporal', name: 'Temporal lobe', color: [110, 175, 110], text: 'Hearing and speech sounds, word meaning, recognizing objects and faces, and (on its inner side) memory.' },
  { key: 'occipital', name: 'Occipital lobe', color: [200, 170, 70], text: 'Vision. The primary visual cortex lies along the calcarine sulcus on the inner surface, with a map of the visual field.' },
  { key: 'cingulate', name: 'Cingulate cortex', color: [180, 110, 180], text: 'A belt around the corpus callosum on the inner surface, often grouped with the limbic system: emotion, motivation, monitoring errors and conflict, and memory.' },
  { key: 'insula', name: 'Insula', color: [220, 120, 160], text: 'Hidden deep in the lateral sulcus, under the frontal and temporal lobes: sensing the body’s inner state, taste, emotion, and noticing what matters.' },
];

/* [atlas key, display name, lobe, description] */
export const REGIONS = [
  ['superiorfrontal', 'Superior frontal gyrus', 'frontal', 'The top of the frontal lobe, from the front of the brain to the motor strip, continuing onto the inner surface. Its back part holds the supplementary motor area, which plans sequences of movements; its front part supports working memory and self-awareness.'],
  ['rostralmiddlefrontal', 'Rostral middle frontal gyrus', 'frontal', 'Most of the dorsolateral prefrontal cortex: holding information in mind (working memory), planning, and overriding habits (cognitive control).'],
  ['caudalmiddlefrontal', 'Caudal middle frontal gyrus', 'frontal', 'Just in front of the motor strip. It contains the frontal eye fields, which move the eyes on purpose and steer attention.'],
  ['parsopercularis', 'Pars opercularis', 'frontal', 'Back part of the inferior frontal gyrus (Brodmann area 44). With the pars triangularis it forms Broca’s area, in the left hemisphere for most people: producing speech and handling grammar.'],
  ['parstriangularis', 'Pars triangularis', 'frontal', 'Middle part of the inferior frontal gyrus (Brodmann area 45), the other half of Broca’s area: choosing and retrieving words and meanings.'],
  ['parsorbitalis', 'Pars orbitalis', 'frontal', 'Front part of the inferior frontal gyrus, bordering the orbitofrontal cortex: the meaning of words and sentences.'],
  ['lateralorbitofrontal', 'Lateral orbitofrontal cortex', 'frontal', 'Above the eye sockets, toward the side: learning what outcomes things predict, and changing course when a choice stops paying off.'],
  ['medialorbitofrontal', 'Medial orbitofrontal cortex', 'frontal', 'Above the eye sockets, near the midline (part of the ventromedial prefrontal cortex): the value of rewards, emotion, and decisions. Damage here famously changed Phineas Gage’s personality.'],
  ['precentral', 'Precentral gyrus', 'frontal', 'The primary motor cortex. It sends commands for voluntary movement to the opposite side of the body, laid out as a map: feet near the top, then hands, then face and tongue near the bottom (the motor homunculus).'],
  ['paracentral', 'Paracentral lobule', 'frontal', 'On the inner surface, where the motor and touch strips continue over the top: movement and touch for the leg and foot, and bladder control.'],
  ['frontalpole', 'Frontal pole', 'frontal', 'The very front of the brain: keeping several goals in play at once and weighing alternatives to what you are doing.'],
  ['postcentral', 'Postcentral gyrus', 'parietal', 'The primary somatosensory cortex: touch, pressure, temperature, and body position from the opposite side of the body, mapped body part by body part like the motor strip in front of it.'],
  ['superiorparietal', 'Superior parietal lobule', 'parietal', 'Combines vision with the position of the body to guide reaching and grasping, and directs attention through space.'],
  ['inferiorparietal', 'Inferior parietal lobule', 'parietal', 'Mostly the angular gyrus: reading, arithmetic, attention, and joining ideas together. Its back part belongs to the default mode network.'],
  ['supramarginal', 'Supramarginal gyrus', 'parietal', 'Wraps around the end of the lateral sulcus: the sounds of words (phonological working memory), using tools and gestures, and on the right, telling your own feelings from others’.'],
  ['precuneus', 'Precuneus', 'parietal', 'On the inner surface of the parietal lobe: mental imagery, recalling personal memories, and thinking about yourself. A hub of the default mode network, and among the most active regions at rest.'],
  ['superiortemporal', 'Superior temporal gyrus', 'temporal', 'Hearing, beyond the primary auditory cortex: speech sounds and melodies. Its back part on the left includes Wernicke’s area, needed to understand speech.'],
  ['middletemporal', 'Middle temporal gyrus', 'temporal', 'Word and concept meaning (semantic memory), and understanding sentences. Its back end borders motion-sensitive visual cortex.'],
  ['inferiortemporal', 'Inferior temporal gyrus', 'temporal', 'The end of the ventral visual stream: recognizing objects whatever their size, position, or lighting.'],
  ['bankssts', 'Banks of the superior temporal sulcus', 'temporal', 'Responds to biological motion, faces, voices, and the sight and sound of speech together.'],
  ['transversetemporal', 'Transverse temporal gyrus (Heschl’s gyrus)', 'temporal', 'The primary auditory cortex, tucked inside the lateral sulcus. Sound frequencies are laid out in order along it (tonotopy), like the keys of a piano.'],
  ['fusiform', 'Fusiform gyrus', 'temporal', 'On the underside of the temporal lobe: recognizing faces (the fusiform face area, usually stronger on the right), written words (the visual word form area, on the left), and objects.'],
  ['entorhinal', 'Entorhinal cortex', 'temporal', 'The main gateway between the cortex and the hippocampus. Its grid cells map space for navigation, and it is among the first areas affected in Alzheimer’s disease.'],
  ['parahippocampal', 'Parahippocampal gyrus', 'temporal', 'Along the hippocampus on the underside: recognizing places and scenes, and the spatial context of memories.'],
  ['temporalpole', 'Temporal pole', 'temporal', 'The front tip of the temporal lobe: knowledge about people and concepts, and their social and emotional meaning.'],
  ['lateraloccipital', 'Lateral occipital cortex', 'occipital', 'The outer side of the occipital lobe: object shape (the lateral occipital complex) and, at its front edge, visual motion (area MT).'],
  ['lingual', 'Lingual gyrus', 'occipital', 'Below the calcarine sulcus: early vision for the upper half of the visual field, plus color and letter shapes.'],
  ['cuneus', 'Cuneus', 'occipital', 'Above the calcarine sulcus: early vision for the lower half of the visual field.'],
  ['pericalcarine', 'Pericalcarine cortex', 'occipital', 'The primary visual cortex (V1), lining the calcarine sulcus. Each hemisphere sees the opposite half of the visual field, with the center of gaze at the back.'],
  ['rostralanteriorcingulate', 'Rostral anterior cingulate', 'cingulate', 'The front of the cingulate: emotion, mood, and regulating feelings. Altered in depression.'],
  ['caudalanteriorcingulate', 'Caudal anterior cingulate', 'cingulate', 'Notices conflict and errors, and judges whether something is worth the effort; also the unpleasantness of pain.'],
  ['posteriorcingulate', 'Posterior cingulate', 'cingulate', 'In this atlas, mostly the middle of the cingulate: links pain, feedback, and motivation to action, and contains motor areas that help choose movements.'],
  ['isthmuscingulate', 'Isthmus of the cingulate', 'cingulate', 'The narrow back end of the cingulate, including the retrosplenial cortex: memory, navigation, and imagining places. A hub of the default mode network.'],
  ['insula', 'Insula', 'insula', 'Hidden inside the lateral sulcus: heartbeat, breathing, and other inner body signals (interoception), taste, disgust, and noticing what is important right now (the salience network).'],
];

export const NETWORKS = [
  ['Visual', 'Seeing: from the primary visual cortex at the back to nearby visual areas.'],
  ['Somatomotor', 'Moving and feeling the body: the motor and touch strips around the central sulcus, plus auditory cortex.'],
  ['Dorsal attention', 'Paying attention on purpose to a place or a feature, and moving the eyes there: around the intraparietal sulcus and the frontal eye fields.'],
  ['Ventral attention (salience)', 'Noticing unexpected and important events and switching attention to them: the insula, the front of the cingulate, and the junction of the temporal and parietal lobes.'],
  ['Limbic', 'The orbitofrontal cortex and the temporal pole: value, emotion, and meaning. These areas sit near air-filled sinuses, so their fMRI signal is weaker.'],
  ['Frontoparietal control', 'Flexible control of thought and behavior: working memory, switching tasks, and following rules, in lateral prefrontal and parietal cortex.'],
  ['Default mode', 'Active when attention turns inward: remembering the past, imagining the future, and thinking about other people. Hubs in the precuneus, the posterior cingulate, and the medial prefrontal cortex.'],
];

/* Deep structures, meshed from fsaverage's subcortical segmentation (aseg; Fischl et al. 2002). Order matches SUB in course-builder/make_brain.py.
   [key, name, group, color, description] */
export const DEEP_GROUPS = [['bg', 'Basal ganglia'], ['dien', 'Diencephalon'], ['limbic', 'Limbic system'], ['other', 'Other structures']];
export const DEEP = [
  ['thalamus', 'Thalamus', 'dien', [0, 118, 14], 'A relay and hub. Nearly every sense except smell passes through it on the way to the cortex, and it loops back and forth with the cortex to control attention, sleep, and wakefulness. Each of its nuclei is wired to particular cortical areas.'],
  ['caudate', 'Caudate nucleus', 'bg', [122, 186, 220], 'A C-shaped nucleus that curves along the lateral ventricle. With the putamen it forms the striatum, the input stage of the basal ganglia: goal-directed actions, learning from reward, and eye movements. It shrinks early in Huntington’s disease.'],
  ['putamen', 'Putamen', 'bg', [236, 13, 176], 'The outer part of the striatum: learning habits and running well-practiced movements. It loses its dopamine input in Parkinson’s disease, which makes movements hard to start.'],
  ['pallidum', 'Globus pallidus', 'bg', [12, 48, 255], 'The main output of the basal ganglia, just inside the putamen. It holds movements in check and releases the one that has been chosen, through the thalamus back to the motor cortex.'],
  ['accumbens', 'Nucleus accumbens', 'bg', [255, 165, 0], 'Where the caudate and putamen meet at the front (the ventral striatum): motivation, reward, and pleasure. It is a central target of addictive drugs.'],
  ['hippocampus', 'Hippocampus', 'limbic', [220, 216, 20], 'A curled strip of ancient cortex on the inner wall of the temporal lobe: forming new memories of events, and maps of places (place cells). After both hippocampi were removed, the patient H.M. could not remember anything new for more than a few minutes.'],
  ['amygdala', 'Amygdala', 'limbic', [103, 235, 235], 'An almond-shaped cluster of nuclei in front of the hippocampus: detecting threats and other emotionally important events, learning fear, and making emotional memories stronger.'],
  ['ventraldc', 'Ventral diencephalon', 'dien', [165, 42, 42], 'A catch-all label in this atlas for the area below the thalamus. It includes the hypothalamus (hunger, thirst, body temperature, hormones, and daily rhythms), the subthalamic nucleus (a target of deep brain stimulation for Parkinson’s disease), and fiber tracts passing through.'],
  ['ventricles', 'Ventricles', 'other', [120, 120, 200], 'Not brain tissue: connected cavities filled with cerebrospinal fluid, which cushions the brain and carries away waste. Shown are the two lateral ventricles, and the third and fourth ventricles on the midline. They enlarge as the brain shrinks with age or disease.'],
  ['cerebellum', 'Cerebellum', 'other', [230, 148, 34], 'The “little brain” under the back of the cerebrum, holding about four in five of the brain’s neurons. It times and coordinates movements, keeps balance, and learns motor skills, and it also takes part in thinking and language.'],
  ['brainstem', 'Brainstem', 'other', [119, 159, 176], 'The midbrain, pons, and medulla, connecting the brain to the spinal cord. It controls breathing, heart rate, and wakefulness, contains the nuclei of most cranial nerves, and carries every pathway between the brain and the body.'],
  ['callosum', 'Corpus callosum', 'other', [70, 110, 220], 'The largest bundle of nerve fibers in the brain, with about 200 million axons linking the two hemispheres. This atlas marks only the strip where it crosses the midline.'],
];
