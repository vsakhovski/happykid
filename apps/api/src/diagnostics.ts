import { pino } from 'pino';

// Keep command results on stdout and flush diagnostics before short-lived processes exit.
export const diagnostics = pino({ base: null }, pino.destination({ dest: 2, sync: true }));
