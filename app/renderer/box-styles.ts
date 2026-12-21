import { imageView, cropValue } from '../document/image-frame';
import type { BoxGeometry, Part } from '../document/template-design';

// Use the same sizing rules during pointer gestures and in the published page.
export function boxCss(
  selector: string,
  box: BoxGeometry,
  inlineFallback = true,
  liveValue?: (property: string, value: string) => string,
) {
  const { offsetX: x, offsetY: y, boxWidth: w, boxHeight: h } = box;
  const oriented =
    box.rotation !== undefined ||
    box.flipX !== undefined ||
    box.flipY !== undefined;
  if (
    !oriented &&
    x === undefined &&
    y === undefined &&
    w === undefined &&
    h === undefined
  )
    return '';
  const important = (target: string, values: string[]) =>
    values.length
      ? selector + target + '{' + values.join('!important;') + '!important}'
      : '';
  const values: string[] = [];
  const dynamic = (name: string, value: string) =>
    name + ':' + (liveValue ? liveValue(name, value) : value);
  if (oriented) values.push('transform-origin:center center');
  // Keep translate, rotation and reflection independent from template animations.
  if (box.rotation !== undefined)
    values.push(dynamic('rotate', box.rotation + 'deg'));
  if (box.flipX !== undefined || box.flipY !== undefined)
    values.push('scale:' + (box.flipX ? -1 : 1) + ' ' + (box.flipY ? -1 : 1));
  if (x !== undefined || y !== undefined)
    values.push(dynamic('translate', (x ?? 0) + 'px ' + (y ?? 0) + 'px'));
  if (w || h) values.push('box-sizing:border-box', 'flex-shrink:0');
  if (w)
    values.push(
      dynamic('width', w + 'px'),
      'flex-basis:auto',
      'max-width:none',
      'min-width:0',
      'overflow-wrap:anywhere',
    );
  if (h)
    values.push(dynamic('height', h + 'px'), 'max-height:none', 'min-height:0');
  // Use the same priority layer as manual layout controls during the drag
  // and after saving. Older templates can include specific !important
  // translate and width resets in their stored page styles.
  let css = '@layer studio-selection{' + important('', values);
  // A resized paragraph or flow group can grow when its lines wrap or an
  // accordion opens. Reserve the requested height without clipping children.
  if (h) {
    const flow = ':is([data-template-theme="luca"] :is([data-layer-kind="text"],[data-layer-kind="accordion"],[data-layer-id="custom-content"],[data-layer-kind="section"]:not([data-site-header],[data-luca-ready]),[data-canvas-part="body"]))';
    css += important(flow, ['height:auto', dynamic('min-height', h + 'px')]);
    css += important(flow+' > :is(.media-text,.media-accordion)', ['height:auto','max-height:none']);
  }
  // The original Luca logo has explicit dimensions on all three wrappers.
  // Keep the painted logo in sync with the outer handles as well.
  if (w || h) {
    const fill = [...(w ? ['width:100%'] : []), ...(h ? ['height:100%'] : [])];
    css += important(
      '[data-layer-kind="html"] > .media-html :is(.custom-html-block,iframe)',
      fill,
    );
    css += important('[data-layer-kind="html"] > .media-html', fill);
  }
  css += '}';
  if (inlineFallback)
    css += important(
      ':is(span,em,b,i,strong,small,mark,code,sub,sup,a):not(.canvas-button,.dt-button)',
      ['display:inline-block'],
    );
  // A linked image can be moved outside its original frame. Leave the
  // clipping of untouched logos and other media exactly as the template set it.
  css +=
    ':is(a,picture,figure,.canvas-sponsor):has(> :is(img,svg,video):is(' +
    selector +
    ')){overflow:visible!important}';
  if (w || h) {
    const fill: string[] = [];
    if (w) fill.push('width:100%', 'max-width:100%');
    if (h) fill.push('height:100%', 'min-height:0', 'max-height:100%');

    css += important(':is(img,video)', ['object-fit:contain']);
    css += important(' > :is(.media-block,.canvas-button,.ds-art-frame)', fill);
    css += important(
      ' > .media-block :is(.media-image-frame,.custom-html-block,.custom-html-frame,video,iframe,img)',
      fill,
    );
    if (h)
      css += important(' > .media-block > .media-empty', [
        'height:100%',
        'max-height:100%',
        'min-height:0',
      ]);
    css += important(' > .media-block :is(img,video)', ['object-fit:contain']);
  }
  return css;
}
export function responsiveBoxCss(selector: string, part: Part) {
  const desktop = boxCss(selector, part);
  const image =
    part.imageAspect || part.imageCrop || part.imageCrop === null
      ? [
          ':is(img)',
          ':is(a.dt-image) > img',
          ' > .media-image .media-image-frame > img',
          ':is(.canvas-sponsor) img',
        ]
          .map((s) => selector + s)
          .join(',') +
        '{' +
        (part.imageAspect
          ? 'aspect-ratio:' +
            part.imageAspect +
            '!important;object-fit:contain!important;'
          : '') +
        (part.imageCrop
          ? 'object-view-box:' +
            imageView(part.imageCrop) +
            '!important;object-fit:contain!important;--picture-crop:' +
            cropValue(part.imageCrop) +
            ';'
          : part.imageCrop === null
            ? 'object-view-box:none!important;--picture-crop:initial;'
            : '') +
        '}'
      : '';
  const compact = part.compactBox ? boxCss(selector, part.compactBox) : '';
  return (
    (desktop ? '@media(min-width:761px){' + desktop + '}' : '') +
    (compact ? '@media(max-width:760px){' + compact + '}' : '') +
    image
  );
}
