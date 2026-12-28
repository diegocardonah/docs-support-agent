import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { migrate } from "../db/setup.js";

async function main() {
  const pool = createPool(loadConfig().DATABASE_URL);
  await migrate(pool);
  await pool.end();
  console.log("Schema ready.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
