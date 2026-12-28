import { serve } from "fuchsiajs";
import { supportDesk } from "./app.ts";

const server = await serve(supportDesk, { port: Number(process.env.PORT ?? 3000) });

console.log(`Open ${server.url}/accounts/sign-in`);

process.once("SIGTERM", () => void server.close());
