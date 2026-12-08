// Code shared by all the Orders Lambdas. In AWS it lives in a Lambda layer.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const TableName = process.env.TABLE_NAME;

export const reply = (statusCode: number, body: unknown): APIGatewayProxyResult => ({
  statusCode,
  // Proxy integration: API Gateway passes these headers through as is, so CORS has to be set here.
  // Unset ALLOWED_ORIGIN = undefined = header left out.
  headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN! },
  body: JSON.stringify(body),
});

// API Gateway has already checked the token, so this id can be trusted
export const getUserId = (event: APIGatewayProxyEvent): string => event.requestContext.authorizer!.claims.sub;

// Returns the order details from the request, or undefined if they are not usable
export const parseOrder = (event: APIGatewayProxyEvent) => {
  try {
    const order = JSON.parse(event.body ?? "");
    if (Array.isArray(order.orderItems) && typeof order.totalAmount === "number") return order;
  } catch {}
};

export const getOrder = async (userId: string, orderId: string) => {
  const { Item } = await db.send(new GetCommand({ TableName, Key: { userId, orderId } }));
  return Item?.data;
};

// True when DynamoDB refused a write because its ConditionExpression was false
export const conditionFailed = (err: unknown) => (err as Error).name === "ConditionalCheckFailedException";
