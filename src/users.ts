import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  ScanCommand,
  GetCommand,
  PutCommand,
  DeleteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { randomUUID } from "node:crypto";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TableName = process.env.USERS_TABLE;

const reply = (statusCode: number, body: unknown = {}): APIGatewayProxyResult => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN! }, // CORS, see orders-utils
  body: JSON.stringify(body),
});

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const route = `${event.httpMethod} ${event.resource}`;
  const userid = event.pathParameters?.userid;

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return reply(400, { message: "Body must be valid JSON" });
  }

  try {
    switch (route) {
      case "GET /users": {
        const { Items } = await db.send(new ScanCommand({ TableName }));
        return reply(200, Items ?? []);
      }
      case "POST /users":
      case "PUT /users/{userid}": {
        const Item = { ...body, userid: userid ?? randomUUID(), timestamp: new Date().toISOString() };
        await db.send(new PutCommand({ TableName, Item }));
        return reply(200, Item);
      }
      case "GET /users/{userid}": {
        const { Item } = await db.send(new GetCommand({ TableName, Key: { userid } }));
        return Item ? reply(200, Item) : reply(404, { message: "User not found" });
      }
      case "DELETE /users/{userid}": {
        await db.send(new DeleteCommand({ TableName, Key: { userid } }));
        return reply(200);
      }
    }
    return reply(400, { message: `Unsupported route: ${route}` });
  } catch (err) {
    console.error(err);
    return reply(500, { message: "Internal server error" });
  }
};
