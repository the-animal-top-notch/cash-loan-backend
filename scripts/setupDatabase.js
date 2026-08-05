require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function run() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true,
  });

  const schema = fs.readFileSync(path.join(__dirname, '../database/schema.sql'), 'utf8');
  await connection.query(schema);
  console.log('Schema applied');

  const migrationsDir = path.join(__dirname, '../database/migrations');
  if (fs.existsSync(migrationsDir)) {
    const files = fs.readdirSync(migrationsDir).sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      try {
        await connection.query(sql);
        console.log(`Migration applied: ${file}`);
      } catch (error) {
        if (error.code === 'ER_DUP_FIELDNAME') {
          console.log(`Migration skipped (already applied): ${file}`);
        } else {
          throw error;
        }
      }
    }
  }

  await connection.end();
  console.log('Database ready');
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
