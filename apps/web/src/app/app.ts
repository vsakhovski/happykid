import { Component, signal, type OnInit } from '@angular/core';
import { readiness, type Readiness } from '@happykid/shared';
import { market, messages } from './content';

@Component({selector:'hk-root', templateUrl:'./app.html'})
export class App implements OnInit {
  readonly text = messages;
  readonly market = market;
  readonly state = signal<Readiness['status'] | 'loading'>('loading');

  ngOnInit() { void this.check(); }

  async check() {
    this.state.set('loading');
    try {
      const response = await fetch('/health/ready', {signal: AbortSignal.timeout(5000), cache:'no-store'});
      const data = readiness.parse(await response.json());
      this.state.set(response.ok ? data.status : 'unavailable');
    } catch {
      this.state.set('unavailable');
    }
  }
}
