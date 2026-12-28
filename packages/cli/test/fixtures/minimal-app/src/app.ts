import { app } from "fuchsiajs";

export const minimalApp = app({ contexts: new URL("./contexts", import.meta.url) });
