import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { SCHEMA_SQL } from "../db/schema.js";

async function main() {
  const pool = createPool(loadConfig().DATABASE_URL);
  await pool.query(SCHEMA_SQL);
  await pool.end();
  console.log("Schema ready.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
