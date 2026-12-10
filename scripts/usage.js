// Shows how much of the free plans is used, so a group of testers cannot run into a limit unseen.
// Reads the real database and the real Cloudinary account from .env, changes nothing.
// Run with: npm run usage
import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../lib/db.js";

const MB = 1024 * 1024;
const GB = 1024 * MB;
const fmt = (bytes) => (bytes >= GB ? `${(bytes / GB).toFixed(2)} GB` : `${(bytes / MB).toFixed(1)} MB`);
const bar = (used, limit) => {
  const share = Math.min(used / limit, 1);
  const filled = Math.round(share * 20);
  return `[${"#".repeat(filled)}${"-".repeat(20 - filled)}] ${(used / limit * 100).toFixed(1)}%${used / limit >= 0.8 ? "  <-- close to the limit" : ""}`;
};
const line = (label, text) => console.log(`  ${label.padEnd(26)} ${text}`);

await connectDB();
const { default: User } = await import("../models/User.js");
const { default: Message } = await import("../models/Message.js");
const { default: Group } = await import("../models/Group.js");
const { default: PushSubscription } = await import("../models/PushSubscription.js");
const { getCallUsage, maxCallMinutes } = await import("../lib/calls.js");

console.log("\nPeople and messages");
const [users, messages, groups, devices] = await Promise.all([
  User.countDocuments(), Message.countDocuments(), Group.countDocuments(), PushSubscription.countDocuments(),
]);
line("people", users);
line("groups", groups);
line("messages", messages);
line("devices with notifications", devices);

console.log("\nFiles sent in chats (what Cloudinary stores)");
const files = await Message.aggregate([
  { $unwind: "$attachments" },
  { $group: { _id: "$attachments.type", count: { $sum: 1 }, bytes: { $sum: "$attachments.size" } } },
]);
let fileBytes = 0;
for (const { _id, count, bytes } of files) {
  fileBytes += bytes || 0;
  line(_id, `${count} files, ${fmt(bytes || 0)}`);
}
line("total", fmt(fileBytes));

console.log("\nCalls this month (the relay allowance, see lib/calls.js)");
const usage = await getCallUsage();
line("hours talked", `${usage.hours.toFixed(1)} of ${usage.limit} hours`);
line("", bar(usage.hours, usage.limit));
line("longest single call", `${maxCallMinutes()} minutes`);

console.log("\nDatabase (MongoDB Atlas free plan holds 512 MB)");
const stats = await mongoose.connection.db.stats();
line("data + indexes", fmt(stats.dataSize + stats.indexSize));
line("", bar(stats.storageSize + stats.indexSize, 512 * MB));

console.log("\nCloudinary");
try {
  const { default: cloudinary } = await import("../lib/cloudinary.js");
  const cloud = await cloudinary.api.usage();
  line("plan", cloud.plan);
  const { credits } = cloud;
  if (credits) {
    line("credits this month", `${credits.usage} of ${credits.limit ?? "?"}  (${credits.used_percent ?? "?"}% used)`);
    if (credits.limit) line("", bar(credits.usage, credits.limit));
  }
  line("storage", fmt(cloud.storage?.usage || 0));
  line("bandwidth this month", fmt(cloud.bandwidth?.usage || 0));
  line("transformations", cloud.transformations?.usage ?? "?");
  console.log("  (one credit is 1000 transformations, or 1 GB of storage, or 1 GB of bandwidth)");
} catch (error) {
  console.log(`  could not read Cloudinary: ${error.message}`);
}

console.log("\nRender (free plan) and the relay for calls are not readable from here. Look at the Render dashboard (Metrics) and your ExpressTURN account page.\n");
await mongoose.disconnect();
