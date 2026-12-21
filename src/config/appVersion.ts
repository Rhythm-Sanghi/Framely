declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.2.1-rc.1';
export const APP_LABEL = `Framely v${APP_VERSION}`;
