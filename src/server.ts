import { UdpTransport, Address } from "./udp-transport";
import {
  encode,
  decode,
  isValidMessage,
  MessageType,
  RequestMessage,
  ReplyMessage,
} from "./message";

export type Handler = (methodId: string, args: unknown[]) => Promise<unknown> | unknown;

/** Entrada do histórico: guarda a reply enviada para um requestId. */
interface HistoryEntry {
  reply: ReplyMessage;
  from: Address;
  timestamp: number;
}

export class RequestReplyServer {
  private transport = new UdpTransport();
  private readonly history = new Map<string, HistoryEntry>();

  constructor(
    private readonly handler: Handler,
    private readonly historyLimit = 1000
  ) {}

  async bind(port: number, host = "0.0.0.0"): Promise<void> {
    await this.transport.bind(port, host);
    const addr = this.transport.address();
    console.log(`[server] listening on ${addr.host}:${addr.port}`);
  }

  private historyKey(from: Address, requestId: string): string {
    return `${from.host}:${from.port}:${requestId}`;
  }

  async getRequest(): Promise<{ request: RequestMessage; from: Address } | null> {
    const { data, from } = await this.transport.receive();

    let msg: unknown;
    try {
      msg = decode(data);
    } catch {
      console.warn("[server] mensagem malformada ignorada");
      return null;
    }

    if (!isValidMessage(msg) || msg.messageType !== MessageType.Request) {
      console.warn("[server] mensagem inválida/não-request ignorada");
      return null;
    }

    const request = msg as RequestMessage;
    const key = this.historyKey(from, request.requestId);

    const previous = this.history.get(key);
    if (previous) {
      console.log(
        `[server] duplicata detectada (requestId=${request.requestId}) -> reenviando reply`
      );
      await this.transport.send(encode(previous.reply), from);
      return null;
    }

    return { request, from };
  }

  async sendReply(
    request: RequestMessage,
    from: Address,
    result?: unknown,
    error?: string
  ): Promise<void> {
    const reply: ReplyMessage = {
      messageType: MessageType.Reply,
      requestId: request.requestId,
      ...(error !== undefined ? { error } : { result }),
    };

    const key = this.historyKey(from, request.requestId);
    this.storeHistory(key, { reply, from, timestamp: Date.now() });
    await this.transport.send(encode(reply), from);
    console.log(
      `[server] reply enviada (requestId=${request.requestId}${error ? ", erro" : ", ok"})`
    );
  }

  private storeHistory(key: string, entry: HistoryEntry): void {
    if (this.history.size >= this.historyLimit) {
      const oldestKey = this.history.keys().next().value;
      if (oldestKey !== undefined) this.history.delete(oldestKey);
    }
    this.history.set(key, entry);
  }

  async serve(): Promise<void> {
    console.log("[server] aguardando requisições...");
    while (true) {
      const got = await this.getRequest();
      if (!got) continue;

      const { request, from } = got;
      console.log(
        `[server] request recebida (requestId=${request.requestId}, object=${request.objectReference}, method=${request.methodId}, from=${from.host}:${from.port})`
      );

      try {
        const result = await this.handler(request.methodId, request.arguments);
        await this.sendReply(request, from, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.sendReply(request, from, undefined, message);
      }
    }
  }

  async close(): Promise<void> {
    await this.transport.close();
  }
}
