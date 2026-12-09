// Renders assets/icon.png (512x512): dark tile, two chat bubbles, return arrow.
// Run: swift scripts/make-icon.swift
import AppKit

let size = 512.0
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext

// Tile
let tile = CGRect(x: 16, y: 16, width: size - 32, height: size - 32)
ctx.addPath(CGPath(roundedRect: tile, cornerWidth: 110, cornerHeight: 110, transform: nil))
ctx.clip()
let colors = [NSColor(srgbRed: 0.20, green: 0.21, blue: 0.27, alpha: 1).cgColor,
              NSColor(srgbRed: 0.08, green: 0.08, blue: 0.11, alpha: 1).cgColor] as CFArray
let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1])!
ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: size), end: CGPoint(x: size, y: 0), options: [])
ctx.resetClip()

func bubble(_ r: CGRect, tailLeft: Bool, color: NSColor) {
  let p = CGMutablePath()
  p.addRoundedRect(in: r, cornerWidth: 44, cornerHeight: 44)
  let tx = tailLeft ? r.minX + 56 : r.maxX - 56
  p.move(to: CGPoint(x: tx - 22, y: r.minY + 2))
  p.addLine(to: CGPoint(x: tailLeft ? tx - 40 : tx + 40, y: r.minY - 40))
  p.addLine(to: CGPoint(x: tx + 22, y: r.minY + 2))
  p.closeSubpath()
  ctx.addPath(p)
  ctx.setFillColor(color.cgColor)
  ctx.fillPath()
}

// Back bubble (warm, Claude-ish) and front bubble (white)
bubble(CGRect(x: 178, y: 262, width: 236, height: 150), tailLeft: false,
       color: NSColor(srgbRed: 0.85, green: 0.47, blue: 0.34, alpha: 1))
bubble(CGRect(x: 98, y: 150, width: 260, height: 160), tailLeft: true, color: .white)

// Return arrow inside the front bubble
ctx.setStrokeColor(NSColor(srgbRed: 0.10, green: 0.10, blue: 0.13, alpha: 1).cgColor)
ctx.setLineWidth(22)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
let a = CGMutablePath()
a.move(to: CGPoint(x: 290, y: 262))
a.addLine(to: CGPoint(x: 290, y: 212))
a.addLine(to: CGPoint(x: 168, y: 212))
ctx.addPath(a)
ctx.strokePath()
let h = CGMutablePath()
h.move(to: CGPoint(x: 204, y: 246))
h.addLine(to: CGPoint(x: 168, y: 212))
h.addLine(to: CGPoint(x: 204, y: 178))
ctx.addPath(h)
ctx.strokePath()

img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
let png = rep.representation(using: .png, properties: [:])!
let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "assets/icon.png")
try! png.write(to: out)
print("wrote \(out.path)")
