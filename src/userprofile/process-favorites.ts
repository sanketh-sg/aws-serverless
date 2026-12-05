// Lambda reads the favorites queue and calls this with up to 10 messages at a time.
// Each message: body = restaurant id, attributes UserId and CommandName (AddFavorite or DeleteFavorite).
import { PutCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import type { SQSEvent, SQSBatchResponse, SQSRecord } from "aws-lambda";
import { db, TableName } from "./lib/db.ts";

const handleMessage = async (record: SQSRecord) => {
  const Key = { user_id: record.messageAttributes.UserId?.stringValue, restaurant_id: record.body };
  const command = record.messageAttributes.CommandName?.stringValue;
  // A broken message fails the same way every time: retrying it would only clog the queue
  if (!Key.user_id || !Key.restaurant_id) console.error(`Dropped message ${record.messageId}: no user or restaurant`);
  else if (command === "AddFavorite") await db.send(new PutCommand({ TableName, Item: Key }));
  else if (command === "DeleteFavorite") await db.send(new DeleteCommand({ TableName, Key }));
  else console.error(`Dropped message ${record.messageId}: unknown command ${command}`);
};

export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const batchItemFailures: SQSBatchResponse["batchItemFailures"] = [];
  for (const record of event.Records) {
    try {
      await handleMessage(record);
    } catch (err) {
      console.error(`Message ${record.messageId} failed, it will be retried`, err);
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }
  // Only these messages go back on the queue; the rest are deleted as done
  return { batchItemFailures };
};
