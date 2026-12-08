// Shared by the User Profile Lambdas. esbuild copies it into each function, so no layer is needed.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";

export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const TableName = process.env.TABLE_NAME;

// GET /address and GET /favorite: everything this user has saved, under `key` in the answer
export const listForUser = async (event: APIGatewayProxyEvent, key: string): Promise<APIGatewayProxyResult> => {
  // ponytail: first page only (1 MB), follow LastEvaluatedKey if a user ever has that many
  const { Items = [] } = await db.send(
    new QueryCommand({
      TableName,
      KeyConditionExpression: "user_id = :userId",
      ExpressionAttributeValues: { ":userId": event.requestContext.authorizer!.claims.sub },
    }),
  );
  const items = Items.map(({ user_id, ...rest }) => rest); // the caller knows who they are
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN! }, // CORS, see orders-utils
    body: JSON.stringify({ [key]: items }),
  };
};

// Only the address fields, so nothing else a client sends ends up in the table
export const addressFields = ({ line1, line2, city, stateProvince, postal }: Record<string, string>) =>
  ({ line1, line2, city, stateProvince, postal });
