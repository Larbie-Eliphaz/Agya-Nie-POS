import { pool } from './db.js';

// $1 branch, $2 first day, $3 day after the last, $4 one employee or null for everyone.
const P = `WITH p AS (SELECT $1::uuid AS b, $2::date AS f, $3::date AS t, $4::uuid AS u),
  cost AS (SELECT product_id, sum(quantity * unit_cost) / sum(quantity * unit_bottles) AS c
           FROM purchase_items GROUP BY product_id)`;
const during = (column) => `${column} >= p.f AND ${column} < p.t`;
const inv = `'INV-' || lpad(o.invoice_no::text, 6, '0')`;
const run = async (sql, args) => (await pool.query(`${P} ${sql}`, args)).rows;

// Rows are read as lists, not objects: two unnamed SQL columns would otherwise
// share one name and silently overwrite each other.
const table = (title, columns, sql) => ({
  title,
  columns,
  rows: async (args) => (await pool.query({ text: `${P} ${sql}`, values: args, rowMode: 'array' })).rows,
});

async function profit(args) {
  const [r] = await run(
    `, sold AS (SELECT o.* FROM orders o, p WHERE o.branch_id = p.b AND o.status IN ('released','delivered')
        AND ${during('o.released_at')})
     SELECT (SELECT coalesce(sum(goods_total), 0) FROM sold)::float8 AS sales,
       (SELECT coalesce(sum(i.quantity * i.unit_bottles * coalesce(c.c, 0)), 0) FROM order_items i
         JOIN sold s ON s.id = i.order_id LEFT JOIN cost c ON c.product_id = i.product_id)::float8 AS cogs,
       (SELECT coalesce(-sum(m.quantity * coalesce(c.c, 0)), 0) FROM p, stock_movements m
         LEFT JOIN cost c ON c.product_id = m.product_id
         WHERE m.branch_id = $1 AND m.reason IN ('damaged','expired','count') AND ${during('m.created_at')})::float8 AS losses,
       (SELECT coalesce(sum(e.amount), 0) FROM account_entries e, p WHERE e.branch_id = p.b
         AND e.kind = 'expense' AND e.voided_at IS NULL AND ${during('e.created_at')})::float8 AS expenses,
       (SELECT coalesce(sum(CASE WHEN e.to_account IS NULL THEN -e.amount ELSE e.amount END), 0)
         FROM account_entries e, p WHERE e.branch_id = p.b AND e.kind = 'adjustment' AND e.voided_at IS NULL
         AND ${during('e.created_at')})::float8 AS cash,
       (SELECT count(*) FROM order_items i JOIN sold s ON s.id = i.order_id
         WHERE NOT EXISTS (SELECT 1 FROM cost c WHERE c.product_id = i.product_id))::int AS uncosted`,
    args,
  );
  // Returns: drinks taken back reduce sales; restocked ones also give back their cost.
  const [back] = await run(
    `, done AS (SELECT r.* FROM returns r JOIN orders o ON o.id = r.order_id, p
         WHERE o.branch_id = p.b AND r.status IN ('approved','paid') AND ${during('r.approved_at')})
     SELECT coalesce(sum(goods_value), 0)::float8 AS goods, coalesce(sum(fee), 0)::float8 AS fees,
       (SELECT coalesce(sum(l.units * i.unit_bottles * coalesce(c.c, 0)), 0) FROM done d
         JOIN return_lines l ON l.return_id = d.id JOIN order_items i ON i.id = l.order_item_id
         LEFT JOIN cost c ON c.product_id = i.product_id WHERE d.reason = 'wrong_product')::float8 AS cost
     FROM done`,
    args,
  );
  r.returns = back.goods;
  r.fees = back.fees;
  r.cogs -= back.cost;
  const gross = r.sales - r.returns - r.cogs;
  return { ...r, gross, net: gross + r.fees - r.losses - r.expenses + r.cash };
}

