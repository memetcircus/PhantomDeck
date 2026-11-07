// Reads a snapshot JSON (see pb-snapshot.js) from stdin and restores it. Nothing arrives as argv.
ObjC.import("AppKit");
ObjC.import("Foundation");
function run() {
  var raw = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  var text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(raw, $.NSUTF8StringEncoding));
  var snap = JSON.parse(text);
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  var objects = $.NSMutableArray.array;
  snap.items.forEach(function (it) {
    var item = $.NSPasteboardItem.alloc.init;
    it.types.forEach(function (t) {
      var data = $.NSData.alloc.initWithBase64EncodedStringOptions($(t.base64), 0);
      item.setDataForType(data, $(t.type));
    });
    objects.addObject(item);
  });
  if (Number(objects.count) > 0) pb.writeObjects(objects);
  return "ok";
}
