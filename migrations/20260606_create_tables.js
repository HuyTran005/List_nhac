exports.up = function(knex) {
  return knex.schema
    .createTable('USER', table => {
      table.uuid('id').primary();
      table.string('full_name').notNullable();
      table.string('email').notNullable().unique();
      table.string('password_hash').notNullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());
    })
    .createTable('PLAYLIST', table => {
      table.uuid('id').primary();
      table.uuid('user_id').references('id').inTable('USER').onDelete('CASCADE');
      table.string('name').notNullable();
      table.text('description');
      table.boolean('is_public').defaultTo(false);
      table.timestamp('created_at').defaultTo(knex.fn.now());
    })
    .createTable('SONG', table => {
      table.uuid('id').primary();
      table.string('title').notNullable();
      table.string('artist').notNullable();
      table.integer('duration_seconds').notNullable();
      table.string('genre').notNullable();
      table.text('audio_url').notNullable();
      table.timestamp('created_at').defaultTo(knex.fn.now());
    })
    .createTable('PLAYLIST_SONG', table => {
      table.uuid('playlist_id').references('id').inTable('PLAYLIST').onDelete('CASCADE');
      table.uuid('song_id').references('id').inTable('SONG').onDelete('CASCADE');
      table.integer('order_number').notNullable();
      table.primary(['playlist_id', 'song_id']);
    });
};

exports.down = function(knex) {
  return knex.schema
    .dropTableIfExists('PLAYLIST_SONG')
    .dropTableIfExists('SONG')
    .dropTableIfExists('PLAYLIST')
    .dropTableIfExists('USER');
};
