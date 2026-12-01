import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { notFound } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { validate } from '../middlewares/validate.js';
import { writeAttendancePdf } from '../services/report.pdf.js';
import { attendanceReport, visibleGroups } from '../services/report.service.js';
import { optionalId } from './schemas.js';

const router = Router();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// GET /api/reports/attendance.pdf?from=YYYY-MM-DD&to=YYYY-MM-DD[&groupId=][&subject=]
// Teacher: own sessions only; admin: all.
router.get(
  '/attendance.pdf',
  validate({ query: z.object({ from: day, to: day, groupId: optionalId, subject: z.string().trim().max(120).optional() }) }),
  async (req, res) => {
    const { from, to, groupId, subject } = req.valid.query;
    let groupName;
    if (groupId) {
      const group = (await visibleGroups(req.user)).find((g) => g.id === groupId);
      if (!group) throw notFound('Group not found');
      groupName = group.name;
    }
    const report = await attendanceReport(req.user, { from, to, groupId, subject });
    const teacher = await prisma.teacher.findUnique({ where: { id: req.user.id }, select: { name: true } });

    const filename = `presence_${from}${from === to ? '' : `_${to}`}${groupName ? `_${groupName}` : ''}.pdf`.replace(/[^\w.-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    writeAttendancePdf(
      report,
      { teacherName: teacher?.name ?? req.user.name, groupName, subject, timeZone: env.APP_TIMEZONE, generatedAt: new Date() },
      res,
    );
  },
);

export default router;
