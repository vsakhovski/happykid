import type { EventCriteria } from '@happykid/shared/criteria';
import type { SearchCard } from '@happykid/shared/search';

import { OfferView } from './offer-presentation';
import { day } from './planner';
/** Build a private, editable message from confirmed event details.
 * @param c - Selected activity.
 * @param event - Applied event criteria.
 * @returns Generated content and the relevant offer terms.
 */
export function buildEnquiry(
  c: SearchCard,
  event: EventCriteria,
): { subject: string; body: string; terms: string } {
  const view = new OfferView(c, event.date);
  const {
    childCount: n,
    adultCount: adults,
    birthdayChildAge: age,
    childAges,
    food,
    preferredTime,
  } = event;
  const birthday = event.occasion === 'birthday';
  const subject =
    (birthday ? 'Birthday' : 'Group') + ' enquiry · ' + c.title + ' · ' + day(event.date);
  const group = n === null ? '' : ' for ' + n + (n === 1 ? ' child' : ' children');
  const ages = !childAges
    ? ''
    : Array.isArray(childAges)
      ? ' aged ' + childAges.join(', ')
      : ' aged ' + childAges.min + (childAges.min === childAges.max ? '' : '–' + childAges.max);
  const party =
    'We are planning a ' +
    (birthday ? 'birthday celebration' : 'group activity') +
    group +
    (n !== null ? ages : '') +
    ' on ' +
    day(event.date) +
    '.';
  const details = [
    party,
    birthday && age != null ? 'The birthday child will be ' + age + '.' : '',
    n === null && ages ? 'The children are' + ages + '.' : '',
    adults === null
      ? ''
      : adults === 0
        ? 'No adults will attend.'
        : adults + (adults === 1 ? ' adult will attend.' : ' adults will attend.'),
  ]
    .filter(Boolean)
    .join(' ');
  const window = preferredTime?.value;
  const when = window
    ? window.earliest === window.latest
      ? ' at ' + window.earliest
      : (window.earliest ? ' from ' + window.earliest : '') +
        (window.latest ? ' by ' + window.latest : '')
    : '';
  const session = c.requirements.find((r): boolean => r.reasonCode === 'schedule')?.sessions;
  const start = session?.mode === 'fixed' ? view.slot.split(' · ')[0] : '';
  const questions = [
    'Is ' +
      c.title +
      ' available' +
      (when || (start && /^\d/.test(start) ? ' at ' + start : '')) +
      ' that day?',
  ];
  if (
    c.uncertainties.some(
      (u): boolean => u.reasonCode === 'admission_age' || u.reasonCode === 'age_guidance',
    ) ||
    c.matches.some((m): boolean => m.criterion === 'ageGuidance' && m.match !== 'strong')
  )
    questions.push('Would the activity suit the ages in our group?');
  if (
    event.durationMinutes &&
    c.matches.some((m): boolean => m.criterion === 'duration' && m.match !== 'strong')
  ) {
    const { min, max } = event.durationMinutes.value;
    const duration =
      min === max
        ? String(min)
        : min && max
          ? min + '–' + max
          : min
            ? 'at least ' + min
            : 'up to ' + max;
    questions.push('Could the activity last ' + duration + ' minutes?');
  }
  if (c.requiredAdults)
    questions.push('We understand that ' + view.supervision.toLowerCase() + '.');
  else if (c.requiredAdults === null) questions.push('How many adults need to stay?');
  if (adults !== 0 && !event.adultPlan)
    questions.push(
      'Can adults join the children, or are there separate activities for adults on site?',
    );
  if (adults !== 0 && event.adultPlan)
    questions.push(
      event.adultPlan.value === 'together'
        ? 'Can adults join the activity?'
        : event.adultPlan.value === 'someSeparate'
          ? 'What activities are available for adults who spend time separately?'
          : 'May all adults leave during the activity?',
    );
  const items = {
    outsideMeals: 'meals',
    outsideSnacks: 'snacks',
    outsideCake: 'cake',
    outsideDrinks: 'drinks',
  };
  const ask: string[] = [],
    allowed: string[] = [],
    denied: string[] = [];
  if (food?.bringOwnFood && !food.outsideSnacks && !food.outsideMeals) {
    const { outsideMeals: meals, outsideSnacks: snacks } = c.food ?? {};
    if (meals === false && snacks === false)
      questions.push(
        'Since outside meals and snacks are prohibited, what alternatives do you offer?',
      );
    else if (meals === false || snacks === false) {
      const banned = meals === false ? 'meals' : 'snacks';
      const other = meals === false ? 'snacks' : 'meals';
      questions.push(
        'We understand outside ' +
          banned +
          ' are prohibited. Could you confirm whether we can bring ' +
          other +
          '?',
      );
    } else questions.push('What food can we bring, and is there space to eat together?');
  }
  for (const key of Object.keys(items) as (keyof typeof items)[]) {
    if (key !== 'outsideCake' && !food?.[key]) continue;
    const policy = c.food?.[key];
    (policy === false ? denied : policy ? allowed : ask).push(items[key]);
  }
  if (allowed.length)
    questions.push(
      'Could you confirm the arrangements for bringing our own ' + allowed.join(' and ') + '?',
    );
  if (ask.length) questions.push('May we bring our own ' + ask.join(' and ') + '?');
  if (denied.length)
    questions.push(
      'Since outside ' +
        denied.join(' and ') +
        ' cannot be brought in, what alternatives are available?',
    );
  if (food?.catering || (!food?.bringOwnFood && !food?.outsideMeals && !food?.outsideSnacks))
    questions.push(
      c.food?.catering === false
        ? 'Which nearby food options would you suggest?'
        : 'What food and drinks do you offer, and how much do they cost?',
    );
  questions.push(
    'Could you confirm the ' +
      (n === null ? 'rates' : 'total cost for our group') +
      (adults === null ? ' and any adult charges' : '') +
      ', including any additional fees?',
  );
  return {
    subject,
    body: ['Hello,', details, questions.join(' '), 'Thank you!'].join('\n\n'),
    terms: JSON.stringify([
      c.name,
      c.address,
      view.slot,
      c.price.status,
      c.price.minimumMinor,
      c.price.maximumMinor,
      view.rates,
      view.rules.map((r): unknown[] => [r.min, r.max]),
      view.adultRules,
      c.guidance,
    ]),
  };
}
