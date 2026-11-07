// argv: [title, message]. Text arrives only as arguments, never inside the script.
function run(argv) {
  var app = Application.currentApplication();
  app.includeStandardAdditions = true;
  app.displayNotification(argv[1], { withTitle: argv[0] });
  return "ok";
}
