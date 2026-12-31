import { type PlanRequest, sample } from '@happykid/shared/planning';
import { z } from 'zod';

import { dateRefinement } from './calendar.js';

export const fields = [
  'birthday',
  'groupActivity',
  'children',
  'ages',
  'turning',
  'adults',
  'composition',
  'location',
  'date',
  'food',
  'interest',
  'description',
  'adultPlan',
  'budget',
  'basis',
  'start',
  'duration',
  'clear',
  'question',
  'compare',
  'action',
  'find',
  'unsupported',
] as const;
export const observations = z
  .array(
    z.strictObject({
      field: z.enum(fields),
      value: z.string().max(500),
      quote: z.string().min(1).max(2000),
      strength: z.enum(['preferred', 'important', 'required']),
    }),
  )
  .max(25);
export type Observations = z.infer<typeof observations>;
export type Observation = Observations[number];
export type RejectionReason =
  | 'quote_mismatch'
  | 'numeric_evidence_mismatch'
  | 'priority_mismatch'
  | 'unsupported_value'
  | 'conflicting_values'
  | 'unverified_intent';
export type Interpreter = (
  q: PlanRequest,
  reject?: (edit: Observation, reason: RejectionReason) => void,
  today?: string,
  observe?: (edits: readonly Observation[]) => void,
) => Promise<Observations>;
/**
 * Compare supporting text across typographic variations without matching fragments of words or numbers.
 *
 * @param message - Parent's original message.
 * @param quote - Supporting excerpt from the interpreter.
 * @returns Whether the excerpt occurs at a word boundary.
 */
export function containsQuote(message: string, quote: string): boolean {
  const canonical = (s: string): string =>
    normalize(s)
      .replace(/[“”]/g, '"')
      .replace(/\s*-\s*/g, '-');
  const part = canonical(quote);
  if (!part) return false;
  const text = canonical(message);
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) {
    const end = i + part.length;
    if (i > 0 && /[\p{L}\d]/u.test(text.slice(i - 1, i)) && /^[\p{L}\d]/u.test(part)) continue;
    if (/[\p{L}\d]$/u.test(part) && /^[\p{L}\d]/u.test(text.slice(end))) continue;
    return true;
  }
  return false;
}
/**
 * Normalize punctuation and spacing for recorded messages.
 *
 * @param s - Original message.
 * @returns Comparable message text.
 */
export const normalize = (s: string): string =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[.?!]+$/, '')
    .trim();
const examples = new Map<string, string>();
function record(message: string, edits: string): void {
  examples.set(normalize(message), edits);
}
const party = 'birthday|children:6|ages:7-10|food:bringOwnFood|food:outsideCake';
record(sample, party);
record(
  'We need some Inspiration. Our daughter turns 11 in 2 weeks on Friday and she wants to selebrate it with 3 Friends (all Girls from her class) and a smaller sister aged 7. What could be a suitable Event for this? Make us surprised!',
  'birthday|turning:11|children:5|ages:11,7|date:in 2 weeks on Friday|composition:girls',
);
record('About 8 children', 'children:8');
record(sample.replace('7–10', 'between 7 and 10'), party);
record(
  'Our daughter is turning eight. She wants to invite five friends. It’s an all-girls group. She loves making things, and we’d like to bring our own cake.',
  'birthday|turning:8|children:6|composition:girls|description:making things|food:outsideCake',
);
record(
  'Just our son, who’s turning eight, and both of us. Something we can do together in Bonn on 18 April 2027 for his birthday.',
  'birthday|children:1|turning:8|adults:2|adultPlan:together|location:Bonn|date:18 April 2027',
);
for (const msg of ['Bonn, 18 April 2027', 'Bonn, April 18, 2027'])
  record(msg, 'location:Bonn|date:18 April 2027');
