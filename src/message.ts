export enum MessageType {
  Request = 0,
  Reply = 1,
}

export interface RequestMessage {
  messageType: MessageType.Request;
  requestId: string;
  objectReference: string;
  methodId: string;
  arguments: unknown[];
}

export interface ReplyMessage {
  messageType: MessageType.Reply;
  requestId: string;
  result?: unknown;
  error?: string;
}

export type RRMessage = RequestMessage | ReplyMessage;

export function encode(msg: RRMessage): Buffer {
  return Buffer.from(JSON.stringify(msg), "utf-8");
}

export function decode(data: Buffer): RRMessage {
  const parsed = JSON.parse(data.toString("utf-8")) as RRMessage;
  return parsed;
}

export function isValidMessage(msg: unknown): msg is RRMessage {
  if (!msg || typeof msg !== "object") return false;
  const m = msg as Record<string, unknown>;
  if (m.messageType === MessageType.Request) {
    return (
      typeof m.requestId === "string" &&
      typeof m.objectReference === "string" &&
      typeof m.methodId === "string" &&
      Array.isArray(m.arguments)
    );
  }
  if (m.messageType === MessageType.Reply) {
    return typeof m.requestId === "string";
  }
  return false;
}
