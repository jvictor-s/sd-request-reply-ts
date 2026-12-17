import { UdpTransport, Address } from "./udp-transport";
import {
  encode,
  decode,
  isValidMessage,
  MessageType,
  RequestMessage,
  ReplyMessage,
} from "./message";

export class RequestReplyClient {
  private transport = new UdpTransport();
  private nextId = 1;
  private initialized = false;
  /** Identificador do cliente, usado para compor requestIds únicos. */
  private readonly clientId: string;

  constructor(
    private readonly timeoutMs = 2000,
    private readonly maxRetries = 3,
    clientId?: string
  ) {
    this.clientId = clientId ?? `c${Math.random().toString(16).slice(2, 10)}`;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.transport.bind(0);
    this.initialized = true;
  }

  private nextRequestId(): string {
    const id = `${this.clientId}:${this.nextId}`;
    this.nextId += 1;
    return id;
  }

  async doOperation(
    remote: Address,
    objectReference: string,
    methodId: string,
    args: unknown[] = []
  ): Promise<unknown> {
    if (!this.initialized) {
      await this.init();
    }

    const request: RequestMessage = {
      messageType: MessageType.Request,
      requestId: this.nextRequestId(),
      objectReference,
      methodId,
      arguments: args,
    };

    const payload = encode(request);

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      await this.transport.send(payload, remote);

      try { 
        while (true) {
          const { data } = await this.transport.receive(this.timeoutMs);
          let msg: unknown;
          try {
            msg = decode(data);
          } catch {
           
            continue;
          }

          if (!isValidMessage(msg)) continue;
          if (msg.messageType !== MessageType.Reply) continue;

          const reply = msg as ReplyMessage;
          if (reply.requestId !== request.requestId) {
            
            continue;
          }

          if (reply.error) {
            throw new Error(`Remote error: ${reply.error}`);
          }
          return reply.result;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isTimeout = message === "TIMEOUT";
        if (isTimeout && attempt < this.maxRetries) {
          continue;
        }
        if (isTimeout) {
          throw new Error(
            `No reply received after ${this.maxRetries} attempts (requestId=${request.requestId})`
          );
        }
        throw err;
      }
    }

    throw new Error("No reply received after maximum retries");
  }

  async close(): Promise<void> {
    this.initialized = false;
    await this.transport.close();
  }
}
