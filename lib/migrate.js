import mongoose from "mongoose";
import Message from "../models/Message.js";
import User from "../models/User.js";

// Before invites existed everybody saw everybody. People who already talked to each other
// keep their chats: they become contacts. Runs once, a marker in the database remembers it,
// so a contact removed later does not come back.
export const backfillContacts = async () => {
    const meta = mongoose.connection.collection("meta");
    if (await meta.findOne({ _id: "contacts-backfill" })) return 0;

    const pairs = await Message.aggregate([
        { $match: { groupId: null, receiverId: { $ne: null } } },
        { $group: { _id: { a: "$senderId", b: "$receiverId" } } },
    ]);
    const operations = pairs.flatMap(({ _id: { a, b } }) => [
        { updateOne: { filter: { _id: a }, update: { $addToSet: { contacts: b } } } },
        { updateOne: { filter: { _id: b }, update: { $addToSet: { contacts: a } } } },
    ]);
    if (operations.length > 0) await User.bulkWrite(operations, { timestamps: false });

    await meta.insertOne({ _id: "contacts-backfill", doneAt: new Date() });
    return pairs.length;
};
