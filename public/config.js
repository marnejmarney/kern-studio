/*
 * MD KERN — runtime configuration
 * ---------------------------------------------------------------------------
 * This file is loaded in the browser BEFORE the app scripts and can be edited
 * directly on your hosting without rebuilding the site.
 *
 * contactEmail / contactPhone are the studio's published contact details and
 * are shown in the contact section, footer and mobile menu. Change them here
 * if they ever change — no rebuild required.
 *
 * instagramUrl / linkedinUrl are empty for now — no social profiles exist yet;
 * the links were removed from the site until they do.
 *
 * contactEndpoint
 *   ""                -> form validation works, submission is NOT sent and an
 *                        honest "not configured" message with a mailto
 *                        fallback is shown. No fake success is ever displayed.
 *   "/api/contact"    -> uses the bundled Node server (server.mjs, `npm start`).
 *   "https://..."     -> any JSON endpoint accepting a POST with the inquiry.
 */
window.KERN_CONFIG = {
  // Web3Forms access key (https://web3forms.com — free). Inquiries are then
  // e-mailed to the address the key was created for, on every host including
  // GitHub Pages. When set, it takes priority over contactEndpoint below.
  // The key is meant to be public; it only allows sending to your own inbox.
  web3formsKey: 'ad449f26-3f72-4f10-af6e-542c777ae957',

  // GitHub Pages (both *.github.io and the custom domain mdkern.com) is purely
  // static — there is no Node server, so the bundled `/api/contact` endpoint
  // does not exist there. Leaving it empty keeps the form honest: validation
  // runs, nothing is sent and a prefilled mailto: fallback is offered.
  // On localhost (`npm start`) it posts to the bundled server.mjs endpoint.
  // If you later host server.mjs on mdkern.com, remove mdkern.com from this test.
  contactEndpoint: /(^|\.)(github\.(io|com)|mdkern\.com)$/i.test(location.hostname) ? '' : '/api/contact',
  contactEmail: 'contact@mdkern.com',
  contactPhone: '+420 721 333 175',
  // Social profiles are not shown on the site yet (no profiles exist).
  // To bring them back, re-add the links with data-config-social="instagram" /
  // "linkedin" in Contact, Footer and the mobile menu and fill these in.
  instagramUrl: '',
  linkedinUrl: '',
};
