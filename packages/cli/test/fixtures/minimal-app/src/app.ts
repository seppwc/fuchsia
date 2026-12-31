import { app } from "onaceajs";

export const minimalApp = app({ contexts: new URL("./contexts", import.meta.url) });
