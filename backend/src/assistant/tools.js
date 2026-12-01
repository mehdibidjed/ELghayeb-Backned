// Tools the LLM may call. The model never sees the database or writes queries:
// it picks a tool and arguments, the backend runs it with the teacher's own
// permissions (teacher: own sessions, admin: all) and returns a small JSON.
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { attendanceReport, checkRange, visibleGroups } from '../services/report.service.js';
import { env } from '../config/env.js';

class ToolError extends Error {}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');
const period = { from: day, to: day };

const PERIOD_PROPS = {
  from: { type: 'string', description: 'First day, YYYY-MM-DD (inclusive)' },
  to: { type: 'string', description: 'Last day, YYYY-MM-DD (inclusive). Same as "from" for a single day.' },
};
const GROUP_PROP = { group: { type: 'string', description: 'Group name, e.g. "GL5-G2". Omit for all groups.' } };
const SUBJECT_PROP = { subject: { type: 'string', description: 'Subject (matière), partial match. Omit for all.' } };

async function resolveGroup(user, name) {
  if (!name) return null;
  const groups = await visibleGroups(user);
  const needle = name.trim().toLowerCase();
  const found =
    groups.find((g) => g.name.toLowerCase() === needle) ?? groups.find((g) => g.name.toLowerCase().includes(needle));
  if (!found) throw new ToolError(`Unknown group "${name}". Available groups: ${groups.map((g) => g.name).join(', ') || 'none'}`);
  return found;
}

const sessionLine = (s) => ({
  day: s.day,
  time: new Intl.DateTimeFormat('fr-FR', { timeZone: env.APP_TIMEZONE, hour: '2-digit', minute: '2-digit' }).format(s.startsAt),
  subject: s.subject,
  group: s.group,
  rollCall: s.rollCall,
  ...(s.rollCall ? { present: s.present, absent: s.absent, review: s.review, rate: s.rate } : {}),
});

const MAX_ROWS = 40;

