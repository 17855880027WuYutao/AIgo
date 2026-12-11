export const BOARD_GEOMETRY_EVENT = 'board-geometry-change';

export function frameMotionLayer(frame: HTMLElement) {
  return frame.closest<HTMLElement>('.canvas-document') ?? frame;
}

export function previewBoardMove(scene: HTMLElement, layers: HTMLElement[], offset?: { x: number; y: number }) {
  for (const layer of layers) {
    if (offset) {
      layer.dataset.boardPreview = 'true';
      layer.style.transform = `translate3d(${offset.x}px, ${offset.y}px, 0)`;
    } else {
      delete layer.dataset.boardPreview;
      layer.style.removeProperty('transform');
    }
  }
  scene.dispatchEvent(new Event(BOARD_GEOMETRY_EVENT));
}
