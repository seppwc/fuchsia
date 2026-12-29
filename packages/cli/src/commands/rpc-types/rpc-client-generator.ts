import { renderRpcTypes } from "./rpc-types-renderer";
import { requestOperations } from "./openapi-request";

export interface RpcClientGeneratorOptions {
  /** The OpenAPI document of a running app, such as `http://127.0.0.1:3000/openapi.json`. */
  readonly url: string;
  /** Sent with the request, for a document that is not public. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface GeneratedRpcClient {
  /** A TypeScript module that exports `Api` and `createClient()`. */
  readonly source: string;
  readonly operationCount: number;
}

/** Generates a typed client from the OpenAPI document of a running app. */
export class RpcClientGenerator {
  constructor(private readonly options: RpcClientGeneratorOptions) {}

  async generate(): Promise<GeneratedRpcClient> {
    const { url, headers = {} } = this.options;
    const operations = await requestOperations(url, headers);
    return {
      source: renderRpcTypes(operations),
      operationCount: operations.length,
    };
  }
}
