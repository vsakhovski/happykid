import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { SearchCard } from '@happykid/shared/search';

import { labels, OfferView, priceText } from './offer-presentation';
import { day, money, range } from './planner';
const shapes: Record<string, string> = {
  tote: 'M130 32H192L187 80H135Z M149 32C146 3 174 3 172 32',
  creative:
    'M122 38Q110 46 123 67Q127 78 145 77H171Q194 74 190 44Q189 37 181 38Z M189 43Q217 34 202 57Q198 63 188 63 M164 37L183 7L192 10L177 38',
  science:
    'M132 45a27 27 0 1 0 54 0a27 27 0 1 0 -54 0 M132 46Q84 82 164 56T186 35 M197 11l4 9 10 3-10 4-4 9-4-9-9-4 9-3Z',
  outdoors: 'M142 80V47M115 57L142 9L170 57Z M182 81V59M163 62L182 24L204 62Z',
  music: 'M142 63a13 10 0 1 1-1-5V25L190 12V56a13 10 0 1 1-1-5V24L142 36Z',
  sports:
    'M128 46a32 32 0 1 0 64 0a32 32 0 1 0-64 0 M145 42L159 32L174 43L169 59H151Z M159 32V15M174 43L191 36M145 42L129 36M151 59L140 70M169 59L180 70',
  cooking:
    'M129 47Q111 42 122 30Q119 20 141 21Q160 0 177 21Q199 19 196 39L189 47Z M130 48H190L181 77H139Z M146 52L150 70M162 52V70M176 52L172 70',
  'indoor-play':
    'M118 77V39H159V77Z M159 77V39H199V77Z M137 39L158 7L180 39Z M128 59a10 10 0 1 0 20 0a10 10 0 1 0-20 0',
};
/**
 * Presents an offer and its supporting facts.
 *
 * @example
 * `<hk-card [card]="offer" [date]="date" />`
 */
@Component({ selector: 'hk-card', imports: [NgTemplateOutlet], templateUrl: './cards.html' })
export class Card {
  card = input.required<SearchCard>();
  date = input.required<string>();
  labels = labels;
  money = money;
  price = priceText;
  day = day;
  range = range;
  get c(): SearchCard {
    return this.card();
  }
  get art(): string {
    return this.c.highlight?.code === 'tote' ? 'tote' : this.c.format;
  }
  get shape(): string | undefined {
    return shapes[this.art] ?? shapes['science'];
  }

  readonly view = computed((): OfferView => new OfferView(this.card(), this.date()));
  readonly compare = output<SearchCard>();
  readonly enquire = output<SearchCard>();
  disabled = input(false);
  canCompare = input(false);
  proof: string[] = [];
}
