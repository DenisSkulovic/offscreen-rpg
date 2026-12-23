import { setupServer } from 'msw/node';

/** The network of one spec file; an unmocked request fails the case's read. */
export const server = setupServer();
