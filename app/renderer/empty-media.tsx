import {
  Box,
  ImagePlus,
  Film,
  FileText,
  AudioLines,
  Link2,
} from 'lucide-react';
import type { CanvasNode } from '../canvas-schema';
const mediaLabels: Partial<
  Record<CanvasNode['kind'], [typeof ImagePlus, string]>
> = {
  image: [ImagePlus, 'Image'],
  video: [Film, 'Video'],
  audio: [AudioLines, 'Audio'],
  pdf: [FileText, 'PDF'],
  model: [Box, '3D model'],
  embed: [Link2, 'Embed'],
};

export function EmptyMedia({ kind }: { kind: CanvasNode['kind'] }) {
  const [Icon, label] = mediaLabels[kind] || [Link2, 'Media'];
  return (
    <div className="media-empty">
      <Icon aria-label={label} />
      <span aria-hidden="true">{label}</span>
    </div>
  );
}
