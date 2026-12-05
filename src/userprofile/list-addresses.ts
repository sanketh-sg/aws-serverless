// GET /address: the only address route that answers with data, so API Gateway calls it directly.
import type { APIGatewayProxyEvent } from "aws-lambda";
import { listForUser } from "./lib/db.ts";

export const handler = (event: APIGatewayProxyEvent) => listForUser(event, "addresses");
