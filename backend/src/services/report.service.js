// Attendance statistics over a period. Shared by the assistant's tools and the
// PDF report, so both always show the same numbers.
//
// Rate = present / marks, where marks = present + absent + review ("à vérifier"
// counts as not confirmed present). Sessions without a roll call have no marks
// and are reported separately.
import { env } from '../config/env.js';
import { dayRangeInclusive, isYmd, toYmd } from '../lib/dates.js';
import { badRequest } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

export const MAX_RANGE_DAYS = 366;

export function checkRange(from, to) {
  if (!isYmd(from) || !isYmd(to)) throw badRequest('Dates must be YYYY-MM-DD');
  if (from > to) throw badRequest('"from" must be on or before "to"');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_RANGE_DAYS) throw badRequest(`Period too long (max ${MAX_RANGE_DAYS} days)`);
}

export const ratePct = (present, marks) => (marks ? Math.round((present / marks) * 1000) / 10 : null);

const emptyCounts = () => ({ present: 0, absent: 0, review: 0, marks: 0 });

function count(counts, status) {
  if (status === 'PRESENT') counts.present += 1;
  else if (status === 'ABSENT') counts.absent += 1;
  else counts.review += 1;
  counts.marks += 1;
}

const withRate = (c) => ({ ...c, rate: ratePct(c.present, c.marks) });

/** Groups the user can see: an admin sees all, a teacher the groups of their sessions. */
export async function visibleGroups(user) {
  if (user.role === 'ADMIN') return prisma.group.findMany({ select: { id: true, name: true, level: true }, orderBy: { name: 'asc' } });
  return prisma.group.findMany({
    where: { sessions: { some: { teacherId: user.id } } },
    select: { id: true, name: true, level: true },
    orderBy: { name: 'asc' },
  });
}

/**
 * @param user    req.user — a teacher only sees their own sessions, an admin all.
 * @param filters { from, to: 'YYYY-MM-DD' (inclusive, local days), groupId?, subject?, studentId? }
 */
export async function attendanceReport(user, { from, to, groupId, subject, studentId }) {
  checkRange(from, to);
  const tz = env.APP_TIMEZONE;
  const { start, end } = dayRangeInclusive(from, to, tz);

  const where = { startsAt: { gte: start, lt: end } };
  if (user.role !== 'ADMIN') where.teacherId = user.id;
  if (groupId) where.groupId = groupId;
  if (subject) where.subject = { contains: subject, mode: 'insensitive' };

  const sessions = await prisma.session.findMany({
    where,
    orderBy: { startsAt: 'asc' },
    include: {
      group: { select: { id: true, name: true } },
      room: { select: { name: true } },
      teacher: { select: { name: true } },
      attendance: {
        ...(studentId ? { where: { studentId } } : {}),
        select: { status: true, student: { select: { id: true, name: true, matricule: true } } },
      },
    },
  });

  const totals = emptyCounts();
  const byStudent = new Map();
  const byGroup = new Map();
  const sessionRows = sessions.map((s) => {
    const c = emptyCounts();
    const g = byGroup.get(s.group.id) ?? { id: s.group.id, name: s.group.name, sessions: 0, ...emptyCounts() };
    g.sessions += 1;
    byGroup.set(s.group.id, g);
    for (const a of s.attendance) {
      count(c, a.status);
      count(totals, a.status);
      count(g, a.status);
      const st = byStudent.get(a.student.id) ?? { ...a.student, group: s.group.name, ...emptyCounts() };
      count(st, a.status);
      byStudent.set(a.student.id, st);
    }
    return {
      id: s.id,
      day: toYmd(s.startsAt, tz),
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      subject: s.subject,
      group: s.group.name,
      room: s.room.name,
      teacher: s.teacher.name,
      rollCall: c.marks > 0,
      ...withRate(c),
    };
  });

  return {
    period: { from, to, timezone: tz },
    totals: {
      sessions: sessions.length,
      sessionsWithRollCall: sessionRows.filter((s) => s.rollCall).length,
      ...withRate(totals),
    },
    sessions: sessionRows,
    groups: [...byGroup.values()].map(withRate),
    students: [...byStudent.values()].map(withRate).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
  };
}
