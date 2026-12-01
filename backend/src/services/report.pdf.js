// Attendance report as an A4 PDF (pdfkit, built-in Helvetica: Latin text only).
import PDFDocument from 'pdfkit';
import { formatDateTimeFr, formatYmdFr } from '../lib/dates.js';

const ACCENT = '#0369a1';
const MUTED = '#64748b';
const LOW_RATE = 75; // rates below this are shown in red

const fmtRate = (rate) => (rate == null ? '—' : `${String(rate).replace('.', ',')} %`);

function hhmm(date, timeZone) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Draws a simple table that continues on new pages (header repeated). */
function table(doc, columns, rows, { rateColumn } = {}) {
  const x0 = doc.page.margins.left;
  const width = columns.reduce((s, c) => s + c.width, 0);
  const rowH = 18;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 24;
  let y = doc.y;

  const cell = (text, x, c) =>
    doc.text(String(text ?? ''), x + 4, y + 5, { width: c.width - 8, height: rowH - 6, align: c.align ?? 'left', lineBreak: false, ellipsis: true });

  const header = () => {
    doc.rect(x0, y, width, rowH).fill(ACCENT);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
    let x = x0;
    for (const c of columns) {
      cell(c.label, x, c);
      x += c.width;
    }
    y += rowH;
    doc.font('Helvetica').fontSize(8.5);
  };

  if (y + rowH * 2 > bottom()) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  header();
  rows.forEach((row, i) => {
    if (y + rowH > bottom()) {
      doc.addPage();
      y = doc.page.margins.top;
      header();
    }
    if (i % 2) doc.rect(x0, y, width, rowH).fill('#f1f5f9');
    let x = x0;
    columns.forEach((c, j) => {
      const low = j === rateColumn && row.rate != null && row.rate < LOW_RATE;
      doc.fillColor(low ? '#b91c1c' : '#0f172a');
      cell(row.cells[j], x, c);
      x += c.width;
    });
    y += rowH;
  });
  if (!rows.length) {
    doc.fillColor(MUTED).text('Aucune donnée.', x0 + 4, y + 5);
    y += rowH;
  }
  doc.x = x0;
  doc.y = y + 14;
}

function sectionTitle(doc, text) {
  doc.moveDown(0.3).font('Helvetica-Bold').fontSize(12).fillColor(ACCENT).text(text, doc.page.margins.left);
  doc.moveDown(0.4);
}

/**
 * @param report  attendanceReport(...) result
 * @param meta    { teacherName, groupName?, subject?, timeZone, generatedAt }
 * @param out     writable stream (e.g. the HTTP response)
 */
export function writeAttendancePdf(report, meta, out) {
  const { timeZone } = meta;
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: { Title: `Rapport de présence ${report.period.from} - ${report.period.to}`, Author: 'El Ghayeb' },
  });
  doc.pipe(out);
  const left = doc.page.margins.left;

  // Header
  doc.font('Helvetica-Bold').fontSize(18).fillColor(ACCENT).text('El Ghayeb — Rapport de présence', left);
  const period =
    report.period.from === report.period.to
      ? `le ${formatYmdFr(report.period.from)}`
      : `du ${formatYmdFr(report.period.from)} au ${formatYmdFr(report.period.to)}`;
  doc.moveDown(0.3).font('Helvetica').fontSize(10.5).fillColor('#0f172a').text(`Période : ${period}`);
  const filters = [meta.groupName && `Groupe : ${meta.groupName}`, meta.subject && `Matière : ${meta.subject}`].filter(Boolean);
  if (filters.length) doc.text(filters.join('   ·   '));
  doc.fillColor(MUTED).fontSize(9).text(`Enseignant : ${meta.teacherName}   ·   Généré le ${formatDateTimeFr(meta.generatedAt, timeZone)}`);
  doc.moveDown(0.8);

  // Summary
  const t = report.totals;
  const boxY = doc.y;
  doc.rect(left, boxY, 515, 58).fill('#e0f2fe');
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(22).text(fmtRate(t.rate), left + 14, boxY + 12, { width: 120 });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text('taux de présence', left + 14, boxY + 38, { width: 120 });
  doc
    .fillColor('#0f172a')
    .fontSize(10)
    .text(
      `Séances : ${t.sessions} (dont ${t.sessionsWithRollCall} avec appel)\n` +
        `Présents : ${t.present}    Absents : ${t.absent}    À vérifier : ${t.review}`,
      left + 150,
      boxY + 15,
      { width: 350, lineGap: 4 },
    );
  doc.x = left;
  doc.y = boxY + 58 + 16;
  doc.fontSize(8).fillColor(MUTED).text('Taux = présents / (présents + absents + à vérifier). Les séances sans appel ne comptent pas.', left);
  doc.moveDown(0.6);

  // Per group (only useful with several groups)
  if (report.groups.length > 1) {
    sectionTitle(doc, 'Par groupe');
    table(
      doc,
      [
        { label: 'Groupe', width: 175 },
        { label: 'Séances', width: 60, align: 'right' },
        { label: 'Présents', width: 65, align: 'right' },
        { label: 'Absents', width: 65, align: 'right' },
        { label: 'À vérifier', width: 70, align: 'right' },
        { label: 'Taux', width: 70, align: 'right' },
      ],
      report.groups.map((g) => ({ rate: g.rate, cells: [g.name, g.sessions, g.present, g.absent, g.review, fmtRate(g.rate)] })),
      { rateColumn: 5 },
    );
  }

  // Per session
  sectionTitle(doc, 'Par séance');
  table(
    doc,
    [
      { label: 'Date', width: 62 },
      { label: 'Horaire', width: 64 },
      { label: 'Matière', width: 112 },
      { label: 'Groupe', width: 70 },
      { label: 'Salle', width: 45 },
      { label: 'P', width: 32, align: 'right' },
      { label: 'A', width: 32, align: 'right' },
      { label: '?', width: 32, align: 'right' },
      { label: 'Taux', width: 56, align: 'right' },
    ],
    report.sessions.map((s) => ({
      rate: s.rate,
      cells: [
        formatYmdFr(s.day),
        `${hhmm(s.startsAt, timeZone)}–${hhmm(s.endsAt, timeZone)}`,
        s.subject ?? '—',
        s.group,
        s.room,
        s.rollCall ? s.present : '',
        s.rollCall ? s.absent : '',
        s.rollCall ? s.review : '',
        s.rollCall ? fmtRate(s.rate) : 'pas d’appel',
      ],
    })),
    { rateColumn: 8 },
  );

  // Per student
  sectionTitle(doc, 'Par étudiant');
  table(
    doc,
    [
      { label: 'Matricule', width: 75 },
      { label: 'Nom', width: 170 },
      { label: 'Groupe', width: 80 },
      { label: 'Présent', width: 45, align: 'right' },
      { label: 'Absent', width: 45, align: 'right' },
      { label: '?', width: 40, align: 'right' },
      { label: 'Taux', width: 60, align: 'right' },
    ],
    report.students.map((s) => ({
      rate: s.rate,
      cells: [s.matricule, s.name, s.group, s.present, s.absent, s.review, fmtRate(s.rate)],
    })),
    { rateColumn: 6 },
  );

  // Page numbers
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing in the margin must not add a page
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`El Ghayeb · page ${i + 1}/${range.count}`, left, doc.page.height - 28, { width: 515, align: 'center' });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
}
