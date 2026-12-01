import { startRelay } from "./server.js";

const port = Number(process.env["PORT"] ?? 8787);
const host = process.env["HOST"] ?? "0.0.0.0";
const maxRooms = Number(process.env["MAX_ROOMS"] ?? 1000);

// Logs never include message contents (the relay cannot read them anyway).
const handle = await startRelay({
  port,
  host,
  maxRooms,
  log: (l) => console.log(new Date().toISOString(), l),
});

const stop = async () => {
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
