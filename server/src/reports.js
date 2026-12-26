import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { audit, requireAuth, requireRole } from './auth.js';
import { pool } from './db.js';
import { reports } from './report-data.js';

const lengths = { day: '1 day', week: '1 week', month: '1 month', quarter: '3 months', year: '1 year' };

export const reportRoutes = Router();
reportRoutes.use(requireAuth, requireRole('admin', 'accounts', 'sales', 'distributor'));

reportRoutes.get('/:type', async (req, res) => {
  const user = res.locals.user;
  const query = z
    .object({
      period: z.enum(Object.keys(lengths)),
      date: z.iso.date(),
      format: z.enum(['json', 'xlsx', 'pdf']).default('json'),
    })
    .safeParse(req.query);
  const { type } = req.params;
  if (!query.success || !Object.hasOwn(reports, type))
    return void res.status(400).json({ error: 'Choose a report, period and date.' });
  // Sales and delivery staff may only see their own activity.
  const staffOnly = ['sales', 'distributor'].includes(user.role);
  if (staffOnly && type !== 'employees')
    return void res.status(403).json({ error: 'You do not have access.' });
  if (user.role === 'accounts' && type === 'stock')
    return void res.status(403).json({ error: 'You do not have access.' });
  const own = !['admin', 'super_admin'].includes(user.role);

  const { period, date, format } = query.data;
  const {
    rows: [range],
  } = await pool.query(
    `SELECT date_trunc($1, $2::date)::date::text AS f, (date_trunc($1, $2::date) + $3::interval)::date::text AS t,
       (SELECT branch_id FROM users WHERE id = $4) AS b`,
    [period, date, lengths[period], user.id],
  );
  const report = reports[type];
  const rows = (await report.rows([range.b, range.f, range.t, own ? user.id : null])).map((r) =>
    Object.values(r),
  );
  const title = `Agya nie: ${report.title}`;
  const subtitle = `${period} starting ${range.f}`;
  if (format === 'json') return void res.json({ title, subtitle, columns: report.columns, rows });

  await audit(req, user.id, `report_export:${type}:${format}:${range.f}`);
  res.attachment(`${type}-${period}-${range.f}.${format}`);
  if (format === 'xlsx') {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(report.title.slice(0, 31).replace(/[*?:\\/[\]]/g, ''));
    sheet.addRows([[title], [subtitle], [], report.columns, ...rows]);
    sheet.getRow(1).font = { bold: true, size: 14 };
    sheet.getRow(4).font = { bold: true };
    report.columns.forEach((name, i) => {
      if (name.includes('GHS')) sheet.getColumn(i + 1).numFmt = '#,##0.00';
    });
    sheet.columns.forEach((column) => (column.width = 18));
    await book.xlsx.write(res);
    return void res.end();
  }
  const pdf = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  pdf.pipe(res);
  pdf.fontSize(14).text(title).fontSize(10).text(subtitle).moveDown();
  pdf.fontSize(8).table({
    data: [
      report.columns,
      ...rows.map((r) =>
        r.map((v, i) =>
          typeof v === 'number' && report.columns[i].includes('GHS') ? v.toFixed(2) : String(v ?? ''),
        ),
      ),
    ],
  });
  pdf.end();
});
