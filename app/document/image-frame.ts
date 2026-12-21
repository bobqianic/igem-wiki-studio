// Source coordinates are fractions so a thumbnail, the original and an
// exported copy share exactly the same non-destructive crop.
export type ImageCrop = { x: number; y: number; width: number; height: number };
export type ImageFrame = {
  imageCrop?: ImageCrop | null;
  imageAspect?: number;
};
export function validImageFrame({ imageCrop: c, imageAspect: r }: ImageFrame) {
  if (r !== undefined && (!Number.isFinite(r) || r <= 0 || r > 10000))
    return false;
  if (c == null) return true;
  return (
    typeof c === 'object' &&
    Object.keys(c).length === 4 &&
    [c.x, c.y, c.width, c.height].every(Number.isFinite) &&
    c.x >= 0 &&
    c.y >= 0 &&
    c.width >= 0.01 &&
    c.height >= 0.01 &&
    c.x + c.width <= 1.000001 &&
    c.y + c.height <= 1.000001
  );
}
export function imageView(c: ImageCrop) {
  const edge = (n: number) => Math.max(0, n * 100).toFixed(5) + '%';
  return (
    'inset(' +
    [c.y, 1 - c.x - c.width, 1 - c.y - c.height, c.x].map(edge).join(' ') +
    ')'
  );
}
export function cropValue(c: ImageCrop) {
  return [c.x, c.y, c.width, c.height].join(' ');
}
