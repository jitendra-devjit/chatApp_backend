import { CONTACT_FIELDS, connect, disconnect, ensureInviteCode, newInviteCode } from "../lib/contacts.js";
import { HttpError } from "../lib/httpError.js";
import { pushToUsers } from "../lib/push.js";
import { emitToUser } from "../lib/socket.js";
import { requireObjectId, requireString } from "../lib/validate.js";
import User from "../models/User.js";

// The people I am connected with live on the user (`contacts`). Nobody shows up in anybody's list
// until one of them shared an invite link and the other accepted it.

// only what other people may know
const pick = ({ _id, fullName, profilePic, bio, createdAt, lastSeen }) => ({ _id, fullName, profilePic, bio, createdAt, lastSeen });

const findInviter = async (rawCode) => {
    const code = requireString(rawCode, "Invite code", { min: 6, max: 40 });
    const inviter = await User.findOne({ inviteCode: code }).select(CONTACT_FIELDS);
    if (!inviter) throw new HttpError(404, "This invite link is not valid any more");
    return inviter;
};

// my invite code, made on first use
export const getMyInvite = async (req, res) => {
    res.json({ success: true, code: await ensureInviteCode(req.user) });
};

// a new code: links shared before stop working
export const resetMyInvite = async (req, res) => {
    const user = await User.findByIdAndUpdate(req.user._id, { inviteCode: newInviteCode() }, { new: true });
    res.json({ success: true, code: user.inviteCode });
};

// who an invite link belongs to. Public: the page shows it before the visitor has an account
export const previewInvite = async (req, res) => {
    const inviter = await findInviter(req.params.code);
    res.json({ success: true, inviter: { fullName: inviter.fullName, profilePic: inviter.profilePic } });
};

// accept an invite: both people see each other from now on
export const acceptInvite = async (req, res) => {
    const me = req.user;
    const inviter = await findInviter(req.body?.code);
    if (inviter._id.equals(me._id)) throw new HttpError(400, "This is your own invite link");

    const alreadyConnected = me.contacts.some((id) => id.equals(inviter._id));
    if (!alreadyConnected) {
        await connect(me._id, inviter._id);
        emitToUser(inviter._id, "contactAdded", { user: pick(me) });
        emitToUser(me._id, "contactAdded", { user: inviter });
        pushToUsers([inviter._id], {
            kind: "contact",
            title: me.fullName,
            body: "accepted your invite. Say hello 👋",
            icon: me.profilePic || undefined,
            tag: `contact-${me._id}`,
            chatId: String(me._id),
        });
    }
    res.json({ success: true, user: inviter, alreadyConnected });
};

// stop being connected. The old messages stay, the chat just goes away from both lists
export const removeContact = async (req, res) => {
    const otherId = requireObjectId(req.params.id, "user id");
    await disconnect(req.user._id, otherId);
    emitToUser(otherId, "contactRemoved", { userId: req.user._id });
    emitToUser(req.user._id, "contactRemoved", { userId: otherId });
    res.json({ success: true });
};
