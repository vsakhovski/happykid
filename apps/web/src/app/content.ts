export const market = { city: 'Bonn', currency: 'EUR', timeZone: 'Europe/Berlin' } as const;

export const messages = {
  title: 'HappyKid',
  mode: 'Internal fixture demo',
  label: 'System status',
  loading: 'Checking connection…',
  ready: 'System ready',
  unavailable: 'Connection unavailable',
  details: {
    loading: 'Checking the local API and spatial database.',
    ready: 'The local API and spatial database are connected.',
    unavailable: 'Check the local API and database, then try again.',
  },
  retry: 'Retry',
  checking: 'Checking…',
  footer: 'Local environment',
} as const;
