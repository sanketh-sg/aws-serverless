// Shared by the integration tests: temporary Cognito users and HTTP calls.
// Needs the AWS CLI logged in, and env vars POOL and CLIENT.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const { POOL, CLIENT } = process.env;
if (!POOL || !CLIENT) throw new Error("Set POOL and CLIENT first");

export const aws = (...args: string[]) =>
  execFileSync("aws", [...args, "--region", POOL.split("_")[0]], { encoding: "utf8" }).trim();

const usernames: string[] = []; // Cognito users to delete at the end

// Creates a user, optionally in a group, and returns their ID token
export const createUser = (group?: string) => {
  const username = `test-${randomUUID()}@example.com`;
  const password = `Aa1!${randomUUID()}`;
  const who = ["--user-pool-id", POOL, "--username", username];
  aws("cognito-idp", "admin-create-user", ...who, "--message-action", "SUPPRESS");
  usernames.push(username);
  aws("cognito-idp", "admin-set-user-password", ...who, "--password", password, "--permanent");
  // Join the group before logging in: groups are baked into the token
  if (group) aws("cognito-idp", "admin-add-user-to-group", ...who, "--group-name", group);
  return aws(
    "cognito-idp", "initiate-auth", "--client-id", CLIENT, "--auth-flow", "USER_PASSWORD_AUTH",
    "--auth-parameters", `USERNAME=${username},PASSWORD=${password}`,
    "--query", "AuthenticationResult.IdToken", "--output", "text",
  );
};

export const deleteUsers = () => {
  for (const u of usernames) aws("cognito-idp", "admin-delete-user", "--user-pool-id", POOL, "--username", u);
};

// The user's id is the `sub` claim inside their token
export const subOf = (token: string): string =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub;

export const caller = (api: string) => async (method: string, path: string, token?: string, body?: object) => {
  const res = await fetch(api + path, {
    method,
    // API Gateway picks a mapping template by Content-Type, so say it is JSON
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
