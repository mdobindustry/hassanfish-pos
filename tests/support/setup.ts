import { config } from "dotenv";
// Integration tests use the separate test database from .env.test, never the dev or live one.
config({ path: ".env.test", override: true });
