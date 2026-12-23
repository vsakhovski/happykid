import { Component, computed, input, type OnDestroy, output } from '@angular/core';
import type { SearchCard } from '@happykid/shared/search';

import { ActivityArt } from './activity-art';
import { labels, OfferView, priceText } from './offer-presentation';
import { day, money, range } from './planner';
/**
 * Presents an offer and its supporting facts.
 *
 * @example
 * `<hk-card [card]="offer" [date]="date" />`
 */
@Component({ selector: 'hk-card', imports: [ActivityArt], templateUrl: './cards.html' })
export class Card implements OnDestroy {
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
  selected = input(false);
  selectionCount = input(0);
  get locked(): boolean {
    return this.disabled() || (!this.selected() && this.selectionCount() >= 3);
  }
  private press?: ReturnType<typeof setTimeout>;
  private held = false;
  private x = 0;
  private y = 0;
  private control(event: Event): boolean {
    return (
      event.target instanceof Element &&
      !!event.target.closest('button,input,label,dialog,a,summary')
    );
  }
  start(event: PointerEvent): void {
    this.cancelPress();
    this.held = false;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !matchMedia('(max-width: 700px)').matches ||
      this.control(event) ||
      !this.canCompare() ||
      this.locked
    )
      return;
    this.x = event.clientX;
    this.y = event.clientY;
    this.press = setTimeout((): void => {
      if (this.locked) return;
      this.held = true;
      this.compare.emit(this.c);
    }, 500);
  }
  move(event: PointerEvent): void {
    if (Math.hypot(event.clientX - this.x, event.clientY - this.y) > 10) this.cancelPress();
  }
  cancelPress(): void {
    clearTimeout(this.press);
  }
  ngOnDestroy(): void {
    this.cancelPress();
  }
  open(event: MouseEvent, detail: HTMLDialogElement): void {
    if (!this.held && !this.control(event) && !detail.open) detail.showModal();
    this.held = false;
  }
  readonly view = computed((): OfferView => new OfferView(this.card(), this.date()));
  readonly compare = output<SearchCard>();
  readonly enquire = output<SearchCard>();
  disabled = input(false);
  canCompare = input(false);
  proof: string[] = [];
}
