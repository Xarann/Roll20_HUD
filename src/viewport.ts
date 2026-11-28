/** Pure geometry for the HUD. All coordinates are rendered CSS pixels. */
interface HudBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface HudCorrection {
  readonly dx: number;
  readonly dy: number;
}

function getHudViewportCorrection(
  bounds: HudBounds,
  width: number,
  height: number,
  margin = 4,
): HudCorrection {
  const axis = (start: number, end: number, extent: number): number =>
    end - start > extent - 2 * margin
      ? margin - start
      : Math.max(margin - start, Math.min(0, extent - margin - end));
  return {
    dx: axis(bounds.left, bounds.right, width),
    dy: axis(bounds.top, bounds.bottom, height),
  };
}
