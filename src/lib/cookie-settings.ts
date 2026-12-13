export const OPEN_COOKIE_SETTINGS_EVENT = 'sdev-open-cookie-settings';

/** Opens Cookie settings from any page without clearing storage or reloading. */
export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}
