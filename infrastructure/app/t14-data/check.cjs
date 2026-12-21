// Chỉ chạy trên máy app. Tuyệt đối không ghi URL hoặc lỗi chứa mật khẩu vào log.
const { MongoClient } = require("mongoose").mongo;
const { createClient } = require("redis");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const timeout = setTimeout(() => process.exit(2), 25000);
let step = "validate T14 endpoints";

async function check() {
  const [mongo, redis] = fs.readFileSync(0, "utf8").trim().split("\n");
  assert(/^MONGO_URI=mongodb:\/\/t14:[a-f0-9]{64}@172\.31\.35\.211:27018\/datn_t14\?authSource=datn_t14&replicaSet=rs0&directConnection=true$/.test(mongo));
  assert(/^REDIS_URL=redis:\/\/default:[a-f0-9]{64}@172\.31\.35\.211:6380$/.test(redis));
  const opts = { serverSelectionTimeoutMS: 5000 };
  const mongoUrl = mongo.slice("MONGO_URI=".length);
  const redisUrl = redis.slice("REDIS_URL=".length);
  const key = "t14:" + randomUUID();
  step = "anonymous MongoDB access";
  const guest = await MongoClient.connect(mongoUrl.replace(/t14:[a-f0-9]+@/, ""), opts);
  await assert.rejects(guest.db().collection("probe").findOne({ _id: key }), e => e.code === 13);
  await guest.close();
  step = "MongoDB rs0 transaction";
  const client = await MongoClient.connect(mongoUrl, opts);
  const hello = await client.db().command({ hello: 1 });
  assert(hello.isWritablePrimary && hello.setName === "rs0");
  const probe = client.db().collection("probe");
  await client.withSession(async session => {
    await session.withTransaction(async () => {
      await probe.insertOne({ _id: key }, { session });
      assert(await probe.findOne({ _id: key }, { session }));
      assert.equal((await probe.deleteOne({ _id: key }, { session })).deletedCount, 1);
    });
  });
  await client.close();
  console.log("MongoDB: anonymous read denied, rs0 primary, transaction OK");

  step = "anonymous Redis access";
  async function openRedis(url) {
    const conn = createClient({ url, socket: { reconnectStrategy: false, connectTimeout: 4000 } });
    conn.on("error", () => {});
    await conn.connect();
    return conn;
  }
  const guestRedis = await openRedis(redisUrl.replace(/default:[a-f0-9]+@/, ""));
  await assert.rejects(guestRedis.ping(), /NOAUTH/);
  await guestRedis.quit();
  step = "Redis shared state and pub/sub";
  const pub = await openRedis(redisUrl);
  const sub = await openRedis(redisUrl);
  await pub.set(key, "ok", { EX: 30 });
  assert.equal(await sub.get(key), "ok");
  await pub.del(key);
  let received;
  const message = new Promise(resolve => { received = resolve; });
  await sub.subscribe(key, received);
  assert.equal(await pub.publish(key, "ok"), 1);
  assert.equal(await message, "ok");
  await sub.unsubscribe(key);
  await Promise.all([pub.quit(), sub.quit()]);
  console.log("Redis: anonymous PING denied, shared key and pub/sub OK");
}

check().then(() => clearTimeout(timeout)).catch(e => {
  console.error("T14 failed:", step, e.name, Number.isInteger(e.code) ? e.code : "");
  process.exit(1);
});
