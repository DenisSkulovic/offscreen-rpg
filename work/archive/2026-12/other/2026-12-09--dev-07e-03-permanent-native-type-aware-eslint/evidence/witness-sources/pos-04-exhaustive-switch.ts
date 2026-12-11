type Shape = { kind: 'circle' } | { kind: 'square' };

export function witnessPos04(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return 1;
    case 'square':
      return 4;
  }
}
