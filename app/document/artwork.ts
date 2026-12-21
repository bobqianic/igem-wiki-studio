import stock from './stock-motion.json';
import { templateCss } from '../template-css';
import type { TemplateAst } from '../templates';
import type { Artwork } from './template-design';
const escape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');
const svgCase: Record<string, string> = {
  viewbox: 'viewBox',
  preserveaspectratio: 'preserveAspectRatio',
  gradientunits: 'gradientUnits',
  filterunits: 'filterUnits',
  stddeviation: 'stdDeviation',
  basefrequency: 'baseFrequency',
  numoctaves: 'numOctaves',
  xchannelselector: 'xChannelSelector',
  ychannelselector: 'yChannelSelector',
  feturbulence: 'feTurbulence',
  fedisplacementmap: 'feDisplacementMap',
  fegaussianblur: 'feGaussianBlur',
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  clippath: 'clipPath',
  textlength: 'textLength',
  lengthadjust: 'lengthAdjust',
  patternunits: 'patternUnits',
  patterntransform: 'patternTransform',
  gradienttransform: 'gradientTransform',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  refx: 'refX',
  refy: 'refY',
  attributename: 'attributeName',
};
function serialize(node: TemplateAst, field: (key: string) => string): string {
  if (typeof node === 'string') return escape(node);
  if ('f' in node) return escape(field(node.f));
  const tag = svgCase[node.t] || node.t;
  const attrs = Object.entries(node.a)
    .map(([k, v]) => ' ' + (svgCase[k] || k) + '="' + escape(v) + '"')
    .join('');
  return (
    '<' +
    tag +
    attrs +
    '>' +
    node.c.map((child) => serialize(child, field)).join('') +
    '</' +
    tag +
    '>'
  );
}
export function fromSvg(
  node: Extract<TemplateAst, { t: string }>,
  field: (key: string) => string,
  theme = 'regelerate',
  appearance?: string,
): Artwork {
  const assembly = node.a.id === 'assembly-diagram',
    sketch = node.a.class?.split(' ').includes('story-sketch');
  const markup = serialize(node, field);
  // Keep only the paint rules used inside this illustration. Page layout and
  // the full site's styles must stay outside the frame.
  const classes = new Set([
    ...(assembly
      ? [
          'sketch-wash',
          'sketch-ink',
          'sketch-echo',
          'fibre-ink',
          'fibre-wash',
          'assembly-phase',
        ]
      : []),
    ...Array.from(markup.matchAll(/class="([^"]+)"/g)).flatMap((m) =>
      m[1].split(/\s+/),
    ),
  ]);
  const css =
    assembly || sketch
      ? (templateCss(theme, appearance).match(/[^{}]+\{[^{}]*\}/g) || [])
          .flatMap((rule) => {
            const [left, right] = rule.split('{');
            if (!/(?:fill|stroke|opacity|font-|color)/.test(right)) return [];
            const selectors = left
              .replace(/\/\*[\s\S]*?\*\//g, '')
              .replace(/\[data-template-theme=["'][\w-]+["']\]/g, '')
              .split(',')
              .map((x) => x.trim())
              .filter(
                (x) =>
                  x.startsWith('.') &&
                  classes.has(x.slice(1).split(/[\s.>:]/)[0]),
              );
            const painter = right
              .slice(0, -1)
              .split(';')
              .filter((p) => /^\s*(?:fill|stroke|opacity|font-|color)/.test(p))
              .join(';');
            return selectors.length && painter
              ? [selectors.join(',') + '{' + painter + '}']
              : [];
          })
          .join('\n')
      : '';
  return {
    markup,
    ...(assembly || sketch
      ? {
          javascript: assembly ? stock.assembly : stock.sketch,
          css:
            'svg { stroke-linejoin: round; stroke-linecap: round; overflow: visible; }\n' +
            css,
        }
      : {}),
  };
}
export function starter(kind: string): Artwork {
  return kind === 'svg'
    ? {
        markup:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 160">\n  <rect width="420" height="160" rx="20" fill="#eef2ff"/>\n  <path d="M80 110 Q150 -10 210 80 T340 50" fill="none" stroke="#3654CB" stroke-width="8" stroke-linecap="round"/>\n  <circle cx="210" cy="80" r="22" fill="#14a58d"/>\n</svg>',
        height: 180,
      }
    : {
        markup: '<button id="demo">Click to count · 0</button>',
        css: 'body { display: grid; place-items: center; }\nbutton { background: #304ed4; color: white; padding: 14px 26px; border: 0; border-radius: 10px; cursor: pointer; font: 600 16px system-ui; }',
        javascript:
          'let count = 0;\nconst button = document.querySelector("#demo");\nbutton.onclick = () => {\n  button.textContent = "Click to count · " + (++count);\n};',
        height: 110,
      };
}
