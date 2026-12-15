export const PACKAGE_NAME = '@pigeon/formats';

export { stringifyCanonical } from './canonical-json';
export type { CanonicalJsonOptions, KeyOrderPath, KeyOrderSpec } from './canonical-json';
export { contentHash, sha256Hex } from './hash';
export { beautifyJson } from './json-format';
export type { DetectedFormat } from './detect';
export type { ApidogImport, ApidogVariant } from './apidog/environments';
export { APIDOG_FALLBACK_MESSAGE, importApidog } from './apidog/environments';
export type { ApidogCollection, ApidogCollectionsOptions } from './apidog/project';
export {
  apidogBaseUrlVariableName,
  apidogCollections,
  apidogVariableNames,
  countApidogApis,
} from './apidog/project';
export type { EchoApiImport } from './echoapi/environments';
export { ECHOAPI_FALLBACK_MESSAGE, importEchoApi } from './echoapi/environments';
export type {
  BaseUrl,
  BaseUrlSource,
  EnvironmentSource,
  ImportedEnvironment,
} from './environments/imported';
export { buildImportedEnvironment, DEFAULT_BASE_URL_VARIABLE } from './environments/imported';
export { detectFormat } from './detect';
export type { ImportOptions, ImportReport } from './postman/import';
export { importPostmanCollection } from './postman/import';
export { convertCollectionV20 } from './postman/collection-v20';
export type { ExportOptions, ExportResult } from './postman/export';
export { exportCollection, exportCollectionText, exportFileName } from './postman/export';
export type {
  ImportedVariables,
  VariablesExportOptions,
  VariablesImportReport,
} from './postman/environment-io';
export {
  exportEnvironment,
  exportGlobals,
  importPostmanEnvironment,
  importPostmanGlobals,
} from './postman/environment-io';
export type { ScriptListen, ScriptView } from './postman/events';
export { hasScripts, readScript, writeScript } from './postman/events';
export type { UrlParts } from './postman/url';
export { decomposeUrl } from './postman/url';
export { collectionFromPostman, folderFromPostman } from './postman/collection';
export { decodeBase64, encodeBase64 } from './base64';
export {
  EXAMPLE_SUFFIX,
  exampleBodyBytes,
  exampleBodyFileName,
  exampleBodyFromFile,
  exampleFromPostman,
  exampleToPostman,
} from './postman/example';
export { PROJECT_KEY_ORDERS, createProjectKeyOrder } from './project/key-order';
export type { ProjectFileKind } from './project/key-order';
export {
  collectionVariableFromPostman,
  collectionVariableToPostman,
  environmentFromPostman,
  environmentToPostman,
  globalsFromPostman,
  globalsToPostman,
  variableFromPostman,
  variableToPostman,
  VOLATILE_ENVIRONMENT_KEYS,
} from './postman/environment';
export { authFromPostman, authToPostman, authTypeLabel } from './postman/auth';
export {
  bodyFromPostman,
  bodyToPostman,
  keyValueFromPostman,
  keyValueToPostman,
  requestFromPostmanItem,
  requestToPostmanItem,
  urlFromPostman,
  urlToPostman,
} from './postman/item';
export { createEmptyProject } from './project/create';
export {
  COLLECTION_SUFFIX,
  DEFAULT_GLOBALS_KEY,
  ENVIRONMENT_SUFFIX,
  GLOBALS_SUFFIX,
  collectionOf,
  collectionPath,
  entityFilePath,
  environmentPath,
  globalsPath,
  isFileNameKey,
} from './project/layout';
export { hasPostmanSuffix, isManagedPath, isProjectFile } from './project/managed';
export {
  CURRENT_FORMAT_VERSION,
  postmanFileKind,
  projectIdentity,
  readProject,
  stableId,
} from './project/reader';
export { READ_CONCURRENCY, readFilesConcurrently, snapshotProject } from './project/snapshot';
export { COLLECTION_SCHEMA } from './project/schemas';
export { encodeCollection, encodeFile, serializeProject } from './project/writer';
export {
  COMPARE_FILE,
  comparisonFromFile,
  comparisonToFile,
  isEmptyComparison,
  ruleFromFile,
  ruleToFile,
  sortRules,
} from './project/comparison';
export type {
  AuthType,
  OrphanComparison,
  ProjectComparisonConfig,
  ProjectFieldRule,
  Collection,
  ExampleBody,
  ExampleBodyFormat,
  OrphanExample,
  ProjectExample,
  RequestExample,
  ResponseExample,
  Description,
  EmptyProject,
  ExtraFields,
  Folder,
  Problem,
  ProjectAuth,
  ProjectBody,
  ProjectEnvironment,
  ProjectEnvVariable,
  ProjectEvent,
  ProjectGlobals,
  ProjectFormDataParam,
  ProjectItem,
  ProjectKeyValue,
  ProjectModel,
  ProjectReadResult,
  ProjectRequest,
  ProjectRequestSettings,
  ProjectUrl,
  ProjectVariable,
  RawLanguage,
} from './project/types';
export { allocateSlug, slugify } from './slug';
export type { SlugOptions } from './slug';
export type { CurlParseResult, CurlRequest, Shell } from './curl/parse';
export { detectShell, isCurlCommand, parseCurl, tokenize as tokenizeShell } from './curl/parse';
export type { SnippetBody, SnippetGenerator, SnippetPart, SnippetRequest } from './snippets/index';
export {
  curlSnippet,
  fetchSnippet,
  goSnippet,
  pythonSnippet,
  shellQuote,
  SNIPPET_GENERATORS,
  snippetGenerator,
} from './snippets/index';
