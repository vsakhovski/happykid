import {
  ChangeDetectorRef,
  Component,
  type ElementRef,
  inject,
  signal,
  ViewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import type { EventCriteria } from '@happykid/shared/criteria';
import type { SearchCard } from '@happykid/shared/search';

import { buildEnquiry } from './enquiry-builder';
import { OfferView } from './offer-presentation';
import { day } from './planner';
type Draft = ReturnType<typeof buildEnquiry>;
/** In-memory editable text, kept separate from chat and search.
 * @example <hk-enquiry />
 */
@Component({
  selector: 'hk-enquiry',
  imports: [ReactiveFormsModule],
  templateUrl: './enquiry.html',
})
export class Enquiry {
  private readonly changes = inject(ChangeDetectorRef);
  @ViewChild('sheet') sheet?: ElementRef<HTMLDialogElement>;
  day = day;
  subject = new FormControl('', { nonNullable: true });
  body = new FormControl('', { nonNullable: true });
  id = '';
  title = '';
  original?: Draft;
  current?: Draft;
  view?: OfferView;
  feedback = signal('');
  private generation = 0;
  clear(): void {
    this.generation++;
    this.sheet?.nativeElement.close();
    this.original = this.current = this.view = undefined;
    this.subject.reset();
    this.body.reset();
    this.id = this.title = '';
    this.feedback.set('');
  }
  get changed(): boolean {
    return (
      !!this.original &&
      (this.original.subject !== this.subject.value || this.original.body !== this.body.value)
    );
  }
  get outdated(): boolean {
    return (
      this.original?.terms !== this.current?.terms ||
      this.original?.subject !== this.current?.subject ||
      this.original?.body !== this.current?.body
    );
  }
  refresh(card?: SearchCard, event?: EventCriteria): void {
    this.view = card && event ? new OfferView(card, event.date) : undefined;
    this.current = card && event ? buildEnquiry(card, event) : undefined;
  }
  private replace(): boolean {
    return (
      !this.changed || window.confirm('Replace your edited enquiry? Your changes will be lost.')
    );
  }
  open(card: SearchCard, event: EventCriteria): void {
    const fresh = this.id !== card.offeringId;
    if (fresh && !this.replace()) return;
    this.id = card.offeringId;
    this.title = card.name + ' · ' + card.title;
    this.refresh(card, event);
    if (fresh) this.generate();
    this.resume();
  }
  resume(): void {
    this.feedback.set('');
    this.changes.detectChanges();
    this.sheet?.nativeElement.showModal();
    this.sheet?.nativeElement.scrollTo(0, 0);
  }
  generate(confirm = false): void {
    if (!this.current || (confirm && !this.replace())) return;
    this.generation++;
    this.original = this.current;
    this.subject.setValue(this.original.subject);
    this.body.setValue(this.original.body);
    this.feedback.set('');
  }
  async copy(value: string, field: HTMLInputElement | HTMLTextAreaElement): Promise<void> {
    const token = ++this.generation;
    try {
      await navigator.clipboard.writeText(value);
      if (token === this.generation) this.feedback.set('Copied');
    } catch {
      if (token !== this.generation || !this.sheet?.nativeElement.open) return;
      field.focus();
      field.select();
      this.feedback.set('Clipboard unavailable. Select and copy the subject and message manually.');
    }
  }
}
