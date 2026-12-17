import "dotenv/config";
import { RequestReplyClient } from "./client";

const HOST = process.env.SERVER_HOST ?? process.argv[2] ?? "127.0.0.1";
const PORT = Number(process.env.SERVER_PORT ?? process.argv[3] ?? 5000);

async function main() {
  const client = new RequestReplyClient(2000, 3);
  await client.init();

  const server = { host: HOST, port: PORT };
  console.log(`[client] enviando requisições para ${HOST}:${PORT}`);

  try {
    const sum = await client.doOperation(server, "calcService", "add", [2, 3]);
    console.log("add(2, 3) =>", sum);

    const upper = await client.doOperation(server, "textService", "upper", ["hello coulouris"]);
    console.log("upper('hello coulouris') =>", upper);

    const now = await client.doOperation(server, "utilService", "now", []);
    console.log("now() =>", now);

    const echo = await client.doOperation(server, "utilService", "echo", [{ a: 1, b: [2, 3] }]);
    console.log("echo({a:1,b:[2,3]}) =>", echo);

    try {
      await client.doOperation(server, "calcService", "missing", []);
    } catch (err) {
      console.log("missing() => erro esperado:", (err as Error).message);
    }
  } finally {
    await client.close();
    console.log("[client] finalizado");
  }
}

main().catch((err) => {
  console.error("[client] erro:", err);
  process.exit(1);
});
