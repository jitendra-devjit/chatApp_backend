import { randomBytes } from "crypto";
import { HttpError } from "./httpError.js";
import User from "../models/User.js";

// What other people may see of a contact
export const CONTACT_FIELDS = "fullName profilePic bio createdAt lastSeen";

export const newInviteCode = () => randomBytes(9).toString("base64url");

// The code of this user's invite link, made the first time it is asked for
export const ensureInviteCode = async (user) => {
    if (user.inviteCode) return user.inviteCode;
    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            const updated = await User.findOneAndUpdate(
                { _id: user._id, inviteCode: { $exists: false } },
                { inviteCode: newInviteCode() },
                { new: true }
            );
            // a second request got there first
            return updated?.inviteCode || (await User.findById(user._id).select("inviteCode")).inviteCode;
        } catch (error) {
            if (error.code !== 11000) throw error; // the random code was taken already, try another
        }
    }
    throw new HttpError(500, "Could not create your invite link");
};

export const areContacts = (userId, otherId) => User.exists({ _id: userId, contacts: otherId });

// Throws unless `otherId` is somebody the user accepted or invited
export const requireContact = async (userId, otherId, message = "You can only message people you are connected with") => {
    if (!(await areContacts(userId, otherId))) throw new HttpError(403, message);
};

// Makes two people contacts of each other
export const connect = async (userA, userB) => {
    await Promise.all([
        User.updateOne({ _id: userA }, { $addToSet: { contacts: userB } }, { timestamps: false }),
        User.updateOne({ _id: userB }, { $addToSet: { contacts: userA } }, { timestamps: false }),
    ]);
};

export const disconnect = async (userA, userB) => {
    await Promise.all([
        User.updateOne({ _id: userA }, { $pull: { contacts: userB } }, { timestamps: false }),
        User.updateOne({ _id: userB }, { $pull: { contacts: userA } }, { timestamps: false }),
    ]);
};
