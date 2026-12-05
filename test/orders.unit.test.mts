// Unit tests for the Orders Lambdas, with DynamoDB faked. No AWS needed.
// Run: pnpm test:orders
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

process.env.AWS_REGION = "us-east-1";
process.env.TABLE_NAME = "ws-Orders";
process.env.IDEMPOTENCY_TABLE_NAME = "ws-Idempotency";
process.env.AWS_LAMBDA_FUNCTION_NAME = "ws-orders-create";
process.env.POWERTOOLS_LOG_LEVEL = "SILENT";
process.env.POWERTOOLS_METRICS_DISABLED = "true";

const { handler: create } = await import("../src/orders/create.ts");
const { handler: get } = await import("../src/orders/get.ts");
const { handler: list } = await import("../src/orders/list.ts");
const { handler: edit } = await import("../src/orders/edit.ts");
const { handler: cancel } = await import("../src/orders/cancel.ts");

const refused = (Item?: object) =>
  Object.assign(new Error("refused"), { name: "ConditionalCheckFailedException", Item });

// The Orders table
const orders = new Map<string, any>();
const ordersDb = mock.method(DynamoDBDocumentClient.prototype as any, "send", async (cmd: any) => {
  const { Item, Key, ExpressionAttributeValues: values } = cmd.input;
  const id = (k: any) => `${k.userId}/${k.orderId}`;
  switch (cmd.constructor.name) {
    case "PutCommand":
      if (orders.has(id(Item))) throw refused();
      orders.set(id(Item), Item);
      return {};
    case "GetCommand": return { Item: orders.get(id(Key)) };
    case "QueryCommand": return { Items: [...orders.values()].filter((o) => o.userId === values[":userId"]) };
    default: throw new Error(`Unexpected command ${cmd.constructor.name}`);
  }
});

// The idempotency table, used by Powertools
const seen = new Map<string, any>();
mock.method(DynamoDBClient.prototype as any, "send", async (cmd: any) => {
  const { Item, Key, ExpressionAttributeNames: names, ExpressionAttributeValues: values } = cmd.input;
  switch (cmd.constructor.name) {
    case "PutItemCommand":
      if (seen.has(Item.id.S)) throw refused(seen.get(Item.id.S));
      seen.set(Item.id.S, Item);
      return {};
    case "UpdateItemCommand": {
      const record = seen.get(Key.id.S);
      // "SET #data = :data, ..." : copy each :value onto the attribute that #name stands for
      for (const name of Object.keys(names)) record[names[name]] = values[name.replace("#", ":")];
      return {};
    }
    case "DeleteItemCommand": seen.delete(Key.id.S); return {};
    case "GetItemCommand": return { Item: seen.get(Key.id.S) };
    default: throw new Error(`Unexpected command ${cmd.constructor.name}`);
  }
});

beforeEach(() => { orders.clear(); seen.clear(); });

const context = { awsRequestId: "r1", getRemainingTimeInMillis: () => 3000 } as any;
const call = async (handler: any, { user = "user-1", orderId, body }: any = {}) => {
  const res = await handler({
    requestContext: { authorizer: { claims: { sub: user } } },
    pathParameters: orderId ? { orderId } : null,
    body: typeof body === "string" ? body : JSON.stringify(body),
  }, context);
  return { status: res.statusCode, body: JSON.parse(res.body) };
};

const order = { orderId: "o1", restaurantId: 1, orderItems: [{ id: 1, name: "Spaghetti", price: 9.99, quantity: 1 }], totalAmount: 9.99 };

test("a new order is PLACED and can be read and listed", async () => {
  const created = await call(create, { body: order });
  assert.equal(created.status, 200);
  assert.equal(created.body.status, "PLACED");
  assert.deepEqual((await call(get, { orderId: "o1" })).body, created.body);
  assert.deepEqual((await call(list)).body, { orders: [created.body] });
});

test("sending the same order three times creates it once and returns the same answer", async () => {
  const first = await call(create, { body: order });
  assert.deepEqual(await call(create, { body: order }), first);
  assert.deepEqual(await call(create, { body: order }), first);
  assert.equal((await call(list)).body.orders.length, 1);
});

test("another user reusing the same order id gets their own order", async () => {
  await call(create, { body: order });
  const other = await call(create, { user: "user-2", body: { ...order, totalAmount: 5 } });
  assert.equal(other.body.userId, "user-2");
  assert.equal(other.body.totalAmount, 5);
});

test("an existing order is never overwritten, even after the idempotency record expires", async () => {
  await call(create, { body: order });
  seen.clear();
  assert.equal((await call(create, { body: { ...order, totalAmount: 1 } })).status, 409);
  assert.equal((await call(get, { orderId: "o1" })).body.totalAmount, 9.99);
});

test("an order with missing details or invalid JSON returns 400", async () => {
  assert.equal((await call(create, { body: { orderId: "o1" } })).status, 400);
  assert.equal((await call(create, { body: "{oops" })).status, 400);
  assert.equal((await call(edit, { orderId: "o1", body: {} })).status, 400);
});

test("a user cannot read someone else's order", async () => {
  await call(create, { body: order });
  assert.equal((await call(get, { user: "user-2", orderId: "o1" })).status, 404);
  assert.deepEqual((await call(list, { user: "user-2" })).body, { orders: [] });
});

test("editing or canceling returns 400 when DynamoDB refuses the change", async () => {
  ordersDb.mock.mockImplementationOnce(async () => { throw refused(); });
  assert.equal((await call(edit, { orderId: "o1", body: order })).status, 400);
  ordersDb.mock.mockImplementationOnce(async () => { throw refused(); });
  assert.equal((await call(cancel, { orderId: "o1" })).status, 400);
});
