import { renderRpcTypes } from "./rpc-types-renderer";
import { requestSchemaDocument } from "./schema-request";

export interface RpcClientGeneratorOptions {
  /** The schema endpoint of a running app, such as `http://127.0.0.1:3000/schema`. */
  readonly url: string;
  /** Sent with the request, for a schema that is not public. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface GeneratedRpcClient {
  /** A TypeScript module that exports `Api` and `createClient()`. */
  readonly source: string;
  readonly operationCount: number;
}

/** Generates a typed client from the schema of a running app. */
export class RpcClientGenerator {
  constructor(private readonly options: RpcClientGeneratorOptions) {}

  async generate(): Promise<GeneratedRpcClient> {
    const { url, headers = {} } = this.options;
    const schemaDocument = await requestSchemaDocument(url, headers);
    return {
      source: renderRpcTypes(schemaDocument),
      operationCount: schemaDocument.operations.length,
    };
  }
}
