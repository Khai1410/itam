// Assets have always been linked to employees by matching the free-text
// `employee_name` string, not a real foreign key — so renaming an employee
// (by hand, or via the Entra ID sync) silently orphaned every asset assigned
// to them. This adds a real id-based link and backfills it from the current
// name matches, so assignment survives a name change from here on.
exports.up = async function (knex) {
  await knex.schema.alterTable('assets', (t) => {
    t.integer('assigned_employee_id').references('id').inTable('employees').onDelete('SET NULL');
    t.index(['assigned_employee_id']);
  });
  await knex.schema.alterTable('asset_assignment_history', (t) => {
    t.integer('employee_ref_id').references('id').inTable('employees').onDelete('SET NULL');
  });

  await knex.raw(`
    update assets a
    set assigned_employee_id = e.id
    from employees e
    where a.employee_name = e.name and a.employee_name is not null
  `);
  await knex.raw(`
    update asset_assignment_history h
    set employee_ref_id = e.id
    from employees e
    where h.employee_name = e.name and h.employee_name is not null
  `);
};

exports.down = async function (knex) {
  await knex.schema.alterTable('assets', (t) => {
    t.dropColumn('assigned_employee_id');
  });
  await knex.schema.alterTable('asset_assignment_history', (t) => {
    t.dropColumn('employee_ref_id');
  });
};
