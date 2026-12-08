import raw from './facets.generated.json';

export interface FacetVocab {
  topics: string[];
  roles: string[];
  patterns: string[];
  owasp: string[];
  regulatory: string[];
  mechanisms: string[];
}

export const facetVocab = raw as FacetVocab;
