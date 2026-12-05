// Integration tests: real HTTP calls to the deployed API (API Gateway + authorizer + Lambda + DynamoDB).
// Creates a temporary regular user and admin in Cognito, and deletes them at the end.
// Needs the AWS CLI logged in, and env vars API, POOL, CLIENT (see GUIDE.md, Step 6b).
// Run: node --test test/integration.test.mts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { caller, createUser, deleteUsers, subOf } from "./helpers.mts";

const { API } = process.env;
if (!API) throw new Error("Set API first");
const call = caller(API);

const userids: string[] = []; // table records to delete at the end

let userToken: string, adminToken: string, sub: string;

before(() => {
  userToken = createUser();
  adminToken = createUser("apiAdmins");
  sub = subOf(userToken);
});

after(async () => {
  deleteUsers();
  // The admin's token stays valid until it expires, so it can still clean the table
  for (const id of userids) await call("DELETE", `/users/${id}`, adminToken);
});

// ---------- Unauthenticated ----------

test("no token: should not have access to api", async () => {
  assert.equal((await call("GET", "/users")).status, 401);
});

// ---------- Regular user ----------

test("regular user: should not be able to get all users", async () => {
  assert.equal((await call("GET", "/users", userToken)).status, 403);
});

test("regular user: should not be able to create a user", async () => {
  assert.equal((await call("POST", "/users", userToken, { name: "Nope" })).status, 403);
});

test("regular user: should not be able to read someone else", async () => {
  assert.equal((await call("GET", "/users/someone-else", userToken)).status, 403);
});

test("regular user: should be able to update, get and delete their own record", async () => {
  userids.push(sub);
  assert.equal((await call("PUT", `/users/${sub}`, userToken, { name: "John Smith" })).status, 200);
  assert.equal((await call("GET", `/users/${sub}`, userToken)).body.name, "John Smith");
  assert.equal((await call("DELETE", `/users/${sub}`, userToken)).status, 200);
  assert.equal((await call("GET", `/users/${sub}`, userToken)).status, 404);
});

// ---------- Admin ----------

test("admin: should be able to get all users", async () => {
  assert.equal((await call("GET", "/users", adminToken)).status, 200);
});

test("admin: should be able to create and delete a user", async () => {
  const created = await call("POST", "/users", adminToken, { name: "Jackie Smith" });
  assert.equal(created.status, 200);
  assert.equal(created.body.name, "Jackie Smith");
  userids.push(created.body.userid);
  assert.equal((await call("DELETE", `/users/${created.body.userid}`, adminToken)).status, 200);
});
