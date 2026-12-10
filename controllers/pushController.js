import { HttpError } from "../lib/httpError.js";
import { getPublicKey } from "../lib/push.js";
import { requireString } from "../lib/validate.js";
import PushSubscription from "../models/PushSubscription.js";

const MAX_DEVICES_PER_USER = 10;

// the key a browser needs to subscribe. 404 when this server cannot push, so the app hides the switch
export const getKey = (req, res) => {
    const key = getPublicKey();
    if (!key) throw new HttpError(404, "Notifications are not set up on this server");
    res.json({ success: true, key });
};

// A browser subscribed. The same address under another account moves to this one:
// somebody who logs in on a shared phone gets their own notifications, not the last person's
export const subscribe = async (req, res) => {
    const body = req.body || {};
    const endpoint = requireString(body.endpoint, "Endpoint", { min: 10, max: 1000 });
    if (!/^https:\/\//.test(endpoint)) throw new HttpError(400, "Invalid endpoint");
    const p256dh = requireString(body.keys?.p256dh, "Key", { min: 10, max: 200 });
    const auth = requireString(body.keys?.auth, "Key", { min: 10, max: 100 });

    await PushSubscription.findOneAndUpdate(
        { endpoint },
        { user: req.user._id, keys: { p256dh, auth } },
        { upsert: true, setDefaultsOnInsert: true }
    );

    // an old device that never came back makes room for the newest ones
    const mine = await PushSubscription.find({ user: req.user._id }).sort({ updatedAt: -1 }).select("_id");
    if (mine.length > MAX_DEVICES_PER_USER) {
        await PushSubscription.deleteMany({ _id: { $in: mine.slice(MAX_DEVICES_PER_USER).map((item) => item._id) } });
    }
    res.status(201).json({ success: true });
};

// this device does not want notifications (any more). Only my own subscriptions can be removed
export const unsubscribe = async (req, res) => {
    const endpoint = requireString(req.body?.endpoint, "Endpoint", { min: 10, max: 1000 });
    await PushSubscription.deleteOne({ endpoint, user: req.user._id });
    res.json({ success: true });
};
