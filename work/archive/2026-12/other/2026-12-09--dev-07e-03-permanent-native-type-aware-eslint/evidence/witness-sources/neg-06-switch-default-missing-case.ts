type Shape = { kind: 'circle' } | { kind: 'square' };

export function witnessNeg06(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return 1;
    default:
      return 0;
  }
}
