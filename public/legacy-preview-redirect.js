(function () {
  'use strict';

  var canonicalOrigin = 'https://sandbox-hook.copilotofinanc.app.br';
  var legacyHosts = new Set([
    'meu-app-txt-git-recuperacao-buil-51ea9c-app-copiloto-financeiro.vercel.app',
    'meu-app-txt-git-homologacao-p127-58fe9e-app-copiloto-financeiro.vercel.app',
    'meu-app-bh85g16cx-app-copiloto-financeiro.vercel.app'
  ]);

  var current = window.location;
  if (!legacyHosts.has(current.hostname.toLowerCase())) return;

  // A PKCE/OAuth callback must stay on the same origin where login started.
  var query = new URLSearchParams(current.search);
  var hash = new URLSearchParams((current.hash || '').replace(/^#/, ''));
  var isAuthCallback =
    query.has('code') ||
    query.has('error') ||
    query.has('error_description') ||
    hash.has('access_token') ||
    hash.has('refresh_token') ||
    hash.has('error') ||
    hash.has('error_description');

  if (isAuthCallback) return;

  var target = new URL(current.href);
  target.protocol = 'https:';
  target.hostname = new URL(canonicalOrigin).hostname;
  target.port = '';
  window.location.replace(target.toString());
})();
