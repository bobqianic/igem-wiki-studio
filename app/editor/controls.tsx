'use client';
import { ToolPicker } from './pickers';
import { type BlockKind } from '../canvas-schema';

export function Choice({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="studio-field">
      <span>{label}</span>
      <ToolPicker
        name={label}
        value={value}
        disabled={disabled}
        options={options.map(([value, label]) => ({ value, label }))}
        onChange={onChange}
      />
    </div>
  );
}
// Set when jumping to a teammate on another page; read after it opens.
export const PEER_FOCUS = 'prion-peer-focus';
export const mediaKinds: string[] = [
  'image',
  'video',
  'audio',
  'pdf',
  'model',
  'embed',
];
export const kindHints: Record<BlockKind, string> = {
  shape: 'Shape — choose geometry, fill, border and dimensions.',
  text: 'Text section — a heading and paragraph. The heading appears in the page index.',
  section: 'Frame — a container you can place other elements inside.',
  button: 'Button — links to a website page or an external URL.',
  template:
    'Template section — double-click its text on the canvas to edit it.',
  image: 'Image — upload a file or paste an HTTPS URL.',
  video: 'Video — upload MP4/WebM or paste an HTTPS URL.',
  audio: 'Audio — upload a file or paste an HTTPS URL.',
  references: 'References — add sources and copy citations into your text.',
  html: 'Custom HTML — create an isolated HTML, CSS and JavaScript animation.',
  equation: 'LaTeX equation — type math notation and preview it live.',
  pdf: 'PDF document — upload a file or paste an HTTPS URL.',
  model: '3D model — upload a self-contained GLB file.',
  embed: 'Embedded video — paste a YouTube, Vimeo or iGEM video link.',
  accordion:
    'Collapsible sections — readers open each one independently; the page never jumps.',
};
export const kinds: [string, string][] = [
  ['shape', 'Shape'],
  ['section', 'Section / frame'],
  ['button', 'Button'],
  ['text', 'Text'],
  ['equation', 'LaTeX equation'],
  ['references', 'References'],
  ['html', 'Custom HTML'],
  ['image', 'Image'],
  ['video', 'Video'],
  ['audio', 'Audio'],
  ['pdf', 'PDF document'],
  ['model', '3D model (GLB)'],
  ['embed', 'Embedded video'],
  ['accordion', 'Collapsible sections'],
];
