export const creationDurationGuidance = [
  'Video duration must have an explicit basis. Treat a user-supplied duration as a target and a template duration range as a constraint, never as an estimate.',
  'For silent cards, estimate from the actual planned card count and each card’s dwell time, including opening, closing, and any transitions that add time. Check that the text can be read in the allotted time.',
  'For narrated or demonstration videos, estimate only when the draft script and a stated speech rate, measured audio, or a timed shot breakdown give a defensible basis. Allow for the time needed to see actions and results. Label estimates and prefer a range before timing is measured.',
  'If the basis is missing, omit numeric duration from the title, reply, plan, and brief. Say what will determine it, such as timing the draft narration and demonstration. Do not ask the user for a duration by default.'
].join(' ');
