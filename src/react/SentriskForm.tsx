import { useEffect, useRef, useState } from 'react';
import { buildEmbedUrl, DEFAULT_API_URL, DEFAULT_APP_URL, type EmbedOptions } from '../embed-url.js';

export type SentriskFormProps = EmbedOptions & {
  id?: string;
  site?: string;
  slot?: string;
  appUrl?: string;
  apiUrl?: string;
  className?: string;
  title?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const START_HEIGHT = 780;

export function SentriskForm(props: SentriskFormProps) {
  const appUrl = props.appUrl ?? DEFAULT_APP_URL;
  const apiUrl = (props.apiUrl ?? DEFAULT_API_URL).replace(/\/$/, '');
  const [resolvedId, setResolvedId] = useState<string | null>(null);
  const [page, setPage] = useState<string | null>(null); // set after mount: no window during SSR
  const [height, setHeight] = useState(START_HEIGHT);
  const ref = useRef<HTMLIFrameElement>(null);

  const formId = props.id ?? resolvedId;
  const validId = formId && UUID.test(formId) ? formId : null;

  useEffect(() => {
    setPage(window.location.origin + window.location.pathname);
  }, []);

  useEffect(() => {
    if (props.id && !UUID.test(props.id)) console.warn('[SentriskForm] invalid form id', props.id);
  }, [props.id]);

  useEffect(() => {
    if (props.id || !props.site || !props.slot) return;
    let cancelled = false;
    fetch(`${apiUrl}/site-components`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', site: props.site, path: window.location.pathname, slot: props.slot }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { form_id?: string | null } | null) => { if (!cancelled && d?.form_id) setResolvedId(d.form_id); })
      .catch(() => { /* lookup failed: render nothing */ });
    return () => { cancelled = true; };
  }, [props.id, props.site, props.slot, apiUrl]);

  useEffect(() => {
    const origin = new URL(appUrl).origin;
    function onMessage(e: MessageEvent) {
      if (e.origin !== origin) return;
      if (!ref.current || e.source !== ref.current.contentWindow) return; // only our own iframe
      const d = e.data as { type?: string; height?: unknown } | null;
      if (!d || (d.type !== 'resizeForm' && d.type !== 'frameHeight')) return;
      const h = Number.parseInt(String(d.height), 10);
      if (h > 0) setHeight(h);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appUrl]);

  if (!validId || page === null) return null;

  return (
    <iframe
      ref={ref}
      src={buildEmbedUrl(appUrl, validId, { locale: props.locale, dark: props.dark, transparent: props.transparent, seamless: props.seamless, page })}
      title={props.title ?? 'SentriSK form'}
      className={props.className}
      loading="lazy"
      sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-top-navigation-by-user-activation"
      style={{ border: 'none', width: '100%', height: `${height}px`, display: 'block' }}
    />
  );
}
