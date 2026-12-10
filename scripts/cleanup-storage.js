// Finds files in Cloudinary that no message, profile or group shows any more (left over from failed
// sends, old tests, replaced pictures). By default it only LISTS them and deletes nothing.
//   npm run cleanup:storage              list
//   npm run cleanup:storage -- --delete  delete what was listed
// Files younger than one hour are never touched: they may belong to a message that is being sent.
import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../lib/db.js";

const MB = 1024 * 1024;
const MIN_AGE_MS = 60 * 60 * 1000;
const shouldDelete = process.argv.includes("--delete");

await connectDB();
const { default: cloudinary } = await import("../lib/cloudinary.js");
const { default: Message } = await import("../models/Message.js");
const { default: User } = await import("../models/User.js");
const { default: Group } = await import("../models/Group.js");

// everything the app still points at: stored ids, and the addresses of pictures
const publicIds = new Set();
const addresses = [];
for await (const message of Message.find({ $or: [{ "attachments.0": { $exists: true } }, { image: { $exists: true } }] }).select("attachments image").lean()) {
  for (const attachment of message.attachments || []) {
    if (attachment.publicId) publicIds.add(attachment.publicId);
    if (attachment.url) addresses.push(attachment.url);
  }
  if (message.image) addresses.push(message.image);
}
for (const user of await User.find({ profilePic: { $ne: "" } }).select("profilePic").lean()) addresses.push(user.profilePic);
for (const group of await Group.find({ avatar: { $ne: "" } }).select("avatar").lean()) addresses.push(group.avatar);
const addressText = addresses.join("\n");

const isUsed = (asset) => publicIds.has(asset.public_id) || addressText.includes(`/${asset.public_id}`);

const orphans = [];
let total = 0;
for (const resourceType of ["image", "video", "raw"]) {
  let cursor;
  do {
    const page = await cloudinary.api.resources({ resource_type: resourceType, type: "upload", prefix: "chat-app/", max_results: 500, next_cursor: cursor });
    for (const asset of page.resources) {
      total += 1;
      const old = Date.now() - new Date(asset.created_at).getTime() > MIN_AGE_MS;
      if (old && !isUsed(asset)) orphans.push({ ...asset, resource_type: resourceType });
    }
    cursor = page.next_cursor;
  } while (cursor);
}

const bytes = orphans.reduce((sum, asset) => sum + (asset.bytes || 0), 0);
console.log(`\n${total} files in Cloudinary, ${orphans.length} of them are not used by anything (${(bytes / MB).toFixed(1)} MB)`);
for (const asset of orphans.slice(0, 40)) {
  console.log(`  ${asset.resource_type.padEnd(5)} ${((asset.bytes || 0) / MB).toFixed(2).padStart(7)} MB  ${asset.created_at.slice(0, 10)}  ${asset.public_id}`);
}
if (orphans.length > 40) console.log(`  ... and ${orphans.length - 40} more`);

if (!shouldDelete) {
  console.log("\nNothing was deleted. Run with  -- --delete  to remove these.\n");
} else {
  for (const asset of orphans) await cloudinary.uploader.destroy(asset.public_id, { resource_type: asset.resource_type, invalidate: true });
  console.log(`\nDeleted ${orphans.length} files.\n`);
}
await mongoose.disconnect();
