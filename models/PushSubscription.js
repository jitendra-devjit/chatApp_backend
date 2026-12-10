import mongoose from "mongoose";

// One browser (or installed app) that agreed to get notifications. A user can have several
const pushSubscriptionSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        endpoint: { type: String, required: true, unique: true },
        keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
        },
    },
    { timestamps: true }
);

export default mongoose.model("PushSubscription", pushSubscriptionSchema);
