// A move stores only the differences between the source and destination.
// Never accept raw selectors, declarations or URLs from saved project data.
const properties = new Set(
  (
    'display box-sizing overflow-x overflow-y visibility opacity color background-color background-image background-size background-position background-repeat ' +
    'font-family font-size font-weight font-style font-variant-caps line-height letter-spacing word-spacing text-align text-transform text-indent text-shadow text-decoration-line text-decoration-color text-decoration-style white-space word-break overflow-wrap vertical-align ' +
    'border-top border-right border-bottom border-left border-radius box-shadow padding-top padding-right padding-bottom padding-left ' +
    'position top right bottom left margin-top margin-right margin-bottom margin-left width height min-width max-width min-height max-height object-fit object-position aspect-ratio ' +
    'flex-direction flex-wrap flex-grow flex-shrink flex-basis justify-content align-items align-content align-self row-gap column-gap grid-template-columns grid-template-rows grid-auto-flow ' +
    'mix-blend-mode filter animation-name animation-duration animation-delay animation-iteration-count animation-direction animation-timing-function animation-fill-mode animation-play-state ' +
    'transform translate rotate scale fill stroke stroke-width stroke-linecap stroke-linejoin fill-opacity stroke-opacity list-style-type'
  ).split(' '),
);
export const moveProperties = Array.from(properties);
const functions = new Set(
  'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient calc min max clamp matrix matrix3d scale scalex scaley scalez scale3d translate translatex translatey translatez translate3d rotate rotatex rotatey rotatez rotate3d skew skewx skewy perspective repeat minmax fit-content drop-shadow blur brightness contrast grayscale hue-rotate invert opacity saturate sepia cubic-bezier steps linear'.split(
    ' ',
  ),
);

export function safeMoveValue(key: string, value: unknown): value is string {
  return (
    properties.has(key) &&
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 800 &&
    /^[\p{L}\p{N} _.,%#'"()+/-]+$/u.test(value) &&
    [...value.matchAll(/([\w-]+)\s*\(/g)].every(([, name]) =>
      functions.has(name.toLowerCase()),
    )
  );
}

export type MoveStyle = { path: string; values: Record<string, string> };
export function validMoveStyle(rows: MoveStyle[]) {
  return (
    Array.isArray(rows) &&
    rows.length <= 1000 &&
    rows.every(
      (row) =>
        row &&
        typeof row === 'object' &&
        Object.keys(row).every((k) => k === 'path' || k === 'values') &&
        typeof row.path === 'string' &&
        row.path.length < 1600 &&
        /^(?:[a-z][a-z0-9-]*:[1-9]\d{0,5}\/)*$/.test(row.path) &&
        row.values &&
        typeof row.values === 'object' &&
        !Array.isArray(row.values) &&
        Object.entries(row.values).every(([key, value]) =>
          safeMoveValue(key, value),
        ),
    )
  );
}
