import { renderToStaticMarkup } from 'react-dom/server';
import { StudioEditor } from '../app/studio-editor';
import { CanvasSurface } from '../app/canvas-surface';
import { CanvasContext, PageCanvas } from '../app/page-canvas';
import { defaultBlocks } from '../app/content';
import { emptyLayout, type CanvasLayout } from '../app/canvas-schema';
export * from '../app/studio-engine';
export * from '../app/studio-view';
export * from '../app/canvas-schema';
export * from '../app/html-document';
export * from '../app/html-image';
export * from '../app/site-header-layer';
export * from '../app/studio-layer-tree';
export * from '../app/custom-css';
export * from '../app/drag-session';
const builtins = [
  {
    id: 'intro',
    label: 'Introduction',
    node: (
      <section id="intro">
        <h1>Prion research</h1>
      </section>
    ),
  },
];
export function renderStudio() {
  return renderToStaticMarkup(
    <StudioEditor
      page="home"
      ctx={{
        data: defaultBlocks,
        editing: true,
        busy: false,
        locked: false,
        save: async () => true,
        dirty: () => {},
      }}
      layout={emptyLayout}
      version={0}
      builtins={builtins}
    />,
  );
}
export function renderCanvas(layout: CanvasLayout, editing = false, interactingHtmlId?: string, selected: string[] = []) {
  return renderToStaticMarkup(
    <CanvasSurface
      layout={layout}
      builtins={builtins}
      editing={editing}
      publication={!editing}
      interactingHtmlId={interactingHtmlId}
      selected={selected}
    />,
  );
}
export function renderTemplateAppearance(
  layout: CanvasLayout,
  templateId: string,
  appearanceId: string,
) {
  return renderToStaticMarkup(
    <CanvasSurface
      layout={layout}
      builtins={builtins}
      templateId={templateId}
      appearanceId={appearanceId}
      publication
    />,
  );
}
export function renderSavedPage(value: string | undefined, editing: boolean) {
  return renderToStaticMarkup(
    <CanvasContext.Provider
      value={{
        data:
          value === undefined
            ? {}
            : { 'layout:results': { value, version: 7, author: 'Test' } },
        editing,
        busy: false,
        locked: false,
        save: async () => {
          throw Error('Unexpected save');
        },
        dirty: () => {},
      }}
    >
      <PageCanvas page="results">
        <section id="original-template">Template</section>
      </PageCanvas>
    </CanvasContext.Provider>,
  );
}

import { StudioPages } from '../app/studio-pages';
export * from '../app/studio-target';
export function renderPages(query = '') {
  return renderToStaticMarkup(
    <StudioPages
      page="home"
      query={query}
      onQuery={() => {}}
      onNavigate={() => {}}
    />,
  );
}

export * from '../app/selection-style';

export * from '../app/custom-pages';
export * from '../app/studio-navigation';

export * from '../app/hex-color';
import { HexColorPicker } from '../app/hex-color-picker';
export function renderColour() {
  return renderToStaticMarkup(
    <HexColorPicker
      label="Text colour"
      value="#1a3"
      onChange={() => {}}
      onEnd={() => {}}
    />,
  );
}

export * from '../app/studio-fonts';

export { unifiedDiff, pageDiffFiles, selectionDiffFiles } from '../app/page-diff';

export { uploadMedia } from '../app/upload-media';

export * from '../app/header-schema';
import { HeaderBrand } from '../app/header-design';
import type { HeaderDesign } from '../app/header-schema';
export function renderHeader(design: HeaderDesign) {
  return renderToStaticMarkup(
    <HeaderBrand design={design} fallback="Original name" />,
  );
}

import Home from '../app/home';
import { pageCatalog } from '../app/custom-pages';
import type { Blocks } from '../app/content';
export function renderCompletePreview(
  data: Blocks,
  slug = 'home',
  selectedFrom: Blocks = data,
  editing = false,
) {
  return renderToStaticMarkup(
    <Home
      user={editing ? { id: 'test', name: 'Test' } : null}
      publication={!editing}
      startEditing={editing}
      initialData={data}
      wiki={pageCatalog(selectedFrom).find((p) => p.slug === slug)}
    />,
  );
}
export function renderPageHeaderEntry() {
  return renderToStaticMarkup(
    <StudioPages
      page="home"
      query=""
      onQuery={() => {}}
      onNavigate={() => {}}
      onHeader={() => {}}
    />,
  );
}
export { setApiProject, projectFetch, projectURL } from '../app/project-api';

export * from '../app/link-url';
export { templates, templateDefaults } from '../app/templates';

export { mergeContentRows } from '../app/content-sync';


export { pageLayers } from '../app/template-transform';
export { sponsorLayers } from '../app/sponsor-layers';

export { renderEquation, splitMathText } from '../app/equation-block';

export { referenceIndex, citationToken } from '../app/references';
export { startReferenceNavigation } from '../app/reference-navigation';

export * from '../app/html-navigation';

export { insertHtmlPdf } from '../app/html-pdf';

export { joinRuns, reconcileRuns, replaceRuns, sliceRuns } from '../app/document/text-runs';
export { emptyDesign, validateDesign } from '../app/document/template-design';

export * from '../app/document/design-history';
