// argv: [bundleId]. Prints "ok" or "not-running". Never launches the app.
function run(argv) {
  var app = Application(argv[0]);
  if (!app.running()) return "not-running";
  app.activate();
  return "ok";
}
