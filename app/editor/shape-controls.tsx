import { RotateCcw } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { CanvasNode } from '../canvas-schema';
import { HexColorPicker } from '../hex-color-picker';
import { StudioNumber } from '../studio-number';
import { Choice } from './controls';

const shapes = [
  ['rectangle', 'Rectangle', 'M3 4H29V20H3Z'],
  ['ellipse', 'Ellipse', 'M3 12a13 9 0 1 0 26 0a13 9 0 1 0-26 0'],
  ['triangle', 'Triangle', 'M16 2L29 22H3Z'],
  ['diamond', 'Diamond', 'M16 1.5L29 12L16 22.5L3 12Z'],
  ['line', 'Line', 'M4 12H28'],
  ['arrow', 'Arrow', 'M2 9H18V3L30 12L18 21V15H2Z'],
] as const;

export function ShapeControls({
  node,
  patch,
  onEnd,
  disabled,
}: {
  node: CanvasNode;
  patch: (changes: Partial<CanvasNode>, group?: string) => void;
  onEnd: () => void;
  disabled: boolean;
}) {
  const shape = node.shape || 'rectangle';
  const line = shape === 'line';
  const fill = node.background || '#3478f6';
  const outlined = !!node.borderWidth;

  const paint = (label: string, key: 'background' | 'borderColor') => (
    <div className="shape-setting">
      <span>{label}</span>
      <div className="shape-paint">
        <HexColorPicker
          label={label}
          disabled={disabled}
          value={node[key] || fill}
          onChange={(value) => patch({ [key]: value }, 'shape-' + key)}
          onEnd={onEnd}
        />
        <button
          type="button"
          title={'Reset ' + label}
          aria-label={'Reset ' + label}
          onClick={() =>
            patch({ [key]: key === 'background' ? '' : undefined })
          }
        >
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  );

  const slider = (
    label: string,
    key: 'borderWidth' | 'opacity' | 'radius',
    min: number,
    max: number,
    value: number,
  ) => {
    const change = (next: number) => patch({ [key]: next }, 'shape-' + key);
    return (
      <div className="shape-setting">
        <span>{label}</span>
        <div className="shape-range">
          <input
            type="range"
            min={min}
            max={max}
            value={value}
            aria-label={label + ' slider'}
            onChange={(event) => change(event.target.valueAsNumber)}
            onPointerUp={onEnd}
            onPointerCancel={onEnd}
            onKeyUp={onEnd}
            onBlur={onEnd}
          />
          <StudioNumber
            label={label}
            min={min}
            max={max}
            value={value}
            onCommit={(next) => change(next ?? value)}
            onEnd={onEnd}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="shape-controls">
      <div className="shape-gallery" role="group" aria-label="Shape type">
        {shapes.map(([kind, label, path]) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kind === shape}
            onClick={() => {
              if (kind !== shape) patch({ shape: kind });
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 32 24">
              <path
                d={path}
                fill="currentColor"
                fillOpacity=".13"
                stroke="currentColor"
                strokeWidth={kind === 'line' ? 2.5 : 1.65}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            {label}
          </button>
        ))}
      </div>
      {line ? (
        paint('Line color', 'borderColor')
      ) : (
        <>
          {paint('Fill', 'background')}
          <div className="shape-setting studio-toggle">
            <span>Outline</span>
            <Switch
              aria-label="Outline"
              checked={outlined}
              disabled={disabled}
              onCheckedChange={(on) =>
                patch(
                  on
                    ? {
                        borderWidth: 2,
                        borderColor: node.borderColor || '#273142',
                      }
                    : { borderWidth: 0 },
                )
              }
            />
          </div>
          {outlined && paint('Outline color', 'borderColor')}
        </>
      )}
      {(line || outlined) &&
        slider('Thickness', 'borderWidth', 1, 20, node.borderWidth || 3)}
      {shape === 'rectangle' &&
        slider('Corners', 'radius', 0, 49, Math.min(49, node.radius || 0))}
      {slider('Opacity %', 'opacity', 10, 100, node.opacity ?? 100)}
      <Choice
        label="Shadow"
        value={node.shadow || 'none'}
        options={[
          ['none', 'None'],
          ['soft', 'Soft'],
          ['raised', 'Raised'],
        ]}
        onChange={(shadow) => patch({ shadow: shadow as CanvasNode['shadow'] })}
      />
    </div>
  );
}