for (const [msg, edits] of Object.entries({
  'find activities': 'find',
  geburtstag: 'birthday',
  kindergeburtstag: 'birthday',
  'six children and two adults': 'children:6|adults:2',
  'sechs kinder und zwei erwachsene': 'children:6|adults:2',
  'six children und zwei erwachsene': 'children:6|adults:2',
  'maximum €25 per child': 'budget:25@perChild:required',
  'höchstens 25 euro pro kind': 'budget:25@perChild:required',
  'höchstens 25 euro per child': 'budget:25@perChild:required',
  'kein klettern': 'unsupported',
  'we want to bring our own cake': 'food:outsideCake',
  'wir möchten unseren eigenen kuchen mitbringen': 'food:outsideCake',
  'wir wohnen in düsseldorf, feiern aber in köln': 'location:Köln',
  'we live in düsseldorf but celebrate in köln': 'location:Köln',
  'wir mögen malen': 'interest:Malen',
  'suche erweitern': 'action:widen',
  'bitte suche erweitern': 'action:widen',
  zurück: 'action:back',
  'pro kind': 'basis:perChild',
  'puzzles instead of painting': 'clear:painting|interest:puzzles',
  'she likes to solve problems': 'interest:puzzles',
  'she loves painting': 'interest:painting',
  'painting is especially important': 'interest:painting:important',
  'we must bring our own meals': 'food:outsideMeals:important',
  'cake is enough': 'clear:outsideMeals|clear:bringOwnFood|food:outsideCake',
  'there will be four adults': 'adults:4',
  'actually eight children': 'children:8',
  'five children in total': 'children:5',
  'we must bring our own food': 'food:bringOwnFood:important',
  'snacks and cake': 'food:outsideSnacks|food:outsideCake',
  'a quiet craft': 'description:a quiet craft',
  'remove group composition': 'clear:groupComposition',
  'no adults': 'adults:0',
  'make a keepsake': 'description:make a keepsake',
  'we did pottery last year': 'unsupported',
  'we live in beuel but celebrate in bonn center': 'location:Bonn center',
  'prefer 11 am for two hours': 'start:1100|duration:120',
  'we want to stay together': 'adultPlan:together',
  'all adults separate': 'adultPlan:allSeparate',
  'meals, drinks and catering': 'food:outsideMeals|food:outsideDrinks|food:catering',
  'four adults will come. painting is especially important': 'adults:4|interest:painting:important',
  'eight children, four adults and painting': 'children:8|adults:4|interest:painting',
  'only within 5 km of beuel': 'location:unsupported distance',
  'maximum €250 and conflicting start times': 'budget:250:required|start:unclear:required',
  'compare the first three': 'compare:overall@first three',
  'compare the first two': 'compare:overall@first two',
  'compare these': 'compare:overall',
  'compare activities': 'compare:overall',
  'which of these is cheaper': 'compare:price',
  'which would be better if we bring our own cake': 'compare:food',
  'compare clay studio with paper house': 'compare:overall@clay studio@paper house',
  'compare the first and third': 'compare:overall@first@third',
  'compare ages': 'compare:ages',
  'compare supervision': 'compare:supervision',
  'compare start times': 'compare:time',
  'what is the difference between the pottery and painting workshops':
    'compare:overall@pottery@painting',
  'does the second one allow cake': 'question:cake@2',
  'what is the pottery price': 'question:price@pottery',
  'six or seven': 'unsupported',
  'all girls': 'composition:girls',
  'all boys': 'composition:boys',
  'mixed group': 'composition:mixed',
  'go back to beuel': 'action:back',
  'lets try the whole bonn area': 'action:widen',
  'search the bonn area': 'location:Bonn',
  'keep beuel': 'action:decline',
  back: 'action:back',
  widen: 'action:widen',
  'cancel this change': 'action:cancel',
  birthday: 'birthday',
  'group activity': 'groupActivity',
  'per child': 'basis:perChild',
  'per person': 'basis:perParticipant',
  'for everyone': 'basis:total',
  'remove the budget': 'clear:budget',
  'remove the location restriction but keep the same district': 'clear:locationPreference',
  'our twins are inviting four friends': 'children:6',
  'our twins invite four friends': 'children:6',
  'unsere zwillinge laden vier freunde ein': 'children:6',
  'wir feiern mit unseren zwillingen und vier freunden': 'children:6',
  'our birthday child plus three friends and two sisters': 'children:6',
  'ist kuchen bei der zweiten aktivität erlaubt': 'question:cake@der zweiten Aktivität',
  'was kostet das dritte angebot': 'question:price@das dritte Angebot',
  'is cake allowed at option two': 'question:cake@option two',
  'vergleiche die ersten drei': 'compare:overall@die ersten drei',
  '12 children invited, seven confirmed': 'unsupported',
  'can we bring a cake': 'question:cake',
  'is the second activity available on saturday': 'question:time@second',
  'we like pottery and need wheelchair access': 'interest:pottery|unsupported',
  'no climbing': 'unsupported',
  'remove animals': 'clear:animals',
  'remove painting': 'clear:painting',
  'remove drinks': 'clear:outsideDrinks',
  'bring snacks': 'food:outsideSnacks',
  'we must bring snacks': 'food:outsideSnacks:important',
  'add climbing': 'interest:climbing',
  'maximum €250 for everyone': 'budget:250@total:required',
  'at exactly 11 am': 'start:1100:required',
  'at exactly 3 pm': 'start:1500:required',
}))
  record(msg, edits);

/**
 * Interpret simple offline lists without converting other event details into hobbies.
 * @param list - Text following the parent's likes or loves statement.
 * @returns Grounded observations, or an empty list when the turn needs clarification.
 */
