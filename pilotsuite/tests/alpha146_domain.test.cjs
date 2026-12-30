'use strict';
// Preserve all individual case names when entering from the repository's Node glob.
Promise.all([
  import('./new_domain/verify_clean_domain.mjs'),
  import('./new_domain/ha-zone-data.test.mjs'),
  import('./new_domain/ha-actions.test.mjs'),
  import('./new_domain/release-layout.test.mjs'),
]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
