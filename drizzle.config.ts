import { defineConfig } from "drizzle-kit";
import { loadConfig } from "./src/config.js";

const config = loadConfig();

export default defineConfig({
  schema: "./src/data/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database: config.database.database,
  },
});
