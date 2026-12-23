import { Component, input, output } from '@angular/core';

/** Editable preference with a separate, accessible removal control.
 * @example <hk-preference-badge label="5 children">5 children</hk-preference-badge>
 */
@Component({
  selector: 'hk-preference-badge',
  host: { class: 'chip' },
  template: `
    <button [title]="label()" [attr.aria-label]="label()" (click)="edit.emit()">
      <ng-content />
    </button>
    <button
      [attr.aria-label]="(estimate() ? 'Remove estimate ' : 'Remove ') + label()"
      (click)="remove.emit()"
    >
      ×
    </button>
  `,
})
export class PreferenceBadge {
  readonly label = input.required<string>();
  readonly estimate = input(false);
  readonly edit = output<void>();
  readonly remove = output<void>();
}
