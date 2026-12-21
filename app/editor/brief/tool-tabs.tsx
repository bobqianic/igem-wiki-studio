import { Files, SlidersHorizontal, Layers, X, ListTree } from 'lucide-react';

export type EditTool = 'properties' | 'pages' | 'layers' | 'sidebar';
export function ToolTabs({
  current,
  choose,
  hide,
  locked,
}: {
  current: EditTool;
  choose: (tool: EditTool) => void;
  hide: () => void;
  locked?: boolean;
}) {
  return (
    <nav className="studio-tool-tabs" aria-label="Edit tools">
      {(
        [
          ['properties', 'Properties', SlidersHorizontal],
          ['pages', 'Pages', Files],
          ['layers', 'Layers', Layers],
          ['sidebar', 'Sidebar', ListTree],
        ] as const
      ).map(([id, name, Icon]) => (
        <button
          key={id}
          aria-label={name}
          title={name}
          aria-pressed={id === current}
          disabled={locked}
          onClick={() => choose(id)}
        >
          <Icon size={16} />
          <span>{name}</span>
        </button>
      ))}
      <button aria-label="Hide panel" className="nb-close" onClick={hide}>
        <X size={15} />
      </button>
    </nav>
  );
}
