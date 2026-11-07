// Prints every pasteboard item and every type as JSON, data base64-encoded.
// Output: {"version":1,"items":[{"types":[{"type":"public.utf8-plain-text","base64":"..."}]}]}
ObjC.import("AppKit");
function run() {
  var pb = $.NSPasteboard.generalPasteboard;
  var items = pb.pasteboardItems;
  var out = [];
  var n = items.isNil() ? 0 : Number(items.count);
  for (var i = 0; i < n; i++) {
    var item = items.objectAtIndex(i);
    var types = item.types;
    var list = [];
    for (var j = 0; j < Number(types.count); j++) {
      var t = types.objectAtIndex(j);
      var d = item.dataForType(t);
      if (d.isNil()) continue;
      list.push({
        type: ObjC.unwrap(t),
        base64: ObjC.unwrap(d.base64EncodedStringWithOptions(0)),
      });
    }
    out.push({ types: list });
  }
  return JSON.stringify({ version: 1, items: out });
}
