const db = require('../db');
const { getAppToken } = require('./graphMail');

function entraSyncConfigured() {
  return Boolean(process.env.AZURE_TENANT_ID && process.env.AZURE_CLIENT_ID && process.env.AZURE_CLIENT_SECRET);
}

// Only employees on the company's own domain are pulled in — guests,
// vendors, and service/shared mailboxes in the tenant are never synced.
function syncDomain() {
  return (process.env.EMPLOYEE_EMAIL_DOMAIN || '').trim().toLowerCase();
}

function emailOf(u) {
  return (u.mail || u.userPrincipalName || '').trim().toLowerCase();
}

async function fetchAllEntraUsers(token) {
  const users = [];
  let url =
    'https://graph.microsoft.com/v1.0/users?$select=id,displayName,mail,userPrincipalName,jobTitle,accountEnabled,userType,assignedLicenses,onPremisesSyncEnabled' +
    '&$expand=manager($select=displayName,mail,userPrincipalName)' +
    `&$filter=${encodeURIComponent("userType eq 'Member'")}` +
    '&$top=999';

  while (url) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Graph /users responded ${res.status}: ${body}`);
    }
    const page = await res.json();
    users.push(...(page.value || []));
    url = page['@odata.nextLink'] || null;
  }
  return users;
}

// Pulls Name / Job Title / Status / Line Manager from Entra ID into the
// employees table, matched (and from then on pinned) by Entra's object id.
// Fields the app itself owns — Business Unit, Job Family, Project, Location,
// onboard/last date, note — are never touched here; IT keeps curating those
// by hand. A disabled account is marked Inactive. One removed from Entra
// entirely is also marked Inactive first, then deleted once nothing is
// assigned to them any more (see below) — history is kept either way.
//
// Name is written here too (as Entra has it, e.g. "Last, First (VSOL)") —
// safe to overwrite because asset assignment is matched by assigned_employee_id,
// not by this string; any already-assigned asset's display copy of the name
// is cascaded to match right below.
async function syncEmployeesFromEntra() {
  if (!entraSyncConfigured()) return { skipped: 'Azure app credentials are not configured' };

  const domain = syncDomain();
  if (!domain) return { skipped: 'EMPLOYEE_EMAIL_DOMAIN is not configured' };

  const token = await getAppToken();
  const entraUsers = await fetchAllEntraUsers(token);

  let created = 0;
  let updated = 0;
  let skippedOtherDomain = 0;
  let skippedNotEmployee = 0;
  const seenEntraIds = [];

  for (const u of entraUsers) {
    const account = emailOf(u);
    if (!account || !account.endsWith(`@${domain}`)) {
      skippedOtherDomain++;
      continue;
    }
    // Shared mailboxes, department aliases and resource accounts (e.g.
    // "VSOL Admin", "VSOL Compliance") are also userType=Member, so they pass
    // the domain filter — but a real employee here is always either synced in
    // from on-prem AD (hybrid identity) or, failing that, has an M365 license
    // seat; a shared mailbox is neither. Checked as OR, not license alone —
    // onPremisesSyncEnabled stays true for a freshly onboarded real employee
    // even before their license gets assigned, so that case isn't misread as
    // a mailbox (cost one real employee their record the first time this ran).
    if (!u.onPremisesSyncEnabled && !u.assignedLicenses?.length) {
      skippedNotEmployee++;
      continue;
    }
    seenEntraIds.push(u.id);

    const localPart = account.split('@')[0];
    const existing =
      (await db('employees').where({ entra_object_id: u.id }).first()) ||
      (await db('employees')
        .whereRaw('lower(account) = ?', [account])
        .orWhereRaw('lower(account) = ?', [localPart])
        .first());

    const manager = u.manager || null;
    const name = u.displayName || account;
    const payload = {
      entra_object_id: u.id,
      entra_synced_at: db.fn.now(),
      name,
      job_title: u.jobTitle || null,
      status: u.accountEnabled ? 'Active' : 'Inactive',
      line_manager: manager?.displayName || null,
      line_manager_domain: (manager?.mail || manager?.userPrincipalName || '').toLowerCase() || null,
    };

    if (existing) {
      await db('employees').where({ id: existing.id }).update(payload);
      if (existing.name !== name) {
        await db('assets').where({ assigned_employee_id: existing.id }).update({ employee_name: name });
      }
      updated++;
    } else {
      await db('employees').insert({ ...payload, account });
      created++;
    }
  }

  // Previously-linked employees no longer returned at all — removed from
  // Entra, not just disabled. Mark Inactive first (in case they still have
  // assets assigned — IT needs to see that and retrieve before anything is
  // deleted). Only once an employee has zero assets currently assigned to
  // them is their record actually deleted; this re-checks every run, so
  // someone who still had gear last time gets deleted automatically on the
  // first sync after it's been retrieved. Assignment history is untouched —
  // it keeps the employee_name/employee_account text regardless, only the
  // employee_ref_id link on it goes null (FK ON DELETE SET NULL).
  const goneIds = seenEntraIds.length ? seenEntraIds : [''];

  const markedInactive = await db('employees')
    .whereNotNull('entra_object_id')
    .whereNotIn('entra_object_id', goneIds)
    .andWhereNot({ status: 'Inactive' })
    .update({ status: 'Inactive' });

  const deleted = await db('employees')
    .whereNotNull('entra_object_id')
    .whereNotIn('entra_object_id', goneIds)
    .whereNotExists(function () {
      this.select(1).from('assets').whereRaw('assets.assigned_employee_id = employees.id');
    })
    .del();

  return { created, updated, markedInactive, deleted, skippedOtherDomain, skippedNotEmployee, total: entraUsers.length };
}

module.exports = { entraSyncConfigured, syncEmployeesFromEntra };
