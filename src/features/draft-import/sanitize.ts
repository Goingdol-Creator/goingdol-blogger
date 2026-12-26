import DOMPurify from 'dompurify';

// 고잉돌 블로그 본문 서식에 필요한 태그와 스타일만 남긴다.
const ALLOWED_TAGS = ['p', 'span', 'br', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'div'];
const ALLOWED_ATTR = ['style', 'colspan', 'rowspan'];
const ALLOWED_STYLE = new Set([
  'font-family',
  'font-size',
  'color',
  'background',
  'background-color',
  'border',
  'border-collapse',
  'padding',
  'width',
  'text-align',
  'line-height',
]);
const UNSAFE_VALUE = /url\s*\(|image-set|expression|@import|javascript:|\\/i;

function filterStyle(style: string): string {
  return style
    .split(';')
    .map((d) => d.trim())
    .filter((d) => {
      const i = d.indexOf(':');
      if (i < 0) return false;
      return ALLOWED_STYLE.has(d.slice(0, i).trim().toLowerCase()) && !UNSAFE_VALUE.test(d.slice(i + 1));
    })
    .map((d) => `${d};`)
    .join('');
}

/**
 * 가져온 본문에서 스크립트, 이벤트 핸들러, iframe, 이미지, 링크, 외부 요청을 제거한다.
 * 완전한 HTML 문서가 와도 <body> 안의 본문만 남는다.
 */
export function sanitizeBlogHtml(html: string): string {
  const clean = DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false });
  const template = document.createElement('template');
  template.innerHTML = clean;
  for (const el of template.content.querySelectorAll<HTMLElement>('[style]')) {
    const style = filterStyle(el.getAttribute('style') ?? '');
    if (style) el.setAttribute('style', style);
    else el.removeAttribute('style');
  }
  return template.innerHTML.trim();
}

/** 서식을 지원하지 않는 곳에 붙여넣을 때 쓰는 줄 단위 텍스트. */
export function htmlToPlainText(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const lines = Array.from(template.content.querySelectorAll('p, li'), (el) => (el.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd());
  return lines.length > 0 ? lines.join('\n') : (template.content.textContent ?? '');
}
