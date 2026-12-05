// GET /orders
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { db, TableName, reply, getUserId } from "orders-utils/index.mjs";

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  // ponytail: first page only (1 MB of orders), follow LastEvaluatedKey if users ever have more
  const { Items = [] } = await db.send(
    new QueryCommand({
      TableName,
      KeyConditionExpression: "userId = :userId",
      ExpressionAttributeValues: { ":userId": getUserId(event) },
    }),
  );
  return reply(200, { orders: Items.map((item) => item.data) });
};
