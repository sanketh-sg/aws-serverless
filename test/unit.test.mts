// Unit tests: call the handlers directly, with DynamoDB and Cognito faked. No AWS needed.
// Run: node --test test/unit.test.mts
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { CognitoJwtVerifier } from "aws-jwt-verify";

// The handlers read these when they are imported, so set them first.
process.env.AWS_REGION = "us-east-1";
process.env.USERS_TABLE = "ws-Users";
process.env.USER_POOL_ID = "us-east-1_test12345";
process.env.APPLICATION_CLIENT_ID = "testclient";
process.env.ADMIN_GROUP_NAME = "apiAdmins";

const { handler: users } = await import("../src/users.ts");
const { handler: authorizer } = await import("../src/authorizer.ts");

// ---------- Users Lambda ----------

const table = new Map<string, any>(); // stands in for the DynamoDB table
const fakeDynamo = async (cmd: any) => {
  const { Item, Key } = cmd.input;
  switch (cmd.constructor.name) {
    case "PutCommand": table.set(Item.userid, Item); return {};
    case "GetCommand": return { Item: table.get(Key.userid) };
    case "DeleteCommand": table.delete(Key.userid); return {};
    case "ScanCommand": return { Items: [...table.values()] };
    default: throw new Error(`Unexpected command ${cmd.constructor.name}`);
  }
};
const send = mock.method(DynamoDBDocumentClient.prototype as any, "send", fakeDynamo);
beforeEach(() => table.clear());

// Builds the event API Gateway would send
const call = async (httpMethod: string, userid?: string, body?: string) => {
  const res = await users({
    httpMethod,
    resource: userid ? "/users/{userid}" : "/users",
    pathParameters: userid ? { userid } : null,
    body: body ?? null,
  } as any);
  return { status: res.statusCode, body: JSON.parse(res.body) };
};

test("should be able to create a user", async () => {
  const res = await call("POST", undefined, '{"name":"John Smith"}');
  assert.equal(res.status, 200);
  assert.equal(res.body.name, "John Smith");
  assert.ok(res.body.userid);
  assert.ok(res.body.timestamp);
});

test("should be able to get a user", async () => {
  table.set("u1", { userid: "u1", name: "John Smith" });
  assert.deepEqual(await call("GET", "u1"), { status: 200, body: { userid: "u1", name: "John Smith" } });
});

test("should get a 404 when user does not exist", async () => {
  assert.equal((await call("GET", "nobody")).status, 404);
});

test("should be able to get all users", async () => {
  table.set("u1", { userid: "u1", name: "John Smith" });
  table.set("u2", { userid: "u2", name: "Jackie Smith" });
  const res = await call("GET");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((u: any) => u.name), ["John Smith", "Jackie Smith"]);
});

test("should be able to update a user", async () => {
  table.set("u1", { userid: "u1", name: "Old name" });
  assert.equal((await call("PUT", "u1", '{"name":"New name"}')).status, 200);
  assert.equal((await call("GET", "u1")).body.name, "New name");
});

test("should be able to delete a user", async () => {
  table.set("u1", { userid: "u1", name: "John Smith" });
  assert.deepEqual(await call("DELETE", "u1"), { status: 200, body: {} });
  assert.equal((await call("GET", "u1")).status, 404);
});

test("PUT saves under the id in the URL, not one in the body", async () => {
  const res = await call("PUT", "me", '{"userid":"someone-else","name":"Asha"}');
  assert.equal(res.body.userid, "me");
  assert.equal((await call("GET", "someone-else")).status, 404);
});

test("invalid JSON returns 400", async () => {
  assert.equal((await call("POST", undefined, "{oops")).status, 400);
});

test("a DynamoDB failure returns 500 without leaking details", async (t) => {
  t.mock.method(console, "error", () => {});
  send.mock.mockImplementationOnce(async () => { throw new Error("secret detail"); });
  const res = await call("GET");
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { message: "Internal server error" });
});

// ---------- Authorizer Lambda ----------

const API = "arn:aws:execute-api:us-east-1:123456789012:abc123/Prod";
const authorize = async (claims: object | null) => {
  mock.method(CognitoJwtVerifier.prototype as any, "verify", async () => {
    if (!claims) throw new Error("bad token");
    return claims;
  });
  const res = await authorizer({ type: "TOKEN", authorizationToken: "Bearer x", methodArn: `${API}/GET/users` });
  return (res.policyDocument.Statement[0] as any).Resource;
};

test("a regular user is allowed only their own record", async () => {
  assert.deepEqual(await authorize({ sub: "user-1" }), [`${API}/*/users/user-1`]);
});

test("an admin is allowed every users route", async () => {
  assert.deepEqual(await authorize({ sub: "a", "cognito:groups": ["apiAdmins"] }), [
    `${API}/*/users`,
    `${API}/*/users/*`,
  ]);
});

test("a bad token is rejected as Unauthorized (API Gateway's 401)", async () => {
  await assert.rejects(authorize(null), { message: "Unauthorized" });
});
