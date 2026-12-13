import MarkdownIt from './vendor/markdown-it-15.0.3/markdown-it.esm.min.js';
import cjkFriendly from './vendor/markdown-it-cjk-friendly-3.0.0/index.js';

const parser = new MarkdownIt({ html: false, breaks: true, linkify: true }).use(cjkFriendly);

const renderLink = parser.renderer.rules.link_open || ((tokens, index, options, env, renderer) =>
  renderer.renderToken(tokens, index, options));
parser.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const link = tokens[index];
  if (/^https?:\/\//i.test(link.attrGet('href') || '')) {
    link.attrSet('target', '_blank');
    link.attrSet('rel', 'noopener noreferrer');
  }
  return renderLink(tokens, index, options, env, renderer);
};

const renderImage = parser.renderer.rules.image;
parser.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const image = tokens[index];
  const src = image.attrGet('src') || '';
  if (!/^(\/(?!\/|\\)|\.{1,2}\/|[\w-]+\/)/.test(src)) {
    return parser.utils.escapeHtml(renderer.renderInlineAsText(image.children, options, env));
  }
  image.attrSet('loading', 'lazy');
  return renderImage(tokens, index, options, env, renderer);
};

parser.renderer.rules.table_open = () => '<div class="markdown-table" role="region" aria-label="表格，可横向滚动" tabindex="0"><table>';
parser.renderer.rules.table_close = () => '</table></div>\n';

function renderCode(tokens, index) {
  const token = tokens[index];
  const label = token.info.trim().split(/\s+/, 1)[0] || '代码';
  const language = parser.utils.escapeHtml(label);
  const code = parser.utils.escapeHtml(token.content);
  return '<div class="markdown-code"><div class="markdown-code-bar"><span>' + language +
    '</span><button type="button" data-action="copy-code" class="markdown-copy">复制代码</button></div>' +
    '<pre tabindex="0" aria-label="' + language + '"><code>' + code + '</code></pre></div>\n';
}
parser.renderer.rules.fence = renderCode;
parser.renderer.rules.code_block = renderCode;

export function renderMarkdown(text) {
  return text ? parser.render(text) : '';
}
