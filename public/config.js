/*
 * KERN — runtime configuration
 * ---------------------------------------------------------------------------
 * This file is loaded in the browser BEFORE the app scripts and can be edited
 * directly on your hosting without rebuilding the site.
 *
 * PLACEHOLDERS: replace contactEmail, instagramUrl and linkedinUrl with real
 * details before launch. No real contact data is invented in this project.
 *
 * contactEndpoint
 *   ""                -> form validation works, submission is NOT sent and an
 *                        honest "not configured" message with a mailto
 *                        fallback is shown. No fake success is ever displayed.
 *   "/api/contact"    -> uses the bundled Node server (server.mjs, `npm start`).
 *   "https://..."     -> any JSON endpoint accepting a POST with the inquiry.
 */
window.KERN_CONFIG = {
  contactEndpoint: '/api/contact',
  contactEmail: 'hello@kern.studio', // PLACEHOLDER — replace with your business e-mail
  instagramUrl: 'https://www.instagram.com/', // PLACEHOLDER — replace with your profile URL
  linkedinUrl: 'https://www.linkedin.com/', // PLACEHOLDER — replace with your company page
};
