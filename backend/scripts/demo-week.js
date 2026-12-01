#!/usr/bin/env node
// Fills the database with one past week of realistic, random attendance, for
// demos and for testing the assistant ("taux de la semaine passée", PDF...).
//
//   cd backend && npm run demo:week                      # last week
//   npm run demo:week -- --week 2026-11-16 --seed 42      # the week containing that day, reproducible
//   npm run demo:week -- --re-enroll                      # replace the face photos of existing students
//
// Students come from ../demo-photos/<Full Name>/ : one folder per student, with
// 1-5 face photos (jpg/png). New students are created in the group and their
// photos are enrolled through the AI service, so the webcam recognises them.
// A folder without photos still creates the student (no face → always absent
// on a real roll call).
//
// Runs on the host against the Docker stack (Postgres on 5433, AI on 8000).
// Re-running for the same week replaces that week's sessions of the teacher+group.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

process.env.DATABASE_URL ??= 'postgresql://elghayeb:elghayeb@localhost:5433/elghayeb?schema=public';
process.env.AI_SERVICE_URL ??= 'http://localhost:8000';
process.env.JWT_SECRET ??= 'demo-script-jwt-secret-not-used';
process.env.LOG_LEVEL ??= 'warn';

const here = path.dirname(fileURLToPath(import.meta.url));
const { values: opts } = parseArgs({
  options: {
    week: { type: 'string' }, // any day of the week to fill (YYYY-MM-DD); default: last week
    seed: { type: 'string' },
    photos: { type: 'string', default: path.resolve(here, '../../demo-photos') },
    teacher: { type: 'string', default: 'prof@elghayeb.local' },
    group: { type: 'string', default: 'GL5-G2' },
    room: { type: 'string', default: 'S12' },
    're-enroll': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false }, // allow a week that is not over yet
  },
});

// Imported after the env defaults above (env.js validates on import).
const { env } = await import('../src/config/env.js');
const { prisma } = await import('../src/lib/prisma.js');
const { enrollFaces } = await import('../src/services/student.service.js');
const { addDays, startOfDay, todayYmd, isYmd } = await import('../src/lib/dates.js');

const TZ = env.APP_TIMEZONE;
const PHOTO = /\.(jpe?g|png)$/i;
const MAX_PHOTOS = 5;
const SUBJECTS = ['IoT', 'Génie logiciel', 'Réseaux avancés', 'Intelligence artificielle', 'Sécurité informatique'];
const SLOTS = [
  ['08:00', '09:30'],
  ['09:40', '11:10'],
  ['11:20', '12:50'],
  ['13:30', '15:00'],
];

// ---- seeded random (mulberry32) so a run can be reproduced with --seed ----
const seed = opts.seed ? Number(opts.seed) : Math.floor(Math.random() * 1e9);
let state = seed >>> 0;
const rand = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + rand() * (b - a);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const round2 = (x) => Math.round(x * 100) / 100;

const at = (ymd, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(startOfDay(ymd, TZ).getTime() + (h * 60 + m) * 60_000);
};

