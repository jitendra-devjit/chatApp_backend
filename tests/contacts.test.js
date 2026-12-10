import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, waitForEvent } from "./helpers.js";

let ctx;
before(async () => {
  ctx = await startTestServer();
});
after(() => ctx.stop());

const invite = async (user) => (await ctx.api("GET", "/api/contacts/invite", { token: user.token })).body.code;
const accept = (user, code) => ctx.api("POST", "/api/contacts/accept", { token: user.token, body: { code } });
const people = async (user) => (await ctx.api("GET", "/api/messages/users", { token: user.token })).body.users;

describe("a new user", () => {
  test("sees nobody", async () => {
    await ctx.createUser();
    const stranger = await ctx.createUser({ isolated: true });
    assert.deepEqual(await people(stranger), []);
  });

  test("is not in the list of others either", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    assert.deepEqual(await people(a), []);
    assert.deepEqual(await people(b), []);
  });
});

describe("invite link", () => {
  test("has a stable code that only the owner can read, and the profile never carries it", async () => {
    const a = await ctx.createUser({ isolated: true });
    const first = await invite(a);
    assert.ok(first.length >= 10);
    assert.equal(await invite(a), first);
    const check = await ctx.api("GET", "/api/auth/check", { token: a.token });
    assert.equal(check.body.user.inviteCode, undefined);
    assert.equal(check.body.user.contacts, undefined);
    assert.equal((await ctx.api("GET", "/api/contacts/invite")).status, 401);
  });

  test("shows who invited, without a login, and nothing private", async () => {
    const a = await ctx.createUser({ isolated: true });
    const res = await ctx.api("GET", `/api/contacts/invite/${await invite(a)}`);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.inviter).sort(), ["fullName", "profilePic"]);
    assert.equal((await ctx.api("GET", "/api/contacts/invite/doesnotexist1")).status, 404);
  });

  test("accepting connects both people, and they are told", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const socketA = await ctx.connectSocket({ token: a.token });
    const told = waitForEvent(socketA, "contactAdded");

    const res = await accept(b, await invite(a));
    assert.equal(res.status, 200);
    assert.equal(res.body.alreadyConnected, false);
    assert.equal((await told).user._id, b.id);

    assert.deepEqual((await people(a)).map((user) => user._id), [b.id]);
    assert.deepEqual((await people(b)).map((user) => user._id), [a.id]);
  });

  test("accepting twice changes nothing", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const code = await invite(a);
    await accept(b, code);
    assert.equal((await accept(b, code)).body.alreadyConnected, true);
    assert.equal((await people(a)).length, 1);
  });

  test("your own link, a wrong code and a code that is not text are refused", async () => {
    const a = await ctx.createUser({ isolated: true });
    assert.equal((await accept(a, await invite(a))).status, 400);
    assert.equal((await accept(a, "nope-nope-nope")).status, 404);
    assert.equal((await accept(a, { $ne: null })).status, 400);
  });

  test("a new code makes the old link useless", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const old = await invite(a);
    const fresh = (await ctx.api("POST", "/api/contacts/invite/reset", { token: a.token })).body.code;
    assert.notEqual(fresh, old);
    assert.equal((await accept(b, old)).status, 404);
    assert.equal((await accept(b, fresh)).status, 200);
  });

  test("removing a contact hides the chat for both", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    await accept(b, await invite(a));
    await ctx.api("POST", `/api/messages/send/${b.id}`, { token: a.token, body: { text: "hi" } });

    assert.equal((await ctx.api("DELETE", `/api/contacts/${a.id}`, { token: b.token })).status, 200);
    const list = await ctx.api("GET", "/api/messages/users", { token: a.token });
    assert.deepEqual(list.body.users, []);
    assert.deepEqual(list.body.lastMessages, {});
    assert.deepEqual(await people(b), []);
  });
});

describe("people who are not contacts", () => {
  test("cannot be messaged", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const res = await ctx.api("POST", `/api/messages/send/${b.id}`, { token: a.token, body: { text: "hi" } });
    assert.equal(res.status, 403);
  });

  test("cannot be added to a group", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const c = await ctx.createUser({ isolated: true });
    await accept(b, await invite(a));
    const res = await ctx.api("POST", "/api/groups", { token: a.token, body: { name: "Team", memberIds: [b.id, c.id] } });
    assert.equal(res.status, 403);
    const ok = await ctx.api("POST", "/api/groups", { token: a.token, body: { name: "Team", memberIds: [b.id] } });
    assert.equal(ok.status, 201);
    assert.equal((await ctx.api("POST", `/api/groups/${ok.body.group._id}/members`, { token: a.token, body: { userIds: [c.id] } })).status, 403);
  });

  test("cannot be forwarded to", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const c = await ctx.createUser({ isolated: true });
    await accept(b, await invite(a));
    const sent = await ctx.api("POST", `/api/messages/send/${b.id}`, { token: a.token, body: { text: "secret" } });
    const res = await ctx.api("POST", `/api/messages/${sent.body.newMessage._id}/forward`, { token: a.token, body: { userIds: [c.id] } });
    assert.equal(res.status, 404);
  });

  test("cannot be called", async () => {
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    const [socketA] = await Promise.all([ctx.connectSocket({ token: a.token }), ctx.connectSocket({ token: b.token })]);
    const ack = await new Promise((resolve) => socketA.emit("call:start", { to: b.id, kind: "audio" }, resolve));
    assert.equal(ack.ok, false);
    assert.equal(ack.reason, "not_contact");
  });
});

describe("existing conversations", () => {
  test("become contacts once, and a removed contact stays removed", async () => {
    const { backfillContacts } = await import("../lib/migrate.js");
    const mongoose = (await import("mongoose")).default;
    const a = await ctx.createUser({ isolated: true });
    const b = await ctx.createUser({ isolated: true });
    await ctx.Message.create({ senderId: a.id, receiverId: b.id, text: "old message" });

    await mongoose.connection.collection("meta").deleteMany({});
    assert.ok((await backfillContacts()) >= 1);
    assert.deepEqual((await people(a)).map((user) => user._id), [b.id]);

    await ctx.api("DELETE", `/api/contacts/${b.id}`, { token: a.token });
    assert.equal(await backfillContacts(), 0);
    assert.deepEqual(await people(a), []);
  });
});
