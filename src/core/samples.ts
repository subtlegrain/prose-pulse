export interface Sample {
  id: string;
  name: string;
  blurb: string;
  text: string;
}

export const FLAT = `Our team has been working on the new release for several weeks now. The goal of this release is to make the app much faster for everyone. We have rewritten the sync engine to reduce the time spent waiting around. The old engine was built years ago and it was really quite slow. The new engine is designed to handle large files without any real problems. We believe that most users will notice the difference within the first day. The update will be shipped to all customers at the end of the month. We think that this is basically the most important update of the year.`;

export const VARIED = `For six weeks, we've been rebuilding the engine that sits under every sync. Why? Because waiting is the one thing our users complain about, in every survey we run, and the old engine, written in a hurry years ago, couldn't keep up. So we tore it out. The new one streams large files in pieces, resumes after a dropped connection, and never leaves you staring at a spinner. You'll feel it on day one. It ships to everyone at the end of the month. This is the update of the year.`;

export const COVER = `Dear Ms. Okafor,

I am writing to apply for the Senior Product Designer role at Lumen. I have spent the last six years designing tools for people who write for a living. I believe that my experience makes me a really strong fit for your team. I am especially excited by your work on collaborative editing.

At Quillworks, a redesign of the onboarding flow was led by me, and activation was increased by 18.5% within one quarter. The project was difficult. My approach was to interview forty writers, map every place they hesitated, and quietly but relentlessly remove those moments until the first draft felt like the natural next step rather than a form to fill in.

I would love to talk. Thank you for your time and consideration.

Warm regards,
Sam Rivera`;

export const SAMPLES: Sample[] = [
  { id: 'flat', name: 'Flat', blurb: 'Every sentence the same size. Listen to it drone.', text: FLAT },
  { id: 'varied', name: 'Rewritten', blurb: 'Same story, varied lengths. Listen to it groove.', text: VARIED },
  { id: 'cover', name: 'Cover letter', blurb: 'A real-world draft with a few habits to catch.', text: COVER },
];