export const reports = {
  sales: table(
    'Sales',
    ['Date', 'Invoice', 'Customer', 'Type', 'Status', 'Goods (GHS)', 'Deposit (GHS)', 'Served by'],
    `SELECT to_char(o.created_at, 'YYYY-MM-DD'), ${inv}, o.customer_name, o.payment_type, o.status,
       o.goods_total::float8, o.deposit_total::float8, u.full_name
     FROM p, orders o LEFT JOIN users u ON u.id = o.created_by
     WHERE o.branch_id = p.b AND NOT o.is_opening AND o.status <> 'cancelled' AND ${during('o.created_at')} ORDER BY o.invoice_no`,
  ),
  payments: table(
    'Payments',
    ['Date', 'Receipt', 'Invoice', 'Paid by', 'Method', 'Account', 'Amount (GHS)', 'Received by'],
    `SELECT to_char(y.confirmed_at, 'YYYY-MM-DD HH24:MI'), 'RCT-' || lpad(y.receipt_no::text, 6, '0'), ${inv},
       y.payer_name, initcap(replace(y.method, '_', ' ')), y.account, y.amount::float8, u.full_name
     FROM p, payments y JOIN orders o ON o.id = y.order_id LEFT JOIN users u ON u.id = y.received_by
     WHERE o.branch_id = p.b AND y.status = 'confirmed' AND y.method <> 'credit_note' AND ${during('y.confirmed_at')} ORDER BY y.confirmed_at`,
  ),
  stock: table(
    'Stock',
    ['Product', 'Received', 'Sold', 'Lost or adjusted', 'In stock now', 'Value at cost (GHS)'],
    `SELECT concat(r.name, ' ', r.size),
       coalesce(sum(m.quantity) FILTER (WHERE m.reason IN ('received','returned') AND ${during('m.created_at')}), 0)::int,
       coalesce(-sum(m.quantity) FILTER (WHERE m.reason = 'sold' AND ${during('m.created_at')}), 0)::int,
       coalesce(sum(m.quantity) FILTER (WHERE m.reason IN ('damaged','expired','count') AND ${during('m.created_at')}), 0)::int,
       coalesce(sum(m.quantity), 0)::int,
       round(coalesce(sum(m.quantity), 0) * coalesce(max(c.c), 0), 2)::float8
     FROM p CROSS JOIN products r LEFT JOIN stock_movements m ON m.product_id = r.id AND m.branch_id = p.b
       LEFT JOIN cost c ON c.product_id = r.id GROUP BY r.id ORDER BY r.name, r.size`,
  ),
  purchases: table(
    'Purchases',
    ['Date', 'Supplier', 'Invoice', 'Method', 'Total (GHS)'],
    `SELECT x.purchase_date::text, s.name, x.invoice_ref, x.payment_method, x.total::float8
     FROM p, purchases x JOIN suppliers s ON s.id = x.supplier_id
     WHERE x.branch_id = p.b AND ${during('x.purchase_date')} ORDER BY x.purchase_date`,
  ),
  expenses: table(
    'Expenses',
    ['Date', 'Description', 'Account', 'Amount (GHS)', 'Recorded by'],
    `SELECT to_char(e.created_at, 'YYYY-MM-DD'), e.description, e.from_account, e.amount::float8, u.full_name
     FROM p, account_entries e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.branch_id = p.b AND e.kind = 'expense' AND e.voided_at IS NULL AND ${during('e.created_at')}
     ORDER BY e.created_at`,
  ),
  debtors: table(
    'Debtors (as of today)',
    ['Customer', 'Phone', 'Owes (GHS)', 'Days overdue'],
    `SELECT c.name, c.phone, sum(d.balance)::float8, max(d.days)::int
     FROM p, open_debts d JOIN customers c ON c.id = d.customer_id
     WHERE d.branch_id = p.b GROUP BY c.id ORDER BY max(d.days) DESC`,
  ),
  employees: table(
    'Employee activity',
    [
      'Employee',
      'Role',
      'Orders',
      'Order value (GHS)',
      'Payments',
      'Received (GHS)',
      'Delivered',
      'Failed',
      'Approvals',
      'Stock changes',
    ],
    `SELECT s.full_name, s.role,
       (SELECT count(*) FROM orders o WHERE o.created_by = s.id AND NOT o.is_opening AND o.status <> 'cancelled' AND ${during('o.created_at')})::int,
       (SELECT coalesce(sum(goods_total), 0) FROM orders o WHERE o.created_by = s.id AND NOT o.is_opening AND o.status <> 'cancelled'
         AND ${during('o.created_at')})::float8,
       (SELECT count(*) FROM payments y WHERE y.received_by = s.id AND y.method <> 'credit_note' AND y.status = 'confirmed' AND ${during('y.confirmed_at')})::int,
       (SELECT coalesce(sum(amount), 0) FROM payments y WHERE y.received_by = s.id AND y.method <> 'credit_note' AND y.status = 'confirmed'
         AND ${during('y.confirmed_at')})::float8,
       (SELECT count(*) FROM deliveries d WHERE d.distributor_id = s.id AND d.status = 'delivered' AND ${during('d.completed_at')})::int,
       (SELECT count(*) FROM deliveries d WHERE d.distributor_id = s.id AND d.status = 'failed' AND ${during('d.completed_at')})::int,
       (SELECT count(*) FROM audit_logs a WHERE a.user_id = s.id AND a.action ~ '^(order_approved|payment_approved|cash_count_approve)'
         AND ${during('a.created_at')})::int,
       (SELECT count(*) FROM stock_movements m WHERE m.user_id = s.id AND m.reason IN ('received','returned','damaged','expired','count')
         AND ${during('m.created_at')})::int
     FROM p, users s WHERE s.branch_id = p.b AND s.role <> 'customer' AND (p.u IS NULL OR s.id = p.u)
     ORDER BY s.full_name`,
  ),
  profit: {
    title: 'Profit and loss',
    columns: ['Line', 'Amount (GHS)'],
    rows: async (args) => {
      const r = await profit(args);
      return [
        ['Sales', r.sales],
        ['Sales returns', -r.returns],
        ['Deposits kept for lost empties', r.fees],
        ['Cost of goods sold', -r.cogs],
        ['Gross profit', r.gross],
        ['Stock losses', -r.losses],
        ['Expenses', -r.expenses],
        ['Cash count differences', r.cash],
        ['Net profit', r.net],
        ['Sold lines with no purchase cost', String(r.uncosted)],
      ].map(([line, value]) => ({
        line,
        value: typeof value === 'number' ? Math.round(value * 100) / 100 : value,
      }));
    },
  },
  trend: {
    title: 'Profit, last 6 months',
    columns: ['Month', 'Sales (GHS)', 'Expenses (GHS)', 'Net profit (GHS)'],
    rows: async ([branch, from, , user]) => {
      const { rows } = await pool.query(
        `SELECT to_char(d, 'Mon YYYY') AS label, d::date::text AS f, (d + interval '1 month')::date::text AS t
         FROM generate_series(date_trunc('month', $1::date) - interval '5 months',
           date_trunc('month', $1::date), interval '1 month') d ORDER BY d`,
        [from],
      );
      const out = [];
      for (const m of rows) {
        const r = await profit([branch, m.f, m.t, user]);
        out.push({
          month: m.label,
          sales: r.sales,
          expenses: r.expenses,
          net: Math.round(r.net * 100) / 100,
        });
      }
      return out;
    },
  },
};
