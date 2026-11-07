// argv: absolute file paths. Writes them as NSURL file references.
ObjC.import("AppKit");
function run(argv) {
  var pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  var urls = $.NSMutableArray.array;
  argv.forEach(function (p) {
    urls.addObject($.NSURL.fileURLWithPath($(p)));
  });
  pb.writeObjects(urls);
  return "ok";
}
