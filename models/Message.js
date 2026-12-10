import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User", // who sent the message
      required: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User", // who gets the message
      required: function () {
        return !this.groupId; // a group message has no single receiver
      },
    },
    // set when the message belongs to a group conversation
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Group",
    },
    // a line like "Aarav added Sara", written by the server
    system: {
      type: Boolean,
    },
    text: {
      type: String,
      trim: true,
      maxlength: 10000,
    },
    image: {
        type: String,
    },
    // photos, videos, voice notes and documents sent with the message
    attachments: [
      {
        _id: false,
        type: { type: String, enum: ["image", "video", "audio", "file"], required: true },
        url: { type: String, required: true },
        name: String,
        size: Number, // bytes
        duration: Number, // seconds, for video and audio
        width: Number,
        height: Number,
        waveform: { type: [Number], default: undefined }, // loudness over time of a voice note, 0 to 100
        publicId: String, // where the file lives in storage, needed to delete it
        resourceType: String,
      },
    ],
    // a voice or video call between the two, written by the server when it ends. senderId is the caller
    call: {
      type: new mongoose.Schema(
        {
          kind: { type: String, enum: ["audio", "video"], required: true },
          status: { type: String, enum: ["completed", "missed", "declined"], required: true },
          duration: Number, // seconds talked, for a completed call
        },
        { _id: false }
      ),
    },
    seen: {
        type: Boolean, default: false
    },
    // the message this one answers
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    // sent on from another conversation
    forwarded: {
      type: Boolean,
    },
    // at most one emoji per person
    reactions: [
      {
        _id: false,
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        emoji: { type: String, required: true },
      },
    ],
    editedAt: {
      type: Date,
    },
    // set when the sender deletes it for everyone, text and image are wiped then
    deletedAt: {
      type: Date,
    },
  },
  { timestamps: true } // adds createdAt, updatedAt
);

// loading one conversation, newest first
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
// loading one group conversation, newest first
messageSchema.index({ groupId: 1, createdAt: -1 });
// adding up the calls of a month, only messages that are calls are in this index
messageSchema.index({ "call.status": 1, createdAt: -1 }, { partialFilterExpression: { "call.status": { $exists: true } } });
// "does another message still use this file", asked when a message with files is deleted
messageSchema.index({ "attachments.publicId": 1 }, { sparse: true });
// counting unseen messages per sender
messageSchema.index({ receiverId: 1, seen: 1, senderId: 1 });

const Message = mongoose.model("Message", messageSchema);

export default Message;
