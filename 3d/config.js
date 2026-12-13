/* ================================================================
   EDIT THESE to make it yours. Everything personal on the 3D page
   comes from here.
   ================================================================ */
export const CONFIG = {
  herName: "Amisha",
  myName: "Your Valentine",           // ← CHANGE ME: your name (shown as the patient and the signature)

  metOn: "2025-02-14T00:00:00+05:30", // ← CHANGE ME: the day you met (YYYY-MM-DD)

  me:  { name: "Bangalore", lat: 12.9716, lon: 77.5946 }, // ← swap these two if needed
  her: { name: "Shimla",    lat: 31.1048, lon: 77.1734 },

  // Next time you'll see each other (or null to hide)
  nextMeeting: "2027-02-14T00:00:00+05:30", // ← CHANGE ME

  // Optional: lock the page with a code only she knows, e.g. "mishtie". null = no lock.
  password: null,
  passwordHint: "Hint: what I call you 💕",

  // Her special line on the final screen
  specialLine: "Tu lagii muu bitiii 💘",

  // Optional: put an mp3 in the 3d/ folder and write its name here, e.g. "song.mp3".
  // null = play the little love tune the browser makes by itself.
  song: null,

  // Our story. Photos are shared with the tour: put them in tour/photos/.
  // Paths here are relative to this 3d/ folder.
  memories: [
    { date: "✎ Date", title: "The day we met",        text: "✎ Write how it happened…",            photo: "../tour/photos/1.jpg" },
    { date: "✎ Date", title: "Our first long call",   text: "✎ What did we talk about for hours?", photo: "../tour/photos/2.jpg" },
    { date: "✎ Date", title: "When I knew",           text: "✎ The moment you knew it was her.",   photo: "../tour/photos/3.jpg" },
    { date: "Today",  title: "Still falling for you", text: "And it keeps getting better.",         photo: null },
  ],

  // "Open when…" letters
  openWhen: [
    { label: "Open after a long night shift",
      message: "You spent all night taking care of everyone else.\nNow it's your turn. Eat something warm, drink some water and sleep. I'll be right here when you wake up. 💤" },
    { label: "Open when you miss me",
      message: "Close your eyes and count to three.\nThat's how fast I'd be there if I could. The kilometres are just a number; I'm one call away, always. 📞" },
    { label: "Open when a patient was rude",
      message: "They have no idea how lucky they are to have you.\nYou are kind, brave and brilliant, and I am so proud of you. 💪" },
    { label: "Open when you can't sleep",
      message: "Put your hand on your heart.\nFeel that? Same rhythm as mine. Now breathe slowly and think of us on our next day together. 🌙" },
    { label: "Open when you need a smile",
      message: "Hi. You're cute.\nThat's it. That's the message. 😄" },
    { label: "Open when you doubt yourself",
      message: "You chose a job where you hold people's lives in your hands, and you do it with a smile.\nThere is nothing you can't do. 🌟" },
  ],
};
