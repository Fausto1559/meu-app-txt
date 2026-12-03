(function () {
  'use strict';

  var canonicalHost = 'sandbox-hook.copilotofinanc.app.br';
  var currentHost = window.location.hostname.toLowerCase();
  var legacyHosts = [
    'meu-app-bh85g16cx-app-copiloto-financeiro.vercel.app',
    'meu-app-txt-git-recuperacao-buil-51ea9c-app-copiloto-financeiro.vercel.app'
  ];

  if (legacyHosts.indexOf(currentHost) === -1) return;

  // Keep OAuth query parameters and hash tokens while using the stable
  // homologation alias instead of an obsolete branch-specific Vercel URL.
  var target = new URL(window.location.href);
  target.protocol = 'https:';
  target.hostname = canonicalHost;
  target.port = '';
  window.location.replace(target.toString());
})();
