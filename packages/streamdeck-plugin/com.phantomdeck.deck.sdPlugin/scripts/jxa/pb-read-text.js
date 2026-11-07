// Prints the pasteboard plain text, or nothing when there is none.
ObjC.import("AppKit");
function run() {
  var s = $.NSPasteboard.generalPasteboard.stringForType($.NSPasteboardTypeString);
  return s.isNil() ? "" : ObjC.unwrap(s);
}
