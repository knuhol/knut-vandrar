import { outlineStroke, outlineViewBoxSize, type OutlineShape } from '@/icons/OutdoorIcons'

export function drawOutlineIcon(
  context: CanvasRenderingContext2D,
  shapes: readonly OutlineShape[],
  center: number,
  size: number,
  color: string,
) {
  context.save()
  context.translate(center, center)
  context.scale(size / outlineViewBoxSize, size / outlineViewBoxSize)
  context.translate(-outlineViewBoxSize / 2, -outlineViewBoxSize / 2)
  context.lineCap = context.lineJoin = 'round'
  context.lineWidth = outlineStroke
  context.strokeStyle = color

  for (const shape of shapes) {
    if (shape[0] === 'path') {
      context.stroke(new Path2D(shape[1].d))
    } else {
      const { cx, cy, r } = shape[1]
      const circle = new Path2D()
      circle.arc(cx, cy, r, 0, 2 * Math.PI)
      context.stroke(circle)
    }
  }

  context.restore()
}
