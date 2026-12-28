import { t, type Infer, type PlainData, type Schema, type ValidationIssue } from "../../schema/t";
import { deepFreeze } from "../freeze";

export class StrategyValidationError extends Error {
  readonly strategyName: string;
  readonly issues: readonly ValidationIssue[];

  constructor(strategyName: string, subject: "input" | "output", issues: readonly ValidationIssue[]) {
    const summary = issues.map((issue) => issue.message).join("; ");
    super(`Invalid ${subject} of ${strategyName}: ${summary}`);
    this.name = "StrategyValidationError";
    this.strategyName = strategyName;
    this.issues = issues;
  }
}

type StrategyVariantFn<Input, Output> = (input: Readonly<Input>) => PlainData<Output>;

export interface StrategyConfig<
  VariantName extends string,
  InputSchema extends Schema<unknown>,
  OutputSchema extends Schema<unknown>,
> {
  /** What every variant receives. */
  readonly input: InputSchema;
  /** What every variant returns. */
  readonly output: OutputSchema;
  /** Interchangeable answers to the same question, by name. */
  readonly variants: Readonly<
    Record<VariantName, StrategyVariantFn<Infer<InputSchema>, Infer<OutputSchema>>>
  >;
}

export type StrategyDefinition<Name extends string, VariantName extends string, Input, Output> = {
  readonly name: Name;
  /** Accepts the name of a variant. Use it as a field to store which one applies. */
  readonly variant: Schema<VariantName>;
  /** Runs the variant with this name. */
  use(variantName: VariantName, input: PlainData<Input>): Output;
} & { readonly [K in VariantName]: (input: PlainData<Input>) => Output };

const RESERVED_VARIANT_NAMES = new Set(["name", "variant", "use"]);

function assertVariantNames(strategyName: string, variantNames: readonly string[]): void {
  if (variantNames.length === 0) {
    throw new Error(`Strategy "${strategyName}" needs at least one variant.`);
  }
  for (const variantName of variantNames) {
    if (RESERVED_VARIANT_NAMES.has(variantName)) {
      throw new Error(`Strategy "${strategyName}" cannot define reserved variant "${variantName}"`);
    }
  }
}

/**
 * Defines one decision that can be made in several ways. Call a variant as
 * `ShippingCost.flatRate(order)`, or pick it by name with
 * `ShippingCost.use(customer.state.shipping, order)`.
 */
export function strategy<
  const Name extends string,
  VariantName extends string,
  InputSchema extends Schema<unknown>,
  OutputSchema extends Schema<unknown>,
>(
  name: Name,
  config: StrategyConfig<VariantName, InputSchema, OutputSchema>,
): StrategyDefinition<Name, VariantName, Infer<InputSchema>, Infer<OutputSchema>> {
  type Input = Infer<InputSchema>;
  type Output = Infer<OutputSchema>;

  const variantNames = Object.keys(config.variants) as VariantName[];
  assertVariantNames(name, variantNames);
  const variant = t.enum(variantNames as [VariantName, ...VariantName[]]);

  function validate<T>(schema: Schema<unknown>, subject: "input" | "output", data: unknown): T {
    const parsed = schema.parse(data);
    if (!parsed.ok) {
      throw new StrategyValidationError(name, subject, parsed.issues);
    }
    return deepFreeze(parsed.value) as T;
  }

  function use(variantName: VariantName, input: PlainData<Input>): Output {
    if (!Object.hasOwn(config.variants, variantName)) {
      throw new Error(`Strategy "${name}" has no variant "${variantName}"`);
    }
    const decide = config.variants[variantName];
    const output = decide(validate<Readonly<Input>>(config.input, "input", input));
    return validate<Output>(config.output, "output", output);
  }

  const boundVariants = Object.fromEntries(
    variantNames.map((variantName) => [
      variantName,
      (input: PlainData<Input>) => use(variantName, input),
    ]),
  );

  return Object.freeze({
    ...boundVariants,
    name,
    variant,
    use,
  }) as unknown as StrategyDefinition<Name, VariantName, Input, Output>;
}
