afterAll(async () => {
  try {
    const pool = require('../src/config/db');
    await pool.end();
  } catch {
    // ignore teardown failures
  }
});
