import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestServer } from "./helpers.js";

process.env.VAPID_PUBLIC_KEY = "test-public-key";

let ctx;
let push;
const sent = [];

before(async () => {
  ctx = await startTestServer();
  push = await import("../lib/push.js");
  push.setPushSender(async (subscription, payload) => {
    if (subscription.endpoint.includes("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
  });
});
after(() => ctx.stop());

const subscribe = (user, endpoint) =>
  ctx.api("POST", "/api/push/subscribe", { token: user.token, body: { endpoint, keys: { p256dh: "p".repeat(20), auth: "a".repeat(16) } } });
const send = (from, to, text) => ctx.api("POST", `/api/messages/send/${to.id}`, { token: from.token, body: { text } });
// pushes are sent in the background, give them a moment
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("push subscriptions", () => {
  test("the public key is handed out, and needs a login", async () => {
    const user = await ctx.createUser();
    assert.equal((await ctx.api("GET", "/api/push/key", { token: user.token })).body.key, "test-public-key");
    assert.equal((await ctx.api("GET", "/api/push/key")).status, 401);
  });

  test("a subscription needs a https endpoint and both keys", async () => {
    const user = await ctx.createUser();
    assert.equal((await subscribe(user, "http://insecure.example/abc")).status, 400);
    const noKeys = await ctx.api("POST", "/api/push/subscribe", { token: user.token, body: { endpoint: "https://push.example/x1" } });
    assert.equal(noKeys.status, 400);
    assert.equal((await subscribe(user, "https://push.example/fine")).status, 201);
  });

  test("an address moves to whoever subscribed last, and only its owner can remove it", async () => {
    const [a, b] = [await ctx.createUser(), await ctx.createUser()];
    const endpoint = "https://push.example/shared-phone";
    await subscribe(a, endpoint);
    await subscribe(b, endpoint);
    sent.length = 0;
    await send(b, a, "for a");
    await send(a, b, "for b");
    await settle();
    assert.deepEqual(sent.map((item) => item.payload.body), ["for b"]);

    await ctx.api("POST", "/api/push/unsubscribe", { token: a.token, body: { endpoint } });
    sent.length = 0;
    await send(a, b, "still there");
    await settle();
    assert.equal(sent.length, 1);

    await ctx.api("POST", "/api/push/unsubscribe", { token: b.token, body: { endpoint } });
    sent.length = 0;
    await send(a, b, "gone");
    await settle();
    assert.equal(sent.length, 0);
  });
});

describe("notifications for messages", () => {
  test("the receiver is notified, the sender is not", async () => {
    const [a, b] = [await ctx.createUser(), await ctx.createUser()];
    await subscribe(a, "https://push.example/a-phone");
    await subscribe(b, "https://push.example/b-phone");
    sent.length = 0;
    await send(a, b, "hello there");
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].endpoint, "https://push.example/b-phone");
    assert.equal(sent[0].payload.title, a.fullName);
    assert.equal(sent[0].payload.body, "hello there");
    assert.equal(sent[0].payload.chatId, a.id);
  });

  test("a muted chat is silent", async () => {
    const [a, b] = [await ctx.createUser(), await ctx.createUser()];
    await subscribe(b, "https://push.example/muting");
    await ctx.api("PUT", "/api/auth/chat-prefs", { token: b.token, body: { chatId: a.id, muted: true } });
    sent.length = 0;
    await send(a, b, "psst");
    await settle();
    assert.equal(sent.length, 0);
  });

  test("a file is described, a long text is shortened", async () => {
    const [a, b] = [await ctx.createUser(), await ctx.createUser()];
    await subscribe(b, "https://push.example/long");
    sent.length = 0;
    await send(a, b, "x".repeat(900));
    await settle();
    assert.ok(sent[0].payload.body.length <= 140);
    assert.equal(push.describeForPush({ attachments: [{ type: "audio" }] }), "🎤 Voice message");
    assert.equal(push.describeForPush({ attachments: [{ type: "file", name: "cv.pdf" }] }), "📄 cv.pdf");
  });

  test("a group message reaches the other members and names the group", async () => {
    const [a, b, c] = [await ctx.createUser(), await ctx.createUser(), await ctx.createUser()];
    await subscribe(a, "https://push.example/g-a");
    await subscribe(b, "https://push.example/g-b");
    await subscribe(c, "https://push.example/g-c");
    const group = (await ctx.api("POST", "/api/groups", { token: a.token, body: { name: "Weekend", memberIds: [b.id, c.id] } })).body.group;
    await ctx.api("PUT", "/api/auth/chat-prefs", { token: c.token, body: { chatId: group._id, muted: true } });
    sent.length = 0;
    await ctx.api("POST", `/api/groups/${group._id}/messages`, { token: a.token, body: { text: "trek?" } });
    await settle();
    assert.deepEqual(sent.map((item) => item.endpoint), ["https://push.example/g-b"]);
    assert.equal(sent[0].payload.title, `${a.fullName.split(" ")[0]} in Weekend`);
    assert.equal(sent[0].payload.chatId, group._id);
  });

  test("an address the push service reports as gone is forgotten", async () => {
    const [a, b] = [await ctx.createUser(), await ctx.createUser()];
    await subscribe(b, "https://push.example/gone-forever");
    await send(a, b, "one");
    await settle();
    const PushSubscription = (await import("../models/PushSubscription.js")).default;
    assert.equal(await PushSubscription.countDocuments({ endpoint: "https://push.example/gone-forever" }), 0);
  });
});
