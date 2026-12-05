// POST /orders
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { makeIdempotent, IdempotencyConfig } from "@aws-lambda-powertools/idempotency";
import { DynamoDBPersistenceLayer } from "@aws-lambda-powertools/idempotency/dynamodb";
import { Logger } from "@aws-lambda-powertools/logger";
import { Metrics, MetricUnit } from "@aws-lambda-powertools/metrics";
import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from "aws-lambda";
import { db, TableName, reply, getUserId, parseOrder, conditionFailed } from "orders-utils/index.mjs";

const logger = new Logger({ serviceName: "orders" });
const metrics = new Metrics({ namespace: "ServerlessWorkshop", serviceName: "orders" });

// Two requests are "the same" when both the user and the order id match
const config = new IdempotencyConfig({ eventKeyJmesPath: "[userId, orderId]" });
const persistenceStore = new DynamoDBPersistenceLayer({ tableName: process.env.IDEMPOTENCY_TABLE_NAME! });

// Runs once per order. A retry gets the saved result back without running this again.
const placeOrder = makeIdempotent(
  async ({ userId, orderId, restaurantId, orderItems, totalAmount }: Record<string, any>) => {
    const orderTime = new Date().toISOString();
    const data = { orderId, userId, restaurantId, orderItems, totalAmount, status: "PLACED", orderTime };
    logger.info("Adding a new order", { order: data });
    await db.send(
      new PutCommand({
        TableName,
        Item: { userId, orderId, data },
        ConditionExpression: "attribute_not_exists(orderId)", // never overwrite an existing order
      }),
    );
    metrics.addMetric("SuccessfulOrder", MetricUnit.Count, 1);
    metrics.addMetric("OrderTotal", MetricUnit.Count, totalAmount);
    metrics.publishStoredMetrics();
    return data;
  },
  { persistenceStore, config },
);

export const handler = async (event: APIGatewayProxyEvent, context: Context): Promise<APIGatewayProxyResult> => {
  logger.addContext(context);
  config.registerLambdaContext(context);

  const order = parseOrder(event);
  if (!order?.orderId || !order.restaurantId) {
    return reply(400, { message: "orderId, restaurantId, orderItems and totalAmount are required" });
  }
  try {
    return reply(200, await placeOrder({ ...order, userId: getUserId(event) }));
  } catch (err) {
    if (conditionFailed(err)) return reply(409, { message: "This order already exists" });
    if ((err as Error).name === "IdempotencyAlreadyInProgressError") {
      return reply(409, { message: "This order is still being processed, try again" });
    }
    logger.error("Could not add the order", err as Error);
    return reply(500, { message: "Internal server error" });
  }
};
