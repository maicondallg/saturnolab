import React, { useLayoutEffect, useRef } from 'react';
import DOMPurify from 'dompurify';

// Only notebook outputs opt in to frames. Keep the surrounding HTML inert and
// apply the sandbox before attaching any browsing context to the live document.
export const IframeOutputView = React.memo(({ html }: { html: string }) => {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // srcdoc often contains closing script/style tags that DOMPurify rightly
    // strips from ordinary attributes. Restore it only on sandboxed frames.
    const template = document.createElement('template');
    template.innerHTML = html;
    const documents: string[] = [];
    for (const frame of template.content.querySelectorAll('iframe')) {
      frame.removeAttribute('data-sat-doc');
      if (frame.hasAttribute('srcdoc')) {
        frame.dataset.satDoc = String(documents.push(frame.srcdoc) - 1);
        frame.removeAttribute('srcdoc');
      }
    }
    const fragment = DOMPurify.sanitize(template.content, {
      RETURN_DOM_FRAGMENT: true,
      FORCE_BODY: true,
      ADD_TAGS: ['iframe'],
      FORBID_TAGS: ['template'],
    });
    for (const frame of fragment.querySelectorAll('iframe')) {
      frame.setAttribute('sandbox', 'allow-scripts allow-downloads');
      frame.referrerPolicy = 'no-referrer';
      frame.removeAttribute('allow');
      if (!frame.title) frame.title = 'Saída interativa';
      const doc = documents[Number(frame.dataset.satDoc)];
      if (doc !== undefined) {
        frame.removeAttribute('data-sat-doc');
        frame.removeAttribute('src');
        frame.srcdoc = doc;
      } else if (!/^https?:\/\//i.test(frame.getAttribute('src')?.trim() || '')) {
        frame.replaceWith('Fonte de iframe não suportada.');
        continue;
      }
      frame.style.maxWidth = '100%';
    }
    host.current?.replaceChildren(fragment);
  }, [html]);
  return <div ref={host} className="jp-rendered-html" />;
});
