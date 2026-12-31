/**
 * What the compiler and the CLI need to know about an app. This is not public API and can change in
 * any release, so only packages that need the same version of `fuchsiajs` may import it.
 */
export {
  CONTEXT_FOLDERS,
  ContextLayout,
  type ContextFile,
  type ContextFolder,
  type ContextLayer,
  type ParsedContextLocation,
  type ParsedOperationPath,
  type ParsedPagePath,
  type ParsedSagaPath,
  type ParsedStepPath,
  type ParsedSubscriberPath,
} from "../layout/layout";
export { ImportAliases } from "../layout/import-aliases";
export { SiteLayout } from "../layout/site-layout";
export { readAppInfo } from "../node/app-info";
export type { OperationMethod } from "../application/operations/operation-method";
export { parseTemplate } from "../template/html-parser";
export type {
  BinaryOperator,
  ExprNode,
  ForDirective,
  TemplateAttribute,
  TemplateNode,
  TextPart,
} from "../template/template-ast";
export { TemplateError } from "../template/template-error";
