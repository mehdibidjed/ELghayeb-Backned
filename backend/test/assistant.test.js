import './helpers.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayRangeInclusive, startOfDay, todayYmd, toYmd, tzOffsetMinutes } from '../src/lib/dates.js';
import { checkRange, ratePct } from '../src/services/report.service.js';
import { runTool, toolDefinitions } from '../src/assistant/tools.js';

test('Algiers days start at 23:00 UTC the day before', () => {
  assert.equal(tzOffsetMinutes(new Date('2026-12-01T12:00:00Z'), 'Africa/Algiers'), 60);
  assert.equal(startOfDay('2026-12-01', 'Africa/Algiers').toISOString(), '2026-11-30T23:00:00.000Z');
  const { start, end } = dayRangeInclusive('2026-11-23', '2026-11-29', 'Africa/Algiers');
  assert.equal(start.toISOString(), '2026-11-22T23:00:00.000Z');
  assert.equal(end.toISOString(), '2026-11-29T23:00:00.000Z');
});

test('local day of an instant near midnight', () => {
  // 23:30 UTC on Nov 30 is already Dec 1 in Algiers.
  assert.equal(toYmd(new Date('2026-11-30T23:30:00Z'), 'Africa/Algiers'), '2026-12-01');
  assert.equal(todayYmd('Africa/Algiers', new Date('2026-11-30T23:30:00Z')), '2026-12-01');
});

test('DST zones: Paris winter vs summer midnight', () => {
  assert.equal(startOfDay('2026-01-15', 'Europe/Paris').toISOString(), '2026-01-14T23:00:00.000Z');
  assert.equal(startOfDay('2026-07-15', 'Europe/Paris').toISOString(), '2026-07-14T22:00:00.000Z');
});

test('addDays crosses months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('rate is present / all marks, one decimal, null without marks', () => {
  assert.equal(ratePct(2, 3), 66.7);
  assert.equal(ratePct(0, 0), null);
  assert.equal(ratePct(5, 5), 100);
});

test('period validation', () => {
  assert.doesNotThrow(() => checkRange('2026-12-01', '2026-12-01'));
  assert.throws(() => checkRange('2026-12-02', '2026-12-01'), /on or before/);
  assert.throws(() => checkRange('2026-12-01', '2028-12-01'), /too long/);
  assert.throws(() => checkRange('01/12/2026', '2026-12-01'), /YYYY-MM-DD/);
});

test('tools are exposed in the OpenAI function format', () => {
  const names = toolDefinitions.map((t) => t.function.name);
  assert.deepEqual(names.sort(), [
    'create_attendance_pdf',
    'get_attendance_stats',
    'get_student_attendance',
    'list_groups_and_subjects',
    'rank_students',
  ]);
  for (const t of toolDefinitions) assert.equal(t.function.parameters.type, 'object');
});

test('bad tool calls come back as errors for the model, not exceptions', async () => {
  const ctx = { user: { id: 1, role: 'TEACHER' }, attachments: [] };
  assert.match((await runTool('drop_database', '{}', ctx)).error, /Unknown tool/);
  assert.match((await runTool('get_attendance_stats', '{"from":"hier","to":"2026-12-01"}', ctx)).error, /Invalid arguments/);
  assert.match((await runTool('get_attendance_stats', 'not json', ctx)).error, /Invalid arguments/);
  // Range checked before any database access.
  assert.match((await runTool('create_attendance_pdf', '{"from":"2026-12-05","to":"2026-12-01"}', ctx)).error, /on or before/);
  assert.equal(ctx.attachments.length, 0);
});
