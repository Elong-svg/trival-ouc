export function icon(name, size = 16, className = '') {
  const classAttribute = className ? ` class="${className}"` : '';
  return `<svg${classAttribute} width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/images/icons/lucide.svg#${name}"></use></svg>`;
}