const tools = {
  get_attendance_stats: {
    description:
      'Attendance rate and counts over a period (one day, a week, a month...), overall, per group and per session. ' +
      'Use it for any question about attendance rates or numbers.',
    parameters: { type: 'object', properties: { ...PERIOD_PROPS, ...GROUP_PROP, ...SUBJECT_PROP }, required: ['from', 'to'] },
    schema: z.object({ ...period, group: z.string().optional(), subject: z.string().optional() }),
    async run(user, { from, to, group, subject }) {
      const g = await resolveGroup(user, group);
      const r = await attendanceReport(user, { from, to, groupId: g?.id, subject });
      return {
        period: r.period,
        filters: { group: g?.name ?? 'all', subject: subject ?? 'all' },
        totals: r.totals,
        groups: r.groups,
        sessions: r.sessions.slice(0, MAX_ROWS).map(sessionLine),
        ...(r.sessions.length > MAX_ROWS ? { sessionsTruncated: r.sessions.length - MAX_ROWS } : {}),
        studentsCount: r.students.length,
      };
    },
  },

  rank_students: {
    description:
      'Students ranked by attendance over a period (lowest rate / most absences first). ' +
      'Use it for "who is absent the most", "students below 75%", etc.',
    parameters: {
      type: 'object',
      properties: {
        ...PERIOD_PROPS,
        ...GROUP_PROP,
        ...SUBJECT_PROP,
        limit: { type: 'integer', description: 'How many students (default 10, max 50)' },
      },
      required: ['from', 'to'],
    },
    schema: z.object({ ...period, group: z.string().optional(), subject: z.string().optional(), limit: z.number().int().min(1).max(50).default(10) }),
    async run(user, { from, to, group, subject, limit }) {
      const g = await resolveGroup(user, group);
      const r = await attendanceReport(user, { from, to, groupId: g?.id, subject });
      const ranked = [...r.students].sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || b.absent - a.absent);
      return {
        period: r.period,
        filters: { group: g?.name ?? 'all', subject: subject ?? 'all' },
        studentsCount: ranked.length,
        students: ranked.slice(0, limit).map(({ matricule, name, group: grp, present, absent, review, marks, rate }) => ({
          matricule, name, group: grp, present, absent, review, marks, rate,
        })),
      };
    },
  },

  get_student_attendance: {
    description: "One student's attendance over a period, session by session. Find the student by name or matricule.",
    parameters: {
      type: 'object',
      properties: { student: { type: 'string', description: 'Student name (partial) or matricule' }, ...PERIOD_PROPS },
      required: ['student', 'from', 'to'],
    },
    schema: z.object({ student: z.string().min(1), ...period }),
    async run(user, { student, from, to }) {
      checkRange(from, to);
      const groupIds = (await visibleGroups(user)).map((g) => g.id);
      const q = student.trim();
      const matches = await prisma.student.findMany({
        where: {
          groupId: { in: groupIds },
          OR: [{ matricule: { equals: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }],
        },
        select: { id: true, name: true, matricule: true, group: { select: { name: true } } },
        take: 10,
      });
      if (!matches.length) throw new ToolError(`No student matching "${student}" in your groups`);
      if (matches.length > 1) {
        return { ambiguous: true, candidates: matches.map((m) => ({ name: m.name, matricule: m.matricule, group: m.group.name })) };
      }
      const s = matches[0];
      const r = await attendanceReport(user, { from, to, studentId: s.id });
      const mine = r.students[0];
      return {
        student: { name: s.name, matricule: s.matricule, group: s.group.name },
        period: r.period,
        totals: mine ? { present: mine.present, absent: mine.absent, review: mine.review, marks: mine.marks, rate: mine.rate } : { marks: 0, rate: null },
        sessions: r.sessions
          .filter((x) => x.group === s.group.name)
          .slice(0, MAX_ROWS)
          .map((x) => ({
            day: x.day,
            subject: x.subject,
            status: !x.rollCall ? 'not marked' : x.present ? 'present' : x.absent ? 'absent' : 'to review',
          })),
      };
    },
  },

  list_groups_and_subjects: {
    description: 'The groups and subjects the teacher can ask about, and the dates of their first and last sessions.',
    parameters: { type: 'object', properties: {} },
    schema: z.object({}),
    async run(user) {
      const where = user.role === 'ADMIN' ? {} : { teacherId: user.id };
      const [groups, subjects, first, last] = await Promise.all([
        visibleGroups(user),
        prisma.session.findMany({ where, distinct: ['subject'], select: { subject: true } }),
        prisma.session.findFirst({ where, orderBy: { startsAt: 'asc' }, select: { startsAt: true } }),
        prisma.session.findFirst({ where, orderBy: { startsAt: 'desc' }, select: { startsAt: true } }),
      ]);
      return {
        groups: groups.map((g) => g.name),
        subjects: subjects.map((s) => s.subject).filter(Boolean),
        firstSession: first?.startsAt ?? null,
        lastSession: last?.startsAt ?? null,
      };
    },
  },

  create_attendance_pdf: {
    description:
      'Prepare a downloadable PDF attendance report for a period (summary, per session, per student). ' +
      'The app shows a download button under your answer; do not write a URL yourself.',
    parameters: { type: 'object', properties: { ...PERIOD_PROPS, ...GROUP_PROP, ...SUBJECT_PROP }, required: ['from', 'to'] },
    schema: z.object({ ...period, group: z.string().optional(), subject: z.string().optional() }),
    async run(user, { from, to, group, subject }, ctx) {
      checkRange(from, to);
      const g = await resolveGroup(user, group);
      const params = new URLSearchParams({ from, to });
      if (g) params.set('groupId', String(g.id));
      if (subject) params.set('subject', subject);
      const label = `Rapport de présence ${from === to ? from : `${from} → ${to}`}${g ? ` · ${g.name}` : ''}${subject ? ` · ${subject}` : ''}`;
      ctx.attachments.push({ type: 'pdf', url: `/api/reports/attendance.pdf?${params}`, label });
      return { ok: true, label, note: 'A download button is shown to the teacher.' };
    },
  },
};

/** Tool list in the OpenAI / DeepSeek "tools" format. */
export const toolDefinitions = Object.entries(tools).map(([name, t]) => ({
  type: 'function',
  function: { name, description: t.description, parameters: t.parameters },
}));

/** Runs one tool call; errors go back to the model as { error } so it can recover. */
export async function runTool(name, rawArgs, ctx) {
  const tool = tools[name];
  if (!tool) return { error: `Unknown tool ${name}` };
  let args;
  try {
    args = tool.schema.parse(rawArgs ? JSON.parse(rawArgs) : {});
  } catch (err) {
    return { error: `Invalid arguments: ${err.issues?.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') ?? err.message}` };
  }
  try {
    return await tool.run(ctx.user, args, ctx);
  } catch (err) {
    if (err instanceof ToolError || (err instanceof HttpError && err.status < 500)) return { error: err.message };
    throw err;
  }
}
