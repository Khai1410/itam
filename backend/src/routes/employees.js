const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { entraSyncConfigured, syncEmployeesFromEntra } = require('../lib/entraSync');

const router = express.Router();

const WRITABLE_FIELDS = [
  'account', 'name', 'job_title', 'business_unit', 'job_family', 'project',
  'line_manager', 'line_manager_domain', 'onboard_date', 'last_date', 'status',
  'location', 'note',
];

function pickWritable(body) {
  const out = {};
  for (const key of WRITABLE_FIELDS) {
    if (key in body) out[key] = body[key] === '' ? null : body[key];
  }
  const domain = process.env.EMPLOYEE_EMAIL_DOMAIN;
  if (out.account && domain && !out.account.includes('@')) {
    out.account = `${out.account}@${domain}`;
  }
  return out;
}

router.get('/', requireAuth, async (req, res) => {
  const { q } = req.query;
  let query = db('employees').orderBy('name');
  if (q) {
    query = query.where((builder) => {
      builder.whereILike('name', `%${q}%`).orWhereILike('account', `%${q}%`);
    });
  }
  const employees = await query;
  res.json(employees);
});

router.post('/', requireAuth, requireAdmin, async (req, res) => {
  const payload = pickWritable(req.body || {});
  if (!payload.name) return res.status(400).json({ error: 'name is required' });

  if (payload.account) {
    const existing = await db('employees').where({ account: payload.account }).first();
    if (existing) return res.status(409).json({ error: 'Account already exists' });
  }
  if (!payload.status) payload.status = 'Active';

  const [employee] = await db('employees').insert(payload).returning('*');
  res.status(201).json(employee);
});

router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const payload = pickWritable(req.body || {});
  const [employee] = await db('employees').where({ id: req.params.id }).update(payload).returning('*');
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  // Assets keep their own copy of the employee's name for display/search —
  // the real link is assigned_employee_id, so renaming someone here is safe;
  // just keep that display copy in sync on their already-assigned devices.
  if ('name' in payload) {
    await db('assets').where({ assigned_employee_id: employee.id }).update({ employee_name: employee.name });
  }

  res.json(employee);
});

router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const deleted = await db('employees').where({ id: req.params.id }).del();
  if (!deleted) return res.status(404).json({ error: 'Employee not found' });
  res.status(204).end();
});

router.post('/bulk-delete', requireAuth, requireAdmin, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  if (!ids.length) return res.status(400).json({ error: 'ids array is required' });

  const deleted = await db('employees').whereIn('id', ids).del();
  res.json({ deleted });
});

router.post('/sync', requireAuth, requireAdmin, async (req, res) => {
  if (!entraSyncConfigured()) {
    return res.status(400).json({ error: 'Azure app credentials are not configured' });
  }
  try {
    const result = await syncEmployeesFromEntra();
    res.json(result);
  } catch (err) {
    console.error('Entra ID employee sync failed:', err);
    res.status(502).json({ error: err.message || 'Entra ID sync failed' });
  }
});

// Self-service for SSO sign-ins: the logged-in account's own employee record +
// their own assigned assets, nothing else — matched by username (SSO users'
// username is their email) against employees.account. Declared before
// "/:id/assets" so "me" doesn't get swallowed by the :id param.
router.get('/me/assets', requireAuth, async (req, res) => {
  const employee = await db('employees')
    .whereRaw('lower(account) = lower(?)', [req.user.username])
    .first();
  if (!employee) return res.status(404).json({ error: 'No employee record is linked to this account' });

  // assigned_employee_id is the real, rename-proof link; employee_name/employee_id
  // are kept as a fallback for any asset that predates the backfill.
  const assets = await db('assets')
    .where({ assigned_employee_id: employee.id })
    .orWhere({ employee_name: employee.name })
    .orWhere({ employee_id: employee.account })
    .orderBy('device_name');

  res.json({ employee, assets });
});

router.get('/:id/assets', requireAuth, async (req, res) => {
  const employee = await db('employees').where({ id: req.params.id }).first();
  if (!employee) return res.status(404).json({ error: 'Employee not found' });

  const assets = await db('assets')
    .where({ assigned_employee_id: employee.id })
    .orWhere({ employee_name: employee.name })
    .orWhere({ employee_id: employee.account })
    .orderBy('device_name');

  const history = await db('asset_assignment_history as h')
    .join('assets as a', 'a.id', 'h.asset_id')
    .where((builder) => {
      builder.where('h.employee_ref_id', employee.id).orWhere('h.employee_name', employee.name);
      if (employee.account) builder.orWhere('h.employee_account', employee.account);
    })
    .select(
      'h.id',
      'h.assigned_at',
      'h.unassigned_at',
      'h.handled_by',
      'a.id as asset_id',
      'a.device_name',
      'a.label',
      'a.description',
      'a.serial_number',
      'a.condition'
    )
    .orderBy('h.assigned_at', 'desc');

  res.json({ employee, assets, history });
});

module.exports = router;
