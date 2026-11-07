// Reads the text from stdin (never argv, never inside this script) and writes it as the only pasteboard item.
ObjC.import("AppKit");
ObjC.import("Foundation");
function run() {
  var raw = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  var text = $.NSString.alloc.initWithDataEncoding(raw, $.NSUTF8StringEncoding);
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  pb.setStringForType(text, $.NSPasteboardTypeString);
  return "ok";
}
