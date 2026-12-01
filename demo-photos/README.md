# Demo photos

One folder per student, named exactly like the student (`Houssem Berkane/`, `Iyad/`...).
Put 1 to 5 face photos in each folder (`.jpg`, `.jpeg` or `.png`):

- one person per photo, face clearly visible (front, slightly left, slightly right);
- good lighting, no sunglasses.

Then fill last week with random attendance:

```bash
cd backend
npm run demo:week
```

- New folders become new students of group GL5-G2, and their photos are enrolled,
  so the webcam recognises them during a real roll call.
- An existing student who already has a face keeps it (`--re-enroll` replaces it).
- Running it again for the same week replaces that week's sessions.
- Options: `--week 2026-11-16` (any day of the week to fill), `--seed 42` (same random result).

The photos are git-ignored (faces are personal data); only this README is committed.
