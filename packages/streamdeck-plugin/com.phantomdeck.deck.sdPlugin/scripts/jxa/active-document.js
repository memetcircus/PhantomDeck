// argv: [bundleId]. Prints the AXDocument URL of the app's front window (the file of its active
// editor), or an empty line when the app is not running, has no window or the window has no document.
// Reads only; never activates the app.
function run(argv) {
  var se = Application("System Events");
  var procs = se.processes.whose({ bundleIdentifier: argv[0] });
  if (procs.length === 0) return "";
  var windows = procs[0].windows;
  if (windows.length === 0) return "";
  try {
    var value = windows[0].attributes.byName("AXDocument").value();
    return value ? String(value) : "";
  } catch (e) {
    return "";
  }
}
