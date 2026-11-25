// argv: [bundleId]. Prints the title of the app's front window, or an empty line when the app is not
// running or has no window. Reads only; never activates the app.
function run(argv) {
  var se = Application("System Events");
  var procs = se.processes.whose({ bundleIdentifier: argv[0] });
  if (procs.length === 0) return "";
  var windows = procs[0].windows;
  if (windows.length === 0) return "";
  try {
    var name = windows[0].name();
    return name ? String(name) : "";
  } catch (e) {
    return "";
  }
}
