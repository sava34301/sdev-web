// Types for shapes.mjs (the v2 shapes desugar; see that file).
export function hasShapes(src: string): boolean;
export function desugarShapes(src: string): string;
export function prelinkV2(source: string, readModule?: (path: string) => string | null): string;
export function withInterruptHandler(src: string): string;
