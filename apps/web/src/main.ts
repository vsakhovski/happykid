import { LOCALE_ID } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';

bootstrapApplication(App, { providers: [{ provide: LOCALE_ID, useValue: 'en-GB' }] }).catch(
  (): void => console.error('application startup failed'),
);
