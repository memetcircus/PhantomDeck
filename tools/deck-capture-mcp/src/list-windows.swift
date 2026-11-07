// Prints every window known to the window server as a JSON array.
// Read-only: it does not capture any pixels.
import CoreGraphics
import Foundation

let info = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
var rows: [[String: Any]] = []
for w in info {
  let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  rows.append([
    "id": (w[kCGWindowNumber as String] as? Int) ?? -1,
    "owner": (w[kCGWindowOwnerName as String] as? String) ?? "",
    "name": (w[kCGWindowName as String] as? String) ?? "",
    "layer": (w[kCGWindowLayer as String] as? Int) ?? -1,
    "onScreen": (w[kCGWindowIsOnscreen as String] as? Bool) ?? false,
    "alpha": (w[kCGWindowAlpha as String] as? Double) ?? 0,
    "width": (b["Width"] as? Double) ?? 0,
    "height": (b["Height"] as? Double) ?? 0,
  ])
}
let data = try JSONSerialization.data(withJSONObject: rows)
print(String(data: data, encoding: .utf8) ?? "[]")
