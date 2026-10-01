export const DEFAULT_APP_URL = 'https://www.sentrisk.se';
export const DEFAULT_API_URL = 'https://hpbtxvvcgjwjpbvidjef.supabase.co/functions/v1';

export interface EmbedOptions { locale?: 'sv' | 'en' | 'de'; dark?: boolean; transparent?: boolean; seamless?: boolean }

// Same query parameters as the WordPress shortcode, plus `page` (the parent page, for "seen" tracking).
export function buildEmbedUrl(appUrl: string, formId: string, opts: EmbedOptions & { page?: string }): string {
  const url = new URL(`/embed/${encodeURIComponent(formId)}`, appUrl.replace(/\/$/, '') + '/');
  if (opts.locale) url.searchParams.set('locale', opts.locale);
  if (opts.dark) url.searchParams.set('dark', '1');
  if (opts.transparent) url.searchParams.set('transparent', '1');
  if (opts.seamless) url.searchParams.set('seamless', '1');
  if (opts.page) url.searchParams.set('page', opts.page);
  return url.toString();
}
