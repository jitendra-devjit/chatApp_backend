import "dotenv/config";
import { assertEnv } from "./lib/config.js";
import { connectDB } from "./lib/db.js";
import { backfillContacts } from "./lib/migrate.js";

try {
  assertEnv();
  await connectDB();
  const migrated = await backfillContacts();
  if (migrated > 0) console.log(`Contacts: ${migrated} existing conversations kept`);
} catch (err) {
  console.error("Startup failed:", err.message);
  process.exit(1);
}

// loaded after dotenv so the app reads the final environment
const { server } = await import("./app.js");

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log("Server is running on PORT:", PORT));
