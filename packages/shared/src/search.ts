import {z} from 'zod';
import {explorationCriteria} from './criteria.js';
import type {Offering} from './catalog.js';
import type {OfferingEvaluation,ReasonCode,OfferingFacts} from './eligibility.js';
import type {EffectiveSearchArea,SearchLocation} from './geography.js';

export const searchRequest=z.strictObject({criteria:explorationCriteria,revision:z.int().nonnegative(),
  cursor:z.string().min(1).max(8192).optional()});
export type SearchRequest=z.infer<typeof searchRequest>;
export interface SearchCard extends OfferingEvaluation {
  name:string; title:string; address:string; district:string; format:string;
  description?:string; featured:boolean; explanation:string;
  food:Offering['food_policy']; guidance:OfferingFacts['guidance']; amenities?:string[];
  references:OfferingFacts['ids'];
  evidence:{id:string;source_id:string;excerpt:string;observed_at:string;expires_at:string}[];
  source?:{kind:'offer'|'birthday'|'venue';previewId:string};
}
export interface SearchResult {
  revision:number; area:EffectiveSearchArea; recommendations:SearchCard[]; needsConfirmation:SearchCard[];
  eligibleVenueCount:number; eligibleOfferingCount:number;
  wideningTarget?:SearchLocation;
  widening?:{target:SearchLocation;additionalVenueCount:number;additionalOfferingCount:number;
    prominence:'prominent'|'inline'|'compact'; unmet:string[]};
  limitingReasons:{reasonCode:ReasonCode;count:number}[]; nextCursor?:string;
}
