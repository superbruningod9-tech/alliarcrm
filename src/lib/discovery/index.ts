export * from "./types";
export * from "./phone";
export * from "./quadtree";
export * from "./synonyms";
export * from "./merge";
export { generateKeys, mergeLeads, normalizeCnpj, extractDomain, normalizePhone, normalizeName, dedupeLeads as dedupeLeadsDedup } from "./deduplication";
export * from "./triggers";
export * from "./scoring";
export * from "./osm";
export * from "./receita";
export * from "./lookup";
export * from "./cnpj-discovery";
export * from "./enrichment";
export * from "./smart-update";
export {
  extractFromHtml,
  isSafePublicUrl,
  KEY_PATHS,
  crawlSite,
  crawlSiteDeep,
  isOfficialSiteCandidate,
  type DeepCrawlOptions,
  type DeepCrawlResult,
} from "./crawler";
export * from "./source-registry";
export * from "./open-cnpj";
export * from "./cep";
export * from "./ibge";
export { searchGeoapify, searchBrave, searchHunterDomain } from "./gated-sources";
export type {
  GeoapifyPlace,
  BraveSearchResult,
  HunterEmail,
  HunterDomainResult,
} from "./gated-sources";
