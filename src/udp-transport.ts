import dgram from "dgram";

export type Address = {
  host: string;
  port: number;
};

export class UdpTransport {
  private socket = dgram.createSocket("udp4");

  async bind(port: number, host = "0.0.0.0"): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.socket.once("error", reject);
      this.socket.bind(port, host, () => {
        this.socket.off("error", reject);
        resolve();
      });
    });
  }

  send(data: Buffer, to: Address): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.send(data, to.port, to.host, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  receive(timeoutMs?: number): Promise<{ data: Buffer; from: Address }> {
    return new Promise((resolve, reject) => {
      const onMsg = (data: Buffer, rinfo: dgram.RemoteInfo) => {
        cleanup();
        resolve({ data, from: { host: rinfo.address, port: rinfo.port } });
      };

      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };

      const timer =
        typeof timeoutMs === "number"
          ? setTimeout(() => {
              cleanup();
              reject(new Error("TIMEOUT"));
            }, timeoutMs)
          : undefined;

      const cleanup = () => {
        this.socket.off("message", onMsg);
        this.socket.off("error", onErr);
        if (timer) clearTimeout(timer);
      };

      this.socket.on("message", onMsg);
      this.socket.on("error", onErr);
    });
  }

  address(): Address {
    const a = this.socket.address();
    if (typeof a === "string") {
      return { host: a, port: 0 };
    }
    return { host: a.address, port: a.port };
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      try {
        this.socket.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }
}
