exports.up = async function (knex) {
  await knex.schema.alterTable('employees', (t) => {
    t.string('entra_object_id').unique();
    t.timestamp('entra_synced_at');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('employees', (t) => {
    t.dropColumn('entra_object_id');
    t.dropColumn('entra_synced_at');
  });
};