export function recordedLikes(list: string): Observations {
  // Protect quoted titles and common compound names before splitting conjunctions.
  const parts = list
    .split(/("[^"]+"|“[^”]+”|\b(?:dungeons and dragons|arts and crafts|rock and roll)\b)/i)
    .flatMap((part, index): string[] =>
      index % 2 ? [part] : part.split(/(?<!\d),|,(?!\d)|\band\b/i),
    )
    .map((part): string => part.trim())
    .filter(Boolean);
  const result: Observations = [];
  for (const quote of parts) {
    const key = normalize(quote);
    const count = key.match(/^(?:we need room for )?(\d+) (children|kids|adults)$/);
    const budget = key.match(/^(?:the )?budget is €(\d+(?:[.,]\d{1,2})?)$/);
    let field: Observation['field'] = 'interest';
    let value = quote;
    if (/^["“]/.test(quote) && /["”]$/.test(quote)) {
      value = quote.slice(1, -1).trim();
    } else if (count?.[1]) {
      field = count[2] === 'adults' ? 'adults' : 'children';
      value = count[1];
    } else if (budget?.[1]) {
      field = 'budget';
      value = budget[1];
    } else if (/^(?:wants to |we want to )?bring (?:our own |a )?cake$/.test(key)) {
      field = 'food';
      value = 'outsideCake';
    } else {
      const clause =
        /[.?!;€$£"“”]|\b(?:we|she|he|they|wants?|prefer|need|bring|budget|children|kids|adults|guests|tomorrow|next)\b/i;
      const qualifier = /\b(?:no|not|never|avoid|hate|but|instead|must|only|dont|doesnt)\b/;
      if (clause.test(quote) || qualifier.test(key) || /^(?:on|in|at|for)\s/.test(key)) return [];
    }
    if (field !== 'interest' && result.some((edit): boolean => edit.field === field)) return [];
    result.push({ field, value, quote, strength: 'preferred' });
  }
  const parsed = observations.safeParse(result);
  return parsed.success ? parsed.data : [];
}

/**
 * Replay supported synthetic conversation turns.
 *
 * @param q - Current planner request.
 * @param _reject - Unused provider callback for unsupported observations.
 * @param today - Local calendar day for recognizing dates in compound messages.
 * @returns Observations grounded in the message.
 */
export const recorded: Interpreter = async (
  q,
  _reject,
  today = '2027-04-01',
): Promise<Observations> => {
  const key = normalize(q.message).replace(/^(?:maybe|perhaps|possibly|vielleicht) +/, '');
  let edits = examples.get(key);
  const attendance = /^(\d+) (children|adults)$/;
  const count = key.match(attendance);
  const budget = key.match(/^(around|maximum) €(\d+(?:[.,]\d{1,2})?)$/);
  const place = key.match(
    /^(only |preferably |in )?(bonn(?: center)?|beuel|demo quarter|godesberg|bad godesberg|\d{5})$/,
  );
  const compound = key.match(/^(bonn(?: center)?|beuel|godesberg|bad godesberg|\d{5}), (.+)$/);
  if (compound?.[2]) {
    const detail = compound[2];
    const participants = detail.match(attendance);
    const prefix = 'location:' + compound[1] + '|';
    if (participants) edits = prefix + participants[2] + ':' + participants[1];
    else if (dateRefinement(detail, q.criteria.date, today)) edits = prefix + 'date:' + detail;
  }
  if (count) edits = count[2] + ':' + count[1];
  if (budget) edits = 'budget:' + budget[2] + (budget[1] === 'maximum' ? ':required' : '');
  if (place)
    edits =
      'location:' +
      place[2] +
      (place[1] === 'only ' ? ':required' : place[1] === 'preferably ' ? ':important' : '');
  if (/^turning \d+$/.test(key)) edits = 'turning:' + key.slice(8);
  if (/^ages [\d ,-]+$/.test(key)) edits = 'ages:' + key.slice(5);
  if (
    /^(today|tomorrow|this sunday|next weekend|\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}|\d{1,2} [a-z]+ \d{4})$/.test(
      key,
    )
  )
    edits = 'date:' + key;
  const remove =
    key.match(/^remove (?:interest )?(.+)$/)?.[1] ?? key.match(/^(.+?) (?:bitte )?entfernen$/)?.[1];
  if (
    !edits &&
    remove &&
    remove.length + 'interest:'.length <= 500 &&
    q.criteria.interests.some((i): boolean => normalize(i.value) === remove)
  )
    return [
      { field: 'clear', value: 'interest:' + remove, quote: q.message, strength: 'preferred' },
    ];
  if (
    !edits &&
    q.conversationVersion &&
    q.pendingQuestion &&
    'missing' in q.pendingQuestion &&
    q.pendingQuestion.missing.includes('location') &&
    /^[\p{L} -]{2,60}$/u.test(key)
  )
    edits = 'location:' + key;
  return observations.parse(
    edits
      ?.split('|')
      .map((x): { field: string | undefined; value: string; strength: string; quote: string } => {
        const [field, value = '', strength = 'preferred'] = x.split(':');
        return { field, value, strength, quote: q.message };
      }) ?? [],
  );
};