function weekBounds() {
  const ref = opts.week ?? addDays(todayYmd(TZ), -7);
  if (!isYmd(ref)) throw new Error(`--week must be YYYY-MM-DD (got ${ref})`);
  const weekday = (new Date(`${ref}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
  const monday = addDays(ref, -weekday);
  return { monday, sunday: addDays(monday, 6) };
}

async function studentFolders() {
  let entries;
  try {
    entries = await readdir(opts.photos, { withFileTypes: true });
  } catch {
    throw new Error(`Photos folder not found: ${opts.photos}`);
  }
  const folders = [];
  for (const d of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = path.join(opts.photos, d.name);
    const photos = (await readdir(dir)).filter((f) => PHOTO.test(f)).sort().slice(0, MAX_PHOTOS);
    folders.push({ name: d.name.trim(), dir, photos });
  }
  return folders;
}

async function newMatricule() {
  for (;;) {
    const m = `2025${String(Math.floor(rand() * 1e7)).padStart(7, '0')}`;
    if (!(await prisma.student.findUnique({ where: { matricule: m } }))) return m;
  }
}

async function ensureStudents(group) {
  const folders = await studentFolders();
  if (!folders.length) console.warn(`No student folder in ${opts.photos}: only existing students of ${group.name} will get attendance.`);
  for (const f of folders) {
    let student = await prisma.student.findFirst({
      where: { name: { equals: f.name, mode: 'insensitive' } },
      include: { _count: { select: { embeddings: true } } },
    });
    if (!student) {
      student = await prisma.student.create({
        data: { name: f.name, matricule: await newMatricule(), groupId: group.id },
        include: { _count: { select: { embeddings: true } } },
      });
      console.log(`  + ${f.name} created (matricule ${student.matricule})`);
    } else if (student.groupId !== group.id) {
      await prisma.student.update({ where: { id: student.id }, data: { groupId: group.id } });
      console.log(`  ~ ${f.name} moved to ${group.name}`);
    } else {
      console.log(`  = ${f.name} already exists (matricule ${student.matricule}, ${student._count.embeddings} face(s))`);
    }

    const shouldEnroll = f.photos.length && (student._count.embeddings === 0 || opts['re-enroll']);
    if (!f.photos.length) {
      if (!student._count.embeddings) console.log(`    no photo in "${f.name}/": not recognisable by the camera`);
      continue;
    }
    if (!shouldEnroll) continue;
    const files = await Promise.all(f.photos.map(async (p) => ({ originalname: p, buffer: await readFile(path.join(f.dir, p)) })));
    try {
      const r = await enrollFaces(student.id, files, { replace: opts['re-enroll'] });
      console.log(`    faces: ${r.accepted} accepted, ${r.rejected} rejected (total ${r.total})`);
      for (const x of r.results.filter((x) => !x.accepted)) console.log(`      ✗ ${x.file}: ${x.reason}`);
    } catch (err) {
      console.log(`    ✗ enrolment failed: ${err.message} (is the AI service running on ${process.env.AI_SERVICE_URL}?)`);
    }
  }
}

async function main() {
  const { monday, sunday } = weekBounds();
  const today = todayYmd(TZ);
  if (sunday >= today && !opts.force) {
    throw new Error(`The week ${monday} → ${sunday} is not over yet; use --force to fill it anyway.`);
  }

  const teacher = await prisma.teacher.findUnique({ where: { email: opts.teacher } });
  if (!teacher) throw new Error(`Teacher ${opts.teacher} not found (run the seed first)`);
  const group = await prisma.group.findUnique({ where: { name: opts.group } });
  if (!group) throw new Error(`Group ${opts.group} not found`);
  const room = await prisma.room.findUnique({ where: { name: opts.room } });
  if (!room) throw new Error(`Room ${opts.room} not found`);

  console.log(`Week ${monday} → ${sunday} · ${teacher.name} · ${group.name} · room ${room.name} · seed ${seed}`);
  console.log('Students:');
  await ensureStudents(group);

  const students = await prisma.student.findMany({ where: { groupId: group.id }, orderBy: { name: 'asc' } });
  if (!students.length) throw new Error(`No student in ${group.name}`);

  // Replace this week's sessions for the teacher+group (attendance and runs cascade).
  const range = { gte: startOfDay(monday, TZ), lt: startOfDay(addDays(sunday, 1), TZ) };
  const removed = await prisma.session.deleteMany({ where: { teacherId: teacher.id, groupId: group.id, startsAt: range } });
  if (removed.count) console.log(`Replaced ${removed.count} existing session(s) of that week.`);

  // Algerian teaching week: Sunday → Thursday (Friday and Saturday off).
  const days = [0, 1, 2, 3, 6].map((i) => addDays(monday, i)); // Mon, Tue, Wed, Thu, Sun
  // Each student gets a personal attendance habit, so the ranking is meaningful.
  const habit = new Map(students.map((s) => [s.id, between(0.55, 0.97)]));

  let sessions = 0;
  const totals = { PRESENT: 0, ABSENT: 0, REVIEW: 0 };
  for (const day of days) {
    const count = 2 + Math.floor(rand() * 2); // 2 or 3 sessions that day
    const slots = [...SLOTS].sort(() => rand() - 0.5).slice(0, count).sort();
    for (const [start, end] of slots) {
      const startsAt = at(day, start);
      const marks = students.map((s) => {
        const r = rand();
        const p = habit.get(s.id);
        if (r < p) return { studentId: s.id, status: 'PRESENT', confidence: round2(between(0.48, 0.82)) };
        if (r < p + 0.05) return { studentId: s.id, status: 'REVIEW', confidence: round2(between(0.36, 0.44)) };
        return { studentId: s.id, status: 'ABSENT', confidence: round2(between(0.05, 0.3)) };
      });
      for (const m of marks) totals[m.status] += 1;
      const seen = marks.filter((m) => m.status !== 'ABSENT').length;
      await prisma.session.create({
        data: {
          groupId: group.id,
          roomId: room.id,
          teacherId: teacher.id,
          subject: pick(SUBJECTS),
          startsAt,
          endsAt: at(day, end),
          attendance: { create: marks.map((m) => ({ ...m, source: 'AI' })) },
          runs: {
            create: {
              status: 'DONE',
              shots: 3,
              facesFound: seen + Math.floor(rand() * 2),
              requestedAt: new Date(startsAt.getTime() + 5 * 60_000),
              finishedAt: new Date(startsAt.getTime() + 6 * 60_000),
            },
          },
        },
      });
      sessions += 1;
    }
  }

  const marks = totals.PRESENT + totals.ABSENT + totals.REVIEW;
  console.log(
    `\nCreated ${sessions} sessions, ${marks} marks: ${totals.PRESENT} present, ${totals.ABSENT} absent, ${totals.REVIEW} à vérifier` +
      ` → ${((totals.PRESENT / marks) * 100).toFixed(1)} % attendance.`,
  );
  console.log('Habits (probability of being present):');
  for (const s of students) console.log(`  ${s.name.padEnd(24)} ${(habit.get(s.id) * 100).toFixed(0)} %`);
  console.log(`\nAsk the assistant: "Quel est le taux de présence de la semaine passée ?"`);
}

try {
  await main();
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
