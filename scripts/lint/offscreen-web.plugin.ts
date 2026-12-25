// Our rules for web code, as an Oxlint plugin; oxlint.config.ts sets them.
import { builtinModules } from 'node:module';

import { builtinRules } from 'eslint/use-at-your-own-risk';
import type { Rule } from 'eslint';

// Specifiers a `'use client'` module must not import (direct static imports; dependency-cruiser owns the package graph).
const SERVER_ONLY_SPECIFIERS = [
  /^server-only$/,
  /^@\/src\/server(\/|$)/,
  /(^|\/)src\/server(\/|$)/,
  /^(\.\.?\/)+(.*\/)?server(\/|$)/,
  /^@offscreen\/(db|worker|object-storage|cache|text-versioning|models|agents|temporal-payloads)(\/|$)/,
  // Admin, Stories, Storyteller, Story Play and Collections publish browser-safe shapes at `./schemas`; nothing else.
  /^@offscreen\/(admin|stories|storyteller|story-play|document-collections)(?!\/schemas$)(\/|$)/,
  /^@offscreen\/authn(\/db)?$/,
  /^node:/,
];

/** Bare Node builtin specifiers (`fs`, `fs/promises`); `node:`-prefixed ones are covered by the regex above. */
const bareBuiltins = new Set(
  builtinModules.filter((name) => !name.startsWith('node:')),
);

const restrictedSyntax = builtinRules.get('no-restricted-syntax');
/** Client-directive reachability: direct static imports only. */
const noClientServerReach: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      server:
        '\'use client\' module must not import server-only/backend module "{{source}}".',
    },
  },
  create(context) {
    let isClient = false;
    return {
      Program(node) {
        isClient = node.body.some(
          (statement) =>
            'directive' in statement && statement.directive === 'use client',
        );
      },
      ImportDeclaration(node) {
        if (!isClient) {
          return;
        }
        const source = String(node.source.value);
        if (
          SERVER_ONLY_SPECIFIERS.some((re) => re.test(source)) ||
          bareBuiltins.has(source)
        ) {
          context.report({ node, messageId: 'server', data: { source } });
        }
      },
    };
  },
};

export default {
  meta: { name: 'offscreen-web' },
  rules: {
    // Further instances of the core rule: a later `no-restricted-syntax` would replace an earlier one.
    'restricted-syntax': restrictedSyntax,
    'feature-syntax': restrictedSyntax,
    'file-kind-syntax': restrictedSyntax,
    'no-client-server-reach': noClientServerReach,
  },
};
