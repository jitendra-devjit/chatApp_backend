import * as webpush from "web-push";
import PushSubscription from "../models/PushSubscription.js";
import User from "../models/User.js";

// Notifications that arrive even when Adda is closed (Web Push). They need a VAPID key pair:
//   node -e "const w=require('web-push');console.log(w.generateVAPIDKeys())"
// in VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. Without them everything here does nothing.

const MAX_BODY_CHARS = 140;
// a push the phone could not take now (switched off, no network) is kept this long
const TTL_SECONDS = 24 * 60 * 60;

let configured = null;

const configure = () => {
    if (configured !== null) return configured;
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    configured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
    if (configured) {
        webpush.setVapidDetails(VAPID_SUBJECT || process.env.CLIENT_URL?.split(",")[0]?.trim() || "mailto:admin@example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    }
    return configured;
};

export const isPushConfigured = () => configure();
export const getPublicKey = () => (configure() ? process.env.VAPID_PUBLIC_KEY : null);

// tests replace the sender, nothing real is ever pushed from them
let send = (subscription, payload, options) => webpush.sendNotification(subscription, payload, options);
export const setPushSender = (sender) => {
    send = sender;
    configured = true;
};

const shorten = (text) => (text.length > MAX_BODY_CHARS ? `${text.slice(0, MAX_BODY_CHARS - 1)}…` : text);

// Sends one notification to every device of every user in `userIds`. Never throws and is not awaited
// by the request that caused it: a slow push service must not slow a message down.
// payload: { title, body, icon?, tag, chatId?, kind: "message" | "call" | "contact" }
export const pushToUsers = (userIds, payload) => {
    if (!configure() || userIds.length === 0) return;
    deliver(userIds, payload).catch((error) => console.error("push:", error.message));
};

const deliver = async (userIds, payload) => {
    const subscriptions = await PushSubscription.find({ user: { $in: userIds } });
    const body = JSON.stringify({ ...payload, body: shorten(payload.body || "") });
    await Promise.all(
        subscriptions.map(async (subscription) => {
            try {
                await send(
                    { endpoint: subscription.endpoint, keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } },
                    body,
                    { TTL: payload.kind === "call" ? 30 : TTL_SECONDS, urgency: payload.kind === "call" ? "high" : "normal" }
                );
            } catch (error) {
                // the user removed the permission or uninstalled the app: that address is dead for good
                if (error.statusCode === 404 || error.statusCode === 410) await subscription.deleteOne();
                else console.error("push:", error.statusCode || error.message);
            }
        })
    );
};

// The people of `recipientIds` who have not muted this chat
export const unmutedRecipients = async (recipientIds, chatId) => {
    if (recipientIds.length === 0) return [];
    const users = await User.find({ _id: { $in: recipientIds }, mutedChats: { $ne: chatId } }).select("_id");
    return users.map((user) => user._id);
};

const ATTACHMENT_LABELS = { image: "📷 Photo", video: "🎥 Video", audio: "🎤 Voice message", file: "📄 File" };

// what the notification says for a message
export const describeForPush = (message) => {
    if (message.text) return message.text;
    const first = message.attachments?.[0];
    if (first) return first.type === "file" && first.name ? `📄 ${first.name}` : ATTACHMENT_LABELS[first.type] || "Sent a file";
    return message.image ? ATTACHMENT_LABELS.image : "New message";
};

// Tells the people of a chat about a new message, except the ones who muted it.
// `chatId` is the chat as the receiver sees it: the sender for a person, the group for a group
export const notifyNewMessage = async ({ sender, message, recipientIds, groupName, chatId }) => {
    if (!configure()) return;
    const targets = await unmutedRecipients(recipientIds, chatId);
    const firstName = sender.fullName.split(" ")[0];
    pushToUsers(targets, {
        kind: "message",
        title: groupName ? `${firstName} in ${groupName}` : sender.fullName,
        body: describeForPush(message),
        icon: sender.profilePic || undefined,
        tag: String(chatId),
        chatId: String(chatId),
    });
};
