import "dotenv/config";
import { RequestReplyServer } from "./server";

const PORT = Number(process.env.PORT ?? 5000);

const server = new RequestReplyServer(async (methodId, args) => {
  switch (methodId) {
    case "add": {
      const [a, b] = args as number[];
      if (typeof a !== "number" || typeof b !== "number") {
        throw new Error("add espera dois números");
      }
      return a + b;
    }
    case "upper": {
      const [text] = args as [string];
      return String(text).toUpperCase();
    }
    case "now": {
      return new Date().toISOString();
    }
    case "slow": {
      const [ms] = args as [number];
      const delay = Math.max(0, Number(ms) || 0);
      await new Promise((resolve) => setTimeout(resolve, delay));
      return `done after ${delay}ms`;
    }
    case "echo": {
      return args[0] ?? null;
    }
    default:
      throw new Error(`Método desconhecido: ${methodId}`);
  }
});

async function main() {
  await server.bind(PORT);
  await server.serve();
}

main().catch((err) => {
  console.error("[server] erro fatal:", err);
  process.exit(1);
});
